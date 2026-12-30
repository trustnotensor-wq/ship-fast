import { createSign } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize } from 'node:path'
import { FIX, PIPELINE } from './config.ts'
import type { CheckResult } from './ledger.ts'

// Daemon-only code. The GitHub App key never enters the model's shell; the
// model can only influence the CONTENT of a `fix/agent-*` branch. That branch
// must pass CI and an independent model review before the daemon merges it,
// and only ever into develop (promotion to main stays human).

const API = 'https://api.github.com'
const REPO = `${FIX.repo.owner}/${FIX.repo.name}`

type AppCredentials = {
  appId: string
  installationId: string
  privateKeyPem: string
}

function credentials(): AppCredentials {
  const appId = process.env.GITHUB_APP_ID?.trim()
  const installationId = process.env.GITHUB_INSTALLATION_ID?.trim()
  const key = process.env.GITHUB_APP_PRIVATE_KEY?.trim()
  if (!appId || !installationId || !key)
    throw new Error('GitHub App credentials are not set')
  // Infisical stores the PEM base64-encoded on one line.
  const privateKeyPem = key.includes('BEGIN')
    ? key
    : Buffer.from(key, 'base64').toString('utf8')
  return { appId, installationId, privateKeyPem }
}

let cached: { token: string; expiresAt: number } | null = null

/** A one-hour installation token, minted from the App key and cached until 5 minutes before expiry. */
async function installationToken(): Promise<string> {
  if (cached && cached.expiresAt - Date.now() > 5 * 60_000) return cached.token
  const { appId, installationId, privateKeyPem } = credentials()
  const b64 = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: now - 60, exp: now + 540, iss: appId })}`
  const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(privateKeyPem, 'base64url')}`
  const response = await fetch(
    `${API}/app/installations/${installationId}/access_tokens`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: 'application/vnd.github+json',
      },
    },
  )
  if (!response.ok) throw new Error(`GitHub App token: HTTP ${response.status}`)
  const body = (await response.json()) as { token: string; expires_at: string }
  cached = { token: body.token, expiresAt: Date.parse(body.expires_at) }
  return body.token
}

async function request(
  method: string,
  path: string,
  accept: string,
  body?: object,
): Promise<Response> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `token ${await installationToken()}`,
      Accept: accept,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) {
    const text = await response.text()
    throw Object.assign(
      new Error(
        `GitHub ${method} ${path}: HTTP ${response.status} ${text.slice(0, 300)}`,
      ),
      {
        status: response.status,
      },
    )
  }
  return response
}

async function gh<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await request(
    method,
    path,
    'application/vnd.github+json',
    body,
  )
  return (await response.json()) as T
}

/** A text representation (diff, raw file) of a GitHub resource. */
async function ghText(path: string, accept: string): Promise<string> {
  return (await request('GET', path, accept)).text()
}

const statusOf = (error: unknown) =>
  error && typeof error === 'object' && 'status' in error
    ? (error as { status?: number }).status
    : undefined

/** Re-checks every path against the fix policy, independently of the tools that wrote them. */
export function assertFixPaths(files: readonly string[]): void {
  if (files.length === 0) throw new Error('the fix changed no files')
  if (files.length > FIX.maxFiles)
    throw new Error(
      `the fix changed ${files.length} files (max ${FIX.maxFiles})`,
    )
  for (const file of files) {
    if (file.startsWith('..') || file.startsWith('/'))
      throw new Error(`refused path ${file}`)
    if (FIX.forbiddenPaths.some((pattern) => pattern.test(file)))
      throw new Error(`refused human-only path ${file}`)
  }
}

export function fixBranchName(runKey: string, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/^fix(\([^)]*\))?:\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')
  const suffix = Buffer.from(runKey)
    .toString('base64url')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-8)
    .toLowerCase()
  return `${FIX.branchPrefix}${slug || 'finding'}-${suffix}`
}

type PullSummary = {
  number: number
  html_url: string
  head: { ref: string; sha: string }
}

export type OpenedPullRequest = {
  number: number
  url: string
  branch: string
  headSha: string
}

const opened = (pull: PullSummary): OpenedPullRequest => ({
  number: pull.number,
  url: pull.html_url,
  branch: pull.head.ref,
  headSha: pull.head.sha,
})

/** Blob + tree entries for `files` read from `workspace`. */
async function treeEntries(workspace: string, files: readonly string[]) {
  const tree = []
  for (const file of files) {
    const absolute = join(workspace, file)
    const content = await readFile(absolute)
    const blob = await gh<{ sha: string }>('POST', `/repos/${REPO}/git/blobs`, {
      content: content.toString('base64'),
      encoding: 'base64',
    })
    const executable = ((await stat(absolute)).mode & 0o111) !== 0
    tree.push({
      path: file,
      mode: executable ? '100755' : '100644',
      type: 'blob',
      sha: blob.sha,
    })
  }
  return tree
}

/**
 * Commit the workspace's changed files on top of the deployed snapshot commit
 * (so the PR diff is exactly the agent's change), push a `fix/agent-*` ref and
 * open a PR against develop. Idempotent: an existing branch or PR is reused,
 * so a crash between steps never opens a duplicate.
 */
export async function openFixPullRequest(input: {
  runKey: string
  workspace: string
  files: readonly string[]
  title: string
  body: string
}): Promise<OpenedPullRequest> {
  assertFixPaths(input.files)
  const branch = fixBranchName(input.runKey, input.title)
  if (!branch.startsWith(FIX.branchPrefix))
    throw new Error(`refused branch ${branch}`)

  const existing = await gh<PullSummary[]>(
    'GET',
    `/repos/${REPO}/pulls?state=all&head=${FIX.repo.owner}:${encodeURIComponent(branch)}`,
  )
  if (existing[0]) return opened(existing[0])

  const shortSha = process.env.GIT_SHA?.trim()
  if (!shortSha || shortSha === 'unknown')
    throw new Error(
      'GIT_SHA is not set; cannot base the fix on the deployed snapshot',
    )
  const base = await gh<{ sha: string; commit: { tree: { sha: string } } }>(
    'GET',
    `/repos/${REPO}/commits/${shortSha}`,
  )

  const tree = await treeEntries(input.workspace, input.files)
  const newTree = await gh<{ sha: string }>(
    'POST',
    `/repos/${REPO}/git/trees`,
    { base_tree: base.commit.tree.sha, tree },
  )
  const commit = await gh<{ sha: string }>(
    'POST',
    `/repos/${REPO}/git/commits`,
    {
      message: `${input.title}\n\nOpened by the Ship Fast durable fix agent (Qwen3.8-27B) from run ${input.runKey}.`,
      tree: newTree.sha,
      parents: [base.sha],
    },
  )
  try {
    await gh('POST', `/repos/${REPO}/git/refs`, {
      ref: `refs/heads/${branch}`,
      sha: commit.sha,
    })
  } catch (error) {
    // 422: the branch exists from an interrupted earlier attempt; point it at this commit.
    if (statusOf(error) !== 422) throw error
    await gh('PATCH', `/repos/${REPO}/git/refs/heads/${branch}`, {
      sha: commit.sha,
      force: true,
    })
  }
  const pull = await gh<PullSummary>('POST', `/repos/${REPO}/pulls`, {
    title: input.title,
    head: branch,
    base: FIX.baseBranch,
    body: input.body,
  })
  return opened(pull)
}

// ─── PR pipeline: read state, CI, diff; repair commits; merge ───────────────

/** The only branch the daemon ever merges into. Asserted on every merge. */
function assertDevelopBase(base: string): void {
  const mergeBase: string = FIX.baseBranch
  if (mergeBase !== 'develop')
    throw new Error(
      `refused: FIX.baseBranch is ${mergeBase}, the daemon only merges into develop`,
    )
  if (base !== mergeBase)
    throw new Error(
      `refused: PR base is ${base}, the daemon only merges into develop`,
    )
}

export type PullRequestInfo = {
  state: 'open' | 'closed'
  merged: boolean
  mergeable: boolean | null
  base: string
  headSha: string
  headRef: string
  mergeCommitSha: string | null
}

export async function getPullRequest(number: number): Promise<PullRequestInfo> {
  const pull = await gh<{
    state: 'open' | 'closed'
    merged: boolean
    mergeable: boolean | null
    merge_commit_sha: string | null
    base: { ref: string }
    head: { ref: string; sha: string }
  }>('GET', `/repos/${REPO}/pulls/${number}`)
  return {
    state: pull.state,
    merged: pull.merged,
    mergeable: pull.mergeable,
    base: pull.base.ref,
    headSha: pull.head.sha,
    headRef: pull.head.ref,
    mergeCommitSha: pull.merge_commit_sha,
  }
}

const OK_CONCLUSIONS = new Set(['success', 'neutral', 'skipped'])

const clipText = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}…` : value

export type CiState = {
  verdict: 'pending' | 'passed' | 'failed'
  checks: CheckResult[]
}

/**
 * CI relay contract with .github/scripts/ci-pr-report.mjs (keep in sync).
 * The App has no Checks / Commit statuses / Actions permission and the daemon
 * is reachable only over Tailscale, so CI posts its results as one PR comment
 * by github-actions[bot], edited in place on every run: the marker line, then
 * `<!-- data:<base64 JSON> -->` with { version: 1, sha, checks }. `sha` is the
 * PR head the run tested. Only workflows can post as github-actions[bot], and
 * a fix may never change `.github/` (FIX.forbiddenPaths), so a fix PR cannot
 * forge its own report.
 */
const CI_REPORT_MARKER = '<!-- ship-fast-ci-report -->'
const CI_REPORT_AUTHOR = 'github-actions[bot]'
const CI_REPORT_DATA = /^<!-- data:([A-Za-z0-9+/=]+) -->$/m

type CiReport = {
  version: number
  sha: string
  checks: { name: string; outcome: string; url: string; output: string }[]
}

function parseCiReport(body: string): CiReport | null {
  const match = CI_REPORT_DATA.exec(body)
  if (!match) return null
  try {
    const data = JSON.parse(
      Buffer.from(match[1], 'base64').toString('utf8'),
    ) as Partial<CiReport>
    if (
      data.version !== 1 ||
      typeof data.sha !== 'string' ||
      !Array.isArray(data.checks)
    )
      return null
    return { version: 1, sha: data.sha, checks: data.checks }
  } catch {
    return null
  }
}

/**
 * CI on `sha` of PR `number`, from the CI report comment (see above). Pending
 * until a report for exactly `sha` exists — CI posts it once every job has
 * finished, so a superseded or still-running head reads as pending. Passed
 * only when the report holds at least one check and each concluded success /
 * neutral / skipped; failed if any concluded anything else (failure,
 * cancelled, timed_out, ...).
 */
export async function readCi(number: number, sha: string): Promise<CiState> {
  let report: CiReport | null = null
  for (let page = 1; page <= 10 && !report; page++) {
    const comments = await gh<
      { user: { login: string } | null; body?: string | null }[]
    >(
      'GET',
      `/repos/${REPO}/issues/${number}/comments?per_page=100&page=${page}`,
    )
    for (const comment of comments) {
      const body = comment.body ?? ''
      if (
        comment.user?.login !== CI_REPORT_AUTHOR ||
        !body.startsWith(CI_REPORT_MARKER)
      )
        continue
      const parsed = parseCiReport(body)
      if (parsed?.sha === sha) report = parsed
    }
    if (comments.length < 100) break
  }
  if (!report) return { verdict: 'pending', checks: [] }
  const checks: CheckResult[] = report.checks.map((check) => ({
    name: String(check.name),
    outcome: String(check.outcome),
    url: String(check.url ?? ''),
    output: clipText(String(check.output ?? ''), PIPELINE.checkOutputMaxChars),
  }))
  const verdict =
    checks.length === 0
      ? 'pending'
      : checks.every((check) => OK_CONCLUSIONS.has(check.outcome))
        ? 'passed'
        : 'failed'
  return { verdict, checks }
}

/** The PR's diff pinned to `sha` (merge-base with develop, like the PR view), cut at PIPELINE.diffMaxBytes. */
export async function pullRequestDiff(sha: string): Promise<string> {
  const diff = await ghText(
    `/repos/${REPO}/compare/${FIX.baseBranch}...${sha}`,
    'application/vnd.github.v3.diff',
  )
  if (Buffer.byteLength(diff) <= PIPELINE.diffMaxBytes) return diff
  return `${Buffer.from(diff).subarray(0, PIPELINE.diffMaxBytes).toString('utf8')}\n… diff truncated at ${PIPELINE.diffMaxBytes} bytes`
}

/**
 * Make `workspace` (a copy of the deployed snapshot) match the PR branch at
 * `sha` for every file the PR changes, so a repair edits the PR's code and
 * not the snapshot's. Returns the repository-relative paths written.
 */
export async function checkoutPullRequestFiles(input: {
  number: number
  sha: string
  workspace: string
}): Promise<string[]> {
  const files = await gh<{ filename: string; status: string }[]>(
    'GET',
    `/repos/${REPO}/pulls/${input.number}/files?per_page=100`,
  )
  const written: string[] = []
  for (const file of files) {
    if (file.status === 'removed') continue
    const rel = normalize(file.filename)
    if (rel.startsWith('..') || isAbsolute(rel))
      throw new Error(`refused PR path ${file.filename}`)
    const response = await request(
      'GET',
      `/repos/${REPO}/contents/${rel.split('/').map(encodeURIComponent).join('/')}?ref=${input.sha}`,
      'application/vnd.github.raw+json',
    )
    const content = Buffer.from(await response.arrayBuffer())
    const absolute = join(input.workspace, rel)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, content)
    written.push(rel)
  }
  return written
}

/**
 * Commit a repair on top of the PR branch head (parent = `expectedHeadSha`,
 * tree = that head's tree + the repaired files) and fast-forward the branch,
 * never force. Refuses when the branch moved (a human pushed: they own it now).
 * Idempotent: if the head is already this run's commit on top of
 * `expectedHeadSha` (a crash after the push), that commit is returned.
 */
export async function updateFixPullRequest(input: {
  runKey: string
  branch: string
  expectedHeadSha: string
  workspace: string
  files: readonly string[]
  message: string
}): Promise<string> {
  if (!input.branch.startsWith(FIX.branchPrefix))
    throw new Error(`refused branch ${input.branch}`)
  assertFixPaths(input.files)
  const ref = await gh<{ object: { sha: string } }>(
    'GET',
    `/repos/${REPO}/git/ref/heads/${input.branch}`,
  )
  const head = ref.object.sha
  if (head !== input.expectedHeadSha) {
    const current = await gh<{ message: string; parents: { sha: string }[] }>(
      'GET',
      `/repos/${REPO}/git/commits/${head}`,
    )
    if (
      current.message.includes(input.runKey) &&
      current.parents[0]?.sha === input.expectedHeadSha
    )
      return head
    throw new Error(
      `the branch moved to ${head.slice(0, 7)} (expected ${input.expectedHeadSha.slice(0, 7)}); not committing over it`,
    )
  }
  const parent = await gh<{ tree: { sha: string } }>(
    'GET',
    `/repos/${REPO}/git/commits/${head}`,
  )
  const tree = await treeEntries(input.workspace, input.files)
  const newTree = await gh<{ sha: string }>(
    'POST',
    `/repos/${REPO}/git/trees`,
    { base_tree: parent.tree.sha, tree },
  )
  const commit = await gh<{ sha: string }>(
    'POST',
    `/repos/${REPO}/git/commits`,
    {
      message: `${input.message}\n\nRepair by the Ship Fast durable fix agent (Qwen3.8-27B) from run ${input.runKey}.`,
      tree: newTree.sha,
      parents: [head],
    },
  )
  await gh('PATCH', `/repos/${REPO}/git/refs/heads/${input.branch}`, {
    sha: commit.sha,
    force: false,
  })
  return commit.sha
}

export type MergeResult =
  | { merged: true; sha: string }
  | { merged: false; retry: boolean; reason: string }

/**
 * Squash-merge PR `number` into develop at exactly `sha`. Re-reads the PR and
 * refuses unless it is open, based on develop, still at `sha` and mergeable.
 * `mergeable: null` (GitHub still computing) is a retry; passing `sha` makes
 * GitHub itself refuse if the head moved in between.
 */
export async function mergePullRequest(input: {
  number: number
  sha: string
  title: string
}): Promise<MergeResult> {
  const pull = await getPullRequest(input.number)
  assertDevelopBase(pull.base)
  if (pull.state !== 'open')
    return { merged: false, retry: false, reason: 'the PR is no longer open' }
  if (pull.headSha !== input.sha)
    return {
      merged: false,
      retry: false,
      reason: `the head moved to ${pull.headSha.slice(0, 7)} after review`,
    }
  if (pull.mergeable === null)
    return {
      merged: false,
      retry: true,
      reason: 'GitHub is still computing mergeability',
    }
  if (!pull.mergeable)
    return {
      merged: false,
      retry: false,
      reason: 'GitHub reports a merge conflict with develop',
    }
  try {
    const result = await gh<{ merged: boolean; sha: string; message: string }>(
      'PUT',
      `/repos/${REPO}/pulls/${input.number}/merge`,
      {
        merge_method: 'squash',
        sha: input.sha,
        commit_title: `${input.title} (#${input.number})`,
      },
    )
    return result.merged
      ? { merged: true, sha: result.sha }
      : { merged: false, retry: false, reason: result.message }
  } catch (error) {
    // 405: not mergeable right now (e.g. required checks); 409: head moved.
    const status = statusOf(error)
    return {
      merged: false,
      retry: status === 405,
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}
