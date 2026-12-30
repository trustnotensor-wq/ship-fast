// Ship Fast durable agents: the LogRocket skill + commands, run unattended by
// pi-durable on exodus. One process owns the SQLite harness; every model call
// and tool call is checkpointed, so a crash or redeploy resumes mid-run, and
// every pipeline step is a ledger state, so it resumes too.
//
//   scheduler (code)   -> decides WHEN a report is due; requestId = run key, so
//                         a slot runs exactly once across restarts
//   reporters (Qwen)   -> debugall / visual / stats: open-ended investigation
//   delivery (code)    -> posts the structured report to Slack once
//   verifier (Kimi-K3) -> per finding: re-watches the replay, re-reads the code,
//                         checks PRODUCT-SPEC; confirmed | rejected | inconclusive
//   fixer (Qwen)       -> per CONFIRMED finding: edits a private repo copy
//   PR (code)          -> turns the edit into a fix/agent-* PR via the GitHub App
//   watcher (code)     -> polls the PR head's check runs + statuses:
//                         ci-pending -> ci-passed | ci-failed (| blocked after 120 min)
//   reviewer (Kimi-K3) -> once CI passed: reviews the diff; approve | request-changes
//   merge (code)       -> approved + CI green + mergeable + head == reviewed SHA
//                         -> squash-merge into develop (never main; AUTO_MERGE)
//   repair (Qwen)      -> on ci-failed / request-changes: commits on top of the PR
//                         branch, back to ci-pending; after 2 repairs -> needs-human
// Every step posts a threaded reply under the originating report in Slack.
import { execFile } from 'node:child_process'
import { chmod, chown, mkdir, readdir, rm } from 'node:fs/promises'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import {
  AssistantEntry,
  createRegistry,
  Harness,
  type Conversation,
} from '@earendil-works/pi-durable'
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'
import {
  AGENT_SHELL,
  AUTO_MERGE,
  DATA_DIR,
  FIX,
  FIX_WORK_ROOT,
  HTTP_PORT,
  JUDGE_MODEL,
  MODEL,
  PIPELINE,
  REPO_DIR,
  RUN_DEADLINE_MS,
  SCHEDULE,
  type Cadence,
  type JobKind,
  type LogRocketEnv,
  type ReportKind,
} from './config.ts'
import {
  assertFixPaths,
  checkoutPullRequestFiles,
  getPullRequest,
  mergePullRequest,
  openFixPullRequest,
  pullRequestDiff,
  readCi,
  updateFixPullRequest,
} from './github.ts'
import {
  findingIdentity,
  Ledger,
  type Finding,
  type PullRequestPhase,
  type PullRequestState,
  type RunRecord,
  type Verdict,
} from './ledger.ts'
import { AGENT_MODEL, agentModel, createWaferModels } from './model.ts'
import {
  buildFixTask,
  buildInstructions,
  buildRepairTask,
  buildReportTask,
  buildReviewTask,
  buildVerifyTask,
  describeFailedChecks,
  describeRequestedChanges,
} from './prompts.ts'
import {
  pipelineEvent,
  postFixResult,
  postNotice,
  postReviewResult,
  postRunReport,
  postVerdictResult,
} from './slack.ts'
import {
  FixerTools,
  ReporterTools,
  ReviewerTools,
  VerifierTools,
} from './tools.ts'

const ctx = BACKGROUND_CONTEXT
const run$ = promisify(execFile)

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value)
    throw new Error(
      `${name} is not set (it comes from Infisical prod via the Dokploy app env)`,
    )
  return value
}

const WAFER_API_KEY = requiredEnv('WAFER_API_KEY')
const HTTP_TOKEN = requiredEnv('AGENTS_HTTP_TOKEN')
for (const name of [
  'SLACK_BOT_TOKEN',
  'LOGROCKET_API_KEY_PROD',
  'LOGROCKET_API_KEY_STAGING',
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_INSTALLATION_ID',
]) {
  requiredEnv(name)
}

const log = (message: string, extra?: Record<string, unknown>) =>
  console.log(
    JSON.stringify({ t: new Date().toISOString(), message, ...extra }),
  )

// ─── Data directory: root-only state, readable fix workspaces ───────────────
// The daemon runs as root; the model's shell runs as `node`. The SQLite (the
// ledger and transcripts) must not be writable or readable by the model, and
// fix workspaces must be readable (to trace code) but not writable by it.

async function secureDataDir(): Promise<void> {
  await mkdir(FIX_WORK_ROOT, { recursive: true })
  for (const entry of await readdir(DATA_DIR)) {
    const path = join(DATA_DIR, entry)
    if (path === FIX_WORK_ROOT) continue
    await chown(path, 0, 0)
    await chmod(path, 0o600)
  }
  await chown(DATA_DIR, 0, 0)
  await chmod(DATA_DIR, 0o711)
  await chown(FIX_WORK_ROOT, 0, 0)
  await chmod(FIX_WORK_ROOT, 0o755)
}
await secureDataDir()

// ─── Harness ────────────────────────────────────────────────────────────────

const registry = createRegistry()
registry.install(ReporterTools)
registry.install(FixerTools)
registry.install(VerifierTools)
registry.install(ReviewerTools)

function extensionFor(kind: JobKind) {
  switch (kind) {
    case 'fix':
      return FixerTools
    case 'verify':
      return VerifierTools
    case 'review':
      return ReviewerTools
    default:
      return ReporterTools
  }
}

const isReportKind = (kind: JobKind): kind is ReportKind =>
  kind === 'debugall' || kind === 'visual' || kind === 'stats'

const harness = await Harness.open(
  await openNodeSqliteStorage(join(DATA_DIR, 'agents.sqlite')),
  {
    models: createWaferModels(WAFER_API_KEY),
    registry,
    // Every shell command goes through agent-shell, which drops to `node`.
    env: ({ cwd }) =>
      new NodeExecutionEnv({ cwd: cwd ?? REPO_DIR, shellPath: AGENT_SHELL }),
  },
  ctx,
)
harness.resume()

async function ledger() {
  const doc = await harness.snapshot(Ledger, ctx)
  return {
    runs: doc?.runs ?? {},
    fixes: doc?.fixes ?? {},
    verifies: doc?.verifies ?? {},
    outbox: doc?.outbox ?? [],
  }
}

async function updateRun(
  key: string,
  change: (run: RunRecord) => void,
): Promise<void> {
  await harness.commit(async (tx) => {
    const run = (await tx.doc(Ledger)).runs[key]
    if (run) change(run)
  }, ctx)
}

/** Ledger documents written before fix runs / the verify-review-merge pipeline existed lack the newer fields. */
async function migrateLedger(): Promise<void> {
  await harness.commit(async (tx) => {
    const doc = await tx.doc(Ledger)
    doc.fixes ??= {}
    doc.verifies ??= {}
    doc.outbox ??= []
    for (const run of Object.values(doc.runs)) {
      run.finding ??= null
      run.parentKey ??= null
      run.workspace ??= null
      run.changedFiles ??= []
      run.fix ??= null
      run.pullRequestUrl ??= null
      run.verdict ??= null
      run.verifyKey ??= null
      run.prOwnerKey ??= null
      run.review ??= null
      // Fix PRs opened before the pipeline existed carry no `pr` state and are left to humans.
      run.pr ??= null
    }
  }, ctx)
}
await migrateLedger()

// ─── One run ────────────────────────────────────────────────────────────────

type RunSpec = {
  key: string
  kind: JobKind
  env: LogRocketEnv
  days: number
  trigger: RunRecord['trigger']
  finding?: Finding
  parentKey?: string
  /** fix runs: the verify run that confirmed the finding. */
  verifyKey?: string
  /** repair fix runs and review runs: the fix run that owns the PR. */
  prOwnerKey?: string
}

function specOf(run: RunRecord): RunSpec {
  return {
    key: run.key,
    kind: run.kind,
    env: run.env,
    days: run.days,
    trigger: run.trigger,
    finding: run.finding ?? undefined,
    parentKey: run.parentKey ?? undefined,
    verifyKey: run.verifyKey ?? undefined,
    prOwnerKey: run.prOwnerKey ?? undefined,
  }
}

async function previousReport(kind: JobKind, env: LogRocketEnv) {
  const done = Object.values((await ledger()).runs)
    .filter((r) => r.kind === kind && r.env === env && r.report)
    .sort((a, b) => b.startedAt - a.startedAt)
  return done[0]?.report ?? null
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** `<kind>:<env>:<id>` -> `<id>`. */
const runId = (key: string) => key.split(':').slice(2).join(':')
const findingId = (finding: Finding) =>
  Buffer.from(findingIdentity(finding)).toString('base64url').slice(0, 40)
const slug = (key: string) => key.replace(/[^a-zA-Z0-9-]/g, '_')
/** Each verify run watches its replay into its own directory, so it never touches a report's frames. */
const verifyFrameDir = (key: string) => `/tmp/lr-verify/${slug(key)}`

function verdictOf(
  runs: Record<string, RunRecord>,
  run: RunRecord | undefined,
): Verdict | null {
  return run?.verifyKey ? (runs[run.verifyKey]?.verdict ?? null) : null
}

/** A root-owned copy of the snapshot: the model's shell (node) can read it, only the guarded tools can write it. */
async function freshWorkspace(key: string): Promise<string> {
  const workspace = join(FIX_WORK_ROOT, slug(key))
  await rm(workspace, { recursive: true, force: true })
  await run$('cp', ['-a', REPO_DIR, workspace])
  return workspace
}

/** The task text is fixed at creation and kept in the ledger, so a resume resubmits the identical request. */
async function startConversation(
  spec: RunSpec,
): Promise<Conversation | 'skipped'> {
  const { runs, fixes, verifies } = await ledger()
  const today = utcDay(Date.now())
  const startedToday = (kind: JobKind) =>
    Object.values(runs).filter(
      (r) => r.kind === kind && !r.prOwnerKey && utcDay(r.startedAt) === today,
    ).length
  let workspace: string | null = null
  let reviewSha: string | null = null
  let task: string
  switch (spec.kind) {
    case 'verify': {
      if (!spec.finding) throw new Error('a verify run needs a finding')
      const identity = findingIdentity(spec.finding)
      if (
        spec.trigger === 'finding' &&
        (verifies[identity] ||
          fixes[identity] ||
          startedToday('verify') >= PIPELINE.maxVerifiesPerDay)
      )
        return 'skipped'
      await rm(verifyFrameDir(spec.key), { recursive: true, force: true })
      task = buildVerifyTask({
        env: spec.env,
        finding: spec.finding,
        frameDir: verifyFrameDir(spec.key),
      })
      break
    }
    case 'fix': {
      if (!spec.finding) throw new Error('a fix run needs a finding')
      if (spec.prOwnerKey) {
        // Repair: only the run the PR state is waiting for, on the PR branch's files.
        const owner = runs[spec.prOwnerKey]
        const pr = owner?.pr
        if (
          !owner ||
          !pr ||
          pr.phase !== 'repairing' ||
          pr.repairKey !== spec.key
        )
          return 'skipped'
        workspace = await freshWorkspace(spec.key)
        await checkoutPullRequestFiles({
          number: pr.number,
          sha: pr.headSha,
          workspace,
        })
        task = await buildRepairTask({
          env: spec.env,
          finding: spec.finding,
          verdict: verdictOf(runs, owner),
          pullRequestUrl: pr.url,
          attempt: pr.attempts,
          failure: pr.lastFailure ?? '',
          diff: await pullRequestDiff(pr.headSha),
        })
        break
      }
      const identity = findingIdentity(spec.finding)
      if (
        spec.trigger === 'finding' &&
        (fixes[identity] || startedToday('fix') >= FIX.maxPerDay)
      )
        return 'skipped'
      workspace = await freshWorkspace(spec.key)
      task = await buildFixTask({
        env: spec.env,
        finding: spec.finding,
        verdict: spec.verifyKey
          ? (runs[spec.verifyKey]?.verdict ?? null)
          : null,
      })
      break
    }
    case 'review': {
      const owner = spec.prOwnerKey ? runs[spec.prOwnerKey] : undefined
      const pr = owner?.pr
      if (
        !owner?.finding ||
        !pr ||
        pr.phase !== 'ci-passed' ||
        pr.reviewKey !== spec.key
      )
        return 'skipped'
      reviewSha = pr.headSha
      task = buildReviewTask({
        finding: owner.finding,
        verdict: verdictOf(runs, owner),
        pullRequestUrl: pr.url,
        headSha: pr.headSha,
        checks: pr.checks,
        diff: await pullRequestDiff(pr.headSha),
      })
      break
    }
    default:
      task = await buildReportTask({
        ...spec,
        kind: spec.kind,
        previous: await previousReport(spec.kind, spec.env),
      })
  }
  return harness.createConversation(
    {
      ownership: { kind: 'ownerless' },
      agent: {
        model: agentModel(spec.kind),
        extensions: [extensionFor(spec.kind)],
        instructions: await buildInstructions(spec.kind),
        cwd: workspace ?? REPO_DIR,
      },
      init: async (tx, conversationId) => {
        const doc = await tx.doc(Ledger)
        if (spec.finding && spec.kind === 'fix' && !spec.prOwnerKey)
          doc.fixes[findingIdentity(spec.finding)] = spec.key
        if (spec.finding && spec.kind === 'verify')
          doc.verifies[findingIdentity(spec.finding)] = spec.key
        const ownerPr = spec.prOwnerKey ? doc.runs[spec.prOwnerKey]?.pr : null
        if (spec.kind === 'review' && ownerPr) ownerPr.reviewSha = reviewSha
        doc.runs[spec.key] = {
          key: spec.key,
          kind: spec.kind,
          env: spec.env,
          days: spec.days,
          trigger: spec.trigger,
          conversationId,
          startedAt: Date.now(),
          settledAt: null,
          status: 'running',
          report: null,
          finalText: null,
          error: null,
          slackTs: null,
          task,
          finding: spec.finding ?? null,
          parentKey: spec.parentKey ?? null,
          verdict: null,
          verifyKey: spec.verifyKey ?? null,
          prOwnerKey: spec.prOwnerKey ?? null,
          review: null,
          workspace,
          changedFiles: [],
          fix: null,
          pullRequestUrl: null,
          pr: null,
        }
      },
    },
    ctx,
  )
}

function assistantText(
  entry: { model?: readonly { role: string; content?: unknown }[] } | undefined,
): string {
  const message = entry?.model?.[0]
  if (message?.role !== 'assistant' || !Array.isArray(message.content))
    return ''
  return message.content
    .flatMap((block: { type?: string; text?: string }) =>
      block.type === 'text' && block.text ? [block.text] : [],
    )
    .join('')
    .trim()
}

async function conversationCost(conversation: Conversation): Promise<number> {
  let total = 0
  let cursor: Parameters<Conversation['entries']>[2]
  do {
    const page = await conversation.entries({}, 200, cursor, ctx)
    for (const entry of page.items) {
      for (const message of entry.model ?? []) {
        if (message.role === 'assistant')
          total += message.usage?.cost?.total ?? 0
      }
    }
    cursor = page.next
  } while (cursor)
  return total
}

function pullRequestBody(run: RunRecord, verdict: Verdict | null): string {
  const fix = run.fix
  const finding = run.finding
  return [
    '## What was wrong',
    fix?.summary ?? '',
    '',
    '## Evidence',
    `- Finding (${finding?.severity}): ${finding?.title}`,
    `- What the user saw: ${finding?.whatUserSaw}`,
    `- Replay: ${finding?.replayUrl || 'n/a'}`,
    `- Frames / HAR: ${fix?.evidence || finding?.evidence}`,
    '',
    `## Independent verification (${JUDGE_MODEL.id})`,
    verdict
      ? [
          `- Verdict: **${verdict.decision}** (run \`${run.verifyKey}\`)`,
          `- Why: ${verdict.reason}`,
          `- Frames the verifier opened: ${verdict.framesSeen.join(', ') || 'none'}`,
          `- Code: ${verdict.codeLocation}`,
          `- Product spec: ${verdict.specConflict}`,
        ].join('\n')
      : 'None: this fix was started by hand without a verify run.',
    '',
    '## Where',
    fix?.mechanism ?? '',
    '',
    '## Verification',
    fix?.verification ?? 'unverified',
    '',
    'The agent cannot typecheck or run tests in its sandbox: CI on this PR is the first real check.',
    '',
    '## Not changed',
    fix?.notChanged ?? '',
    '',
    '## What happens next',
    `- CI gates this PR: every check run and commit status on the head must pass (${PIPELINE.ciTimeoutMs / 60_000} min limit).`,
    `- Then ${JUDGE_MODEL.id} reviews the diff against the finding, the verdict and the repository rules.`,
    AUTO_MERGE
      ? '- If it approves and GitHub reports the PR mergeable at the reviewed commit, the daemon squash-merges it into `develop`.'
      : '- If it approves, a human merges it (AUTO_MERGE is off in `ops/durable-agents/src/config.ts`).',
    `- Failed CI or requested changes start up to ${PIPELINE.maxRepairs} automatic repairs committed on this branch; after that a human takes over.`,
    '- Promotion from `develop` to `main` stays human. To take over at any time, push to this branch or close the PR.',
    '',
    '---',
    `Opened by the Ship Fast durable fix agent (${MODEL.id} on exodus), run \`${run.key}\`, from report \`${run.parentKey ?? 'manual'}\`.`,
    `Based on the deployed snapshot \`${process.env.GIT_SHA ?? 'unknown'}\`. Every step is posted in the report's Slack thread.`,
  ].join('\n')
}

function newPullRequestState(opened: {
  number: number
  url: string
  branch: string
  headSha: string
}): PullRequestState {
  const now = Date.now()
  return {
    ...opened,
    phase: 'ci-pending',
    attempts: 0,
    openedAt: now,
    phaseChangedAt: now,
    headSince: now,
    lastPolledAt: 0,
    checks: [],
    reviewKey: null,
    reviewSha: null,
    repairKey: null,
    lastFailure: null,
    mergedAt: null,
    mergeSha: null,
    note: null,
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** Fix runs only: turn the agent's edits into a PR or a repair commit (daemon code, App token), then drop the workspace. */
async function finishFix(key: string): Promise<void> {
  const { runs } = await ledger()
  const run = runs[key]
  if (!run || run.kind !== 'fix' || run.pullRequestUrl) return
  const owner = run.prOwnerKey ? runs[run.prOwnerKey] : undefined
  const ownerPr = owner?.pr
  if (
    run.status === 'reported' &&
    run.fix?.decision === 'fixed' &&
    run.workspace
  ) {
    try {
      if (run.prOwnerKey) {
        // Repair: commit on top of the PR branch, then CI starts over.
        if (
          !owner ||
          !ownerPr ||
          ownerPr.phase !== 'repairing' ||
          ownerPr.repairKey !== key
        )
          throw new Error('the PR is no longer waiting for this repair')
        assertFixPaths([
          ...new Set([...owner.changedFiles, ...run.changedFiles]),
        ])
        const sha = await updateFixPullRequest({
          runKey: run.key,
          branch: ownerPr.branch,
          expectedHeadSha: ownerPr.headSha,
          workspace: run.workspace,
          files: run.changedFiles,
          message: run.fix.prTitle.startsWith('fix')
            ? run.fix.prTitle
            : `fix: ${run.fix.prTitle}`,
        })
        await harness.commit(async (tx) => {
          const doc = await tx.doc(Ledger)
          const r = doc.runs[key]
          const o = run.prOwnerKey ? doc.runs[run.prOwnerKey] : undefined
          if (!r || !o?.pr) return
          r.pullRequestUrl = o.pr.url
          for (const file of r.changedFiles)
            if (!o.changedFiles.includes(file)) o.changedFiles.push(file)
          const now = Date.now()
          Object.assign(o.pr, {
            headSha: sha,
            phase: 'ci-pending',
            phaseChangedAt: now,
            headSince: now,
            lastPolledAt: 0,
            checks: [],
            reviewKey: null,
            reviewSha: null,
            repairKey: null,
            note: null,
          } satisfies Partial<PullRequestState>)
        }, ctx)
        log('repair pushed', { key, sha })
      } else {
        const pull = await openFixPullRequest({
          runKey: run.key,
          workspace: run.workspace,
          files: run.changedFiles,
          title: run.fix.prTitle.startsWith('fix')
            ? run.fix.prTitle
            : `fix: ${run.fix.prTitle}`,
          body: pullRequestBody(run, verdictOf(runs, run)),
        })
        await updateRun(key, (r) => {
          r.pullRequestUrl = pull.url
          r.pr ??= newPullRequestState(pull)
        })
        log('fix PR opened', { key, url: pull.url })
      }
    } catch (error) {
      await updateRun(key, (r) => {
        r.error = `${run.prOwnerKey ? 'no repair commit' : 'no PR'}: ${errorText(error)}`
      })
      log('fix PR refused', { key, error: String(error) })
    }
  }
  if (run.workspace) {
    await rm(run.workspace, { recursive: true, force: true })
    await updateRun(key, (r) => {
      r.workspace = null
    })
  }
}

async function deliver(key: string): Promise<void> {
  const { runs } = await ledger()
  const run = runs[key]
  if (!run || run.status === 'running') return
  if (run.kind === 'fix') await finishFix(key)
  const fresh = (await ledger()).runs[key]
  if (!fresh) return
  if (!fresh.slackTs) {
    const conversation = await harness.conversation(
      fresh.conversationId as Conversation['id'],
      ctx,
    )
    const cost = conversation ? await conversationCost(conversation) : 0
    const parentTs = fresh.parentKey
      ? (runs[fresh.parentKey]?.slackTs ?? null)
      : null
    const posted =
      fresh.kind === 'fix'
        ? await postFixResult(fresh, cost, parentTs)
        : fresh.kind === 'verify'
          ? await postVerdictResult(fresh, cost, parentTs)
          : fresh.kind === 'review'
            ? await postReviewResult(fresh, cost, parentTs)
            : await postRunReport(fresh, cost)
    if ('error' in posted) {
      log('slack delivery failed', { key, error: posted.error })
      // A report's findings thread under its post, so nothing starts before it is posted.
      // A pipeline step moves on; its Slack reply is retried by the scheduler tick.
      if (isReportKind(fresh.kind)) return
    } else {
      await updateRun(key, (r) => {
        r.slackTs = posted.ts
      })
      log('reported', {
        key,
        findings: fresh.report?.findings.length ?? null,
        verdict: fresh.verdict?.decision ?? null,
        review: fresh.review?.decision ?? null,
        pr: fresh.pullRequestUrl,
        cost,
      })
    }
  }
  await advance(key)
}

async function execute(spec: RunSpec): Promise<void> {
  const existing = (await ledger()).runs[spec.key]
  if (existing && existing.status !== 'running') return deliver(spec.key)

  let conversation: Conversation | undefined
  if (existing) {
    conversation = await harness.conversation(
      existing.conversationId as Conversation['id'],
      ctx,
    )
    log('resuming run', { key: spec.key })
  } else {
    // A report's scratch output (pool JSON, frames, sweep sheets) is already in
    // its transcript; a new report clears it so it cannot read stale files.
    // Verify / fix / review runs work from a delivered report's findings, whose
    // evidence points into that scratch, so they never clear it.
    if (isReportKind(spec.kind))
      await Promise.all(
        [
          '/tmp/lr-pool.json',
          '/tmp/lr-batch.json',
          '/tmp/lr-frames',
          '/tmp/lr-sweep',
          '/tmp/lr-verify',
        ].map((p) => rm(p, { recursive: true, force: true })),
      )
    const started = await startConversation(spec)
    if (started === 'skipped') {
      log('run skipped (already taken, daily cap, or the PR moved on)', {
        key: spec.key,
      })
      return
    }
    conversation = started
    log('started run', { key: spec.key, conversationId: conversation.id })
  }
  const record = (await ledger()).runs[spec.key]
  if (!conversation || !record) {
    await updateRun(spec.key, (r) => {
      r.status = 'failed'
      r.error = 'conversation missing from storage'
    })
    return deliver(spec.key)
  }

  const submission = await conversation.submit(
    { type: 'input', content: record.task, requestId: spec.key },
    ctx,
  )
  const remaining = Math.max(0, record.startedAt + RUN_DEADLINE_MS - Date.now())
  let timer: NodeJS.Timeout | undefined
  const settled = await Promise.race([
    submission.wait(ctx),
    new Promise<'deadline'>((resolve) => {
      timer = setTimeout(() => resolve('deadline'), remaining)
    }),
  ])
  clearTimeout(timer)

  if (settled === 'deadline') {
    await conversation.abort(ctx)
    await updateRun(spec.key, (r) => {
      r.status = 'failed'
      r.settledAt = Date.now()
      r.error = `aborted after the ${RUN_DEADLINE_MS / 60_000} min deadline`
    })
  } else if (settled.status === 'done' && settled.type === 'input') {
    const answer = await conversation.commit(
      (tx) => tx.entry(AssistantEntry, settled.answer),
      ctx,
    )
    const text = assistantText(answer)
    await updateRun(spec.key, (r) => {
      r.status = 'reported'
      r.settledAt = Date.now()
      r.finalText = text || null
    })
  } else {
    const reason =
      settled.status === 'unanswered'
        ? settled.reason
        : `settled as ${settled.status}`
    await updateRun(spec.key, (r) => {
      r.status = 'failed'
      r.settledAt = Date.now()
      r.error = reason
    })
  }
  await deliver(spec.key)
}

// ─── Queue: one agent at a time (exodus has little spare RAM) ───────────────

const queued = new Set<string>()
let chain: Promise<void> = Promise.resolve()

function enqueue(spec: RunSpec): boolean {
  if (queued.has(spec.key)) return false
  queued.add(spec.key)
  chain = chain
    .then(() => execute(spec))
    .catch((error: unknown) =>
      log('run crashed', { key: spec.key, error: String(error) }),
    )
    .finally(() => queued.delete(spec.key))
  return true
}

// ─── Pipeline: what a settled, delivered run starts next ────────────────────

/** After a delivered run, start its next step. Idempotent: every step re-checks the ledger, so recovery may call it again. */
async function advance(key: string): Promise<void> {
  const { runs, fixes } = await ledger()
  const run = runs[key]
  if (!run || run.status === 'running') return
  switch (run.kind) {
    case 'debugall':
    case 'visual':
    case 'stats':
      return enqueueVerifies(run)
    case 'verify': {
      if (run.verdict?.decision !== 'confirmed' || !run.finding) return
      if (
        Date.now() - (run.settledAt ?? run.startedAt) >
        PIPELINE.verdictMaxAgeMs
      )
        return
      const fixKey = `fix:${run.env}:${runId(run.key)}`
      if (runs[fixKey]) return
      if (run.trigger !== 'manual' && fixes[findingIdentity(run.finding)])
        return
      enqueue({
        key: fixKey,
        kind: 'fix',
        env: run.env,
        days: run.days,
        trigger: run.trigger,
        finding: run.finding,
        parentKey: run.parentKey ?? undefined,
        verifyKey: run.key,
      })
      return
    }
    case 'fix': {
      // A successful repair already moved the PR back to ci-pending in finishFix.
      const ownerKey = run.prOwnerKey
      if (!ownerKey) return
      await transition(
        ownerKey,
        (pr) => pr.phase === 'repairing' && pr.repairKey === key,
        (pr) => {
          pr.phase = 'needs-human'
          pr.repairKey = null
          pr.note = `repair run ${key} produced no commit: ${run.error ?? run.fix?.notChanged ?? 'the agent did not finish'}`
          return ['needs-human']
        },
      )
      return
    }
    case 'review': {
      const ownerKey = run.prOwnerKey
      if (!ownerKey) return
      const review = run.review
      await transition(
        ownerKey,
        (pr) => pr.phase === 'ci-passed' && pr.reviewKey === key,
        (pr, owner) => {
          if (run.status !== 'reported' || !review) {
            pr.phase = 'needs-human'
            pr.note = `the ${JUDGE_MODEL.id} review did not finish: ${run.error ?? 'no submit_review'}`
            return ['needs-human']
          }
          if (pr.reviewSha !== pr.headSha) {
            // The head moved while the review ran: review the new head after its CI.
            pr.phase = 'ci-pending'
            pr.reviewKey = null
            pr.reviewSha = null
            pr.lastPolledAt = 0
            return []
          }
          if (review.decision === 'approve') {
            pr.phase = 'approved'
            pr.lastPolledAt = 0
            return AUTO_MERGE ? [] : ['awaiting-merge']
          }
          pr.lastFailure = describeRequestedChanges(review)
          return ['changes-requested', ...repairOrStop(pr, owner)]
        },
      )
      await ensurePipelineRuns(ownerKey)
      return
    }
  }
}

/** After a delivered `debugall`/`visual` report: one verify run per eligible finding not already taken (dedupe + daily cap re-checked at start). */
async function enqueueVerifies(report: RunRecord): Promise<void> {
  const { runs, fixes, verifies } = await ledger()
  if (!report.report || !FIX.fromReports.includes(report.kind as ReportKind))
    return
  if (utcDay(report.startedAt) !== utcDay(Date.now())) return
  for (const finding of report.report.findings) {
    if (!FIX.severities.includes(finding.severity)) continue
    const identity = findingIdentity(finding)
    if (verifies[identity] || fixes[identity]) continue
    const key = `verify:${report.env}:${findingId(finding)}`
    if (runs[key]) continue
    enqueue({
      key,
      kind: 'verify',
      env: report.env,
      days: report.days,
      trigger: 'finding',
      finding,
      parentKey: report.key,
    })
  }
}

// ─── PR watcher (daemon code, no model) ─────────────────────────────────────

type Step = Parameters<typeof pipelineEvent>[0]
/** Steps that are also shown in the channel, not only in the thread. */
const BROADCAST: ReadonlySet<Step> = new Set<Step>([
  'merged',
  'blocked',
  'needs-human',
])
const ACTIVE: ReadonlySet<PullRequestPhase> = new Set<PullRequestPhase>([
  'ci-pending',
  'ci-passed',
  'approved',
  'repairing',
])

let noticeCounter = 0

/**
 * Atomically change one PR's pipeline state if `guard` still holds, and queue
 * a Slack reply per returned step in the ledger outbox (same commit), so a
 * transition and its notification are never lost or doubled by a restart.
 */
async function transition(
  ownerKey: string,
  guard: (pr: PullRequestState) => boolean,
  change: (pr: PullRequestState, owner: RunRecord) => Step[],
): Promise<boolean> {
  // Written inside the commit callback (control-flow analysis does not see that, hence an object).
  const result: {
    applied: boolean
    moved: { from: PullRequestPhase; to: PullRequestPhase } | null
  } = { applied: false, moved: null }
  await harness.commit(async (tx) => {
    const doc = await tx.doc(Ledger)
    const owner = doc.runs[ownerKey]
    const pr = owner?.pr
    if (!owner || !pr || !guard(pr)) return
    const before = pr.phase
    const steps = change(pr, owner)
    const now = Date.now()
    if (pr.phase !== before) {
      pr.phaseChangedAt = now
      result.moved = { from: before, to: pr.phase }
    }
    for (const step of steps)
      doc.outbox.push({
        id: `${ownerKey}#${now}#${noticeCounter++}#${step}`,
        env: owner.env,
        parentKey: owner.parentKey,
        event: pipelineEvent(step, owner, pr),
        broadcast: BROADCAST.has(step),
        createdAt: now,
      })
    result.applied = true
  }, ctx)
  if (result.moved) log('pipeline transition', { ownerKey, ...result.moved })
  if (result.applied) await flushOutbox()
  return result.applied
}

/** Start a repair (attempt N of PIPELINE.maxRepairs), or stop at needs-human. Called inside a transition. */
function repairOrStop(pr: PullRequestState, owner: RunRecord): Step[] {
  pr.reviewKey = null
  pr.reviewSha = null
  if (pr.attempts >= PIPELINE.maxRepairs) {
    pr.phase = 'needs-human'
    pr.repairKey = null
    pr.note = `${PIPELINE.maxRepairs} automatic repairs did not get the PR through CI and review`
    return ['needs-human']
  }
  pr.attempts += 1
  pr.repairKey = `${owner.key}-repair-${pr.attempts}`
  pr.phase = 'repairing'
  return ['repairing']
}

/** One review per PR head: `review:<env>:<fix id>-<sha7>`, so a stale review can never be applied to a newer head. */
const reviewKeyFor = (owner: RunRecord, pr: PullRequestState) =>
  `review:${owner.env}:${runId(owner.key)}-${pr.headSha.slice(0, 7)}`

/** Make sure the run a PR phase waits for is queued (after a restart, or a crash between commit and enqueue). */
async function ensurePipelineRuns(ownerKey: string): Promise<void> {
  const owner = (await ledger()).runs[ownerKey]
  const pr = owner?.pr
  if (!owner?.finding || !pr) return
  const base = {
    env: owner.env,
    days: owner.days,
    trigger: owner.trigger,
    finding: owner.finding,
    parentKey: owner.parentKey ?? undefined,
    verifyKey: owner.verifyKey ?? undefined,
    prOwnerKey: ownerKey,
  }
  if (pr.phase === 'ci-passed' && pr.reviewKey)
    enqueue({ ...base, key: pr.reviewKey, kind: 'review' })
  if (pr.phase === 'repairing' && pr.repairKey)
    enqueue({ ...base, key: pr.repairKey, kind: 'fix' })
}

/** Merge gate: AUTO_MERGE, review approved `reviewSha` == head, CI still green on it, PR open + mergeable + based on develop. */
async function tryMerge(ownerKey: string, pr: PullRequestState): Promise<void> {
  if (!AUTO_MERGE || !pr.reviewSha || pr.reviewSha !== pr.headSha) return
  const sha = pr.reviewSha
  const guard = (p: PullRequestState) =>
    p.phase === 'approved' && p.headSha === sha
  const ci = await readCi(pr.number, sha)
  if (ci.verdict === 'failed') {
    await transition(ownerKey, guard, (p, owner) => {
      p.checks = ci.checks
      p.lastFailure = describeFailedChecks(ci.checks)
      return ['ci-failed', ...repairOrStop(p, owner)]
    })
    return ensurePipelineRuns(ownerKey)
  }
  if (ci.verdict === 'pending') return
  const owner = (await ledger()).runs[ownerKey]
  let result: Awaited<ReturnType<typeof mergePullRequest>>
  try {
    result = await mergePullRequest({
      number: pr.number,
      sha,
      title:
        owner?.fix?.prTitle ?? `fix: ${owner?.finding?.title ?? 'agent fix'}`,
    })
  } catch (error) {
    result = { merged: false, retry: false, reason: errorText(error) }
  }
  if (result.merged) {
    const mergeSha = result.sha
    await transition(ownerKey, guard, (p) => {
      p.phase = 'merged'
      p.mergedAt = Date.now()
      p.mergeSha = mergeSha
      p.note = null
      return ['merged']
    })
    log('fix PR merged', { ownerKey, number: pr.number, mergeSha })
    return
  }
  const reason = result.reason
  const retry = result.retry
  if (retry && Date.now() - pr.phaseChangedAt < PIPELINE.mergeableTimeoutMs) {
    await transition(ownerKey, guard, (p) => {
      p.note = reason
      return []
    })
    return
  }
  await transition(ownerKey, guard, (p) => {
    p.phase = retry ? 'blocked' : 'needs-human'
    p.note = `not merged: ${reason}`
    return [retry ? 'blocked' : 'needs-human']
  })
}

async function pollPullRequest(ownerKey: string): Promise<void> {
  const owner = (await ledger()).runs[ownerKey]
  const pr = owner?.pr
  if (!owner || !pr || !ACTIVE.has(pr.phase)) return
  const phase = pr.phase
  const sha = pr.headSha
  const same = (p: PullRequestState) => p.phase === phase && p.headSha === sha
  await transition(ownerKey, same, (p) => {
    p.lastPolledAt = Date.now()
    return []
  })

  const info = await getPullRequest(pr.number)
  if (info.state === 'closed') {
    await transition(ownerKey, same, (p) => {
      p.phase = 'closed'
      p.note = info.merged
        ? `merged outside the pipeline (${info.mergeCommitSha ?? '?'})`
        : 'closed without merging'
      return ['closed']
    })
    return
  }
  if (info.headSha !== sha && phase !== 'repairing') {
    // Someone else pushed: CI and review start over on the new head.
    await transition(ownerKey, same, (p) => {
      p.headSha = info.headSha
      p.headSince = Date.now()
      p.phase = 'ci-pending'
      p.checks = []
      p.reviewKey = null
      p.reviewSha = null
      p.lastPolledAt = 0
      p.note = `head moved to ${info.headSha.slice(0, 7)} outside the pipeline; CI and review restart`
      return []
    })
    return
  }

  switch (phase) {
    case 'ci-pending': {
      const ci = await readCi(pr.number, sha)
      if (ci.verdict === 'passed') {
        await transition(ownerKey, same, (p, o) => {
          p.checks = ci.checks
          p.phase = 'ci-passed'
          p.reviewKey = reviewKeyFor(o, p)
          return ['ci-passed']
        })
      } else if (ci.verdict === 'failed') {
        await transition(ownerKey, same, (p, o) => {
          p.checks = ci.checks
          p.lastFailure = describeFailedChecks(ci.checks)
          return ['ci-failed', ...repairOrStop(p, o)]
        })
      } else if (Date.now() - pr.headSince > PIPELINE.ciTimeoutMs) {
        await transition(ownerKey, same, (p) => {
          p.checks = ci.checks
          p.phase = 'blocked'
          p.note = `CI did not finish within ${PIPELINE.ciTimeoutMs / 60_000} min (${ci.checks.length} checks seen)`
          return ['blocked']
        })
      } else {
        await transition(ownerKey, same, (p) => {
          p.checks = ci.checks
          return []
        })
      }
      return ensurePipelineRuns(ownerKey)
    }
    case 'ci-passed':
    case 'repairing': {
      // The review / repair run is queued behind other runs; give up if it never starts.
      const waitingFor = phase === 'ci-passed' ? pr.reviewKey : pr.repairKey
      const runs = (await ledger()).runs
      if (
        (!waitingFor || !runs[waitingFor]) &&
        !queued.has(waitingFor ?? '') &&
        Date.now() - pr.phaseChangedAt > PIPELINE.ciTimeoutMs
      ) {
        await transition(ownerKey, same, (p) => {
          p.phase = 'needs-human'
          p.note = `the ${phase === 'ci-passed' ? 'review' : 'repair'} run ${waitingFor ?? ''} could not start within ${PIPELINE.ciTimeoutMs / 60_000} min`
          return ['needs-human']
        })
        return
      }
      return ensurePipelineRuns(ownerKey)
    }
    case 'approved':
      return tryMerge(ownerKey, pr)
  }
}

let watching = false

/** Every tick: poll each active fix PR at most every PIPELINE.pollEveryMs. */
async function watchPullRequests(): Promise<void> {
  if (watching) return
  watching = true
  try {
    const owners = Object.values((await ledger()).runs).filter(
      (r) =>
        r.pr &&
        ACTIVE.has(r.pr.phase) &&
        Date.now() - r.pr.lastPolledAt >= PIPELINE.pollEveryMs,
    )
    for (const owner of owners) {
      try {
        await pollPullRequest(owner.key)
      } catch (error) {
        log('PR poll failed', { key: owner.key, error: String(error) })
        await transition(
          owner.key,
          (p) => ACTIVE.has(p.phase),
          (p) => {
            p.note = `last poll failed: ${errorText(error)}`
            // GitHub keeps refusing (e.g. a permission the App lacks): stop and tell a human.
            if (Date.now() - p.phaseChangedAt <= PIPELINE.ciTimeoutMs) return []
            p.phase = 'blocked'
            return ['blocked']
          },
        )
      }
    }
  } finally {
    watching = false
  }
}

let flushing = false

/** Post queued pipeline transitions in order; stop at the first failure and retry on the next tick. */
async function flushOutbox(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    const { runs, outbox } = await ledger()
    for (const notice of outbox) {
      const parentTs = notice.parentKey
        ? (runs[notice.parentKey]?.slackTs ?? null)
        : null
      const posted = await postNotice(notice, parentTs)
      if ('error' in posted) {
        log('slack notice failed', { id: notice.id, error: posted.error })
        return
      }
      await harness.commit(async (tx) => {
        const doc = await tx.doc(Ledger)
        const index = doc.outbox.findIndex((n) => n.id === notice.id)
        if (index >= 0) doc.outbox.splice(index, 1)
      }, ctx)
    }
  } finally {
    flushing = false
  }
}

const slackRetryAt = new Map<string, number>()

/** Settled runs whose Slack post failed: re-deliver (posts, then advances) at most every 5 minutes, for a day. */
async function retryUndelivered(): Promise<void> {
  const now = Date.now()
  for (const run of Object.values((await ledger()).runs)) {
    if (run.status === 'running' || run.slackTs || queued.has(run.key)) continue
    if (now - (run.settledAt ?? run.startedAt) > 24 * 60 * 60_000) continue
    if ((slackRetryAt.get(run.key) ?? 0) > now) continue
    slackRetryAt.set(run.key, now + 5 * 60_000)
    enqueue(specOf(run))
  }
}

// ─── Scheduler ──────────────────────────────────────────────────────────────

/** The most recent due slot for a cadence, or null before the first one today. */
export function currentSlot(cadence: Cadence, now: Date): string | null {
  const day = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  )
  if (cadence.every === 'day') {
    return now.getUTCHours() >= cadence.atUtcHour
      ? day.toISOString().slice(0, 10)
      : null
  }
  let back = (day.getUTCDay() - cadence.weekday + 7) % 7
  if (back === 0 && now.getUTCHours() < cadence.atUtcHour) back = 7
  day.setUTCDate(day.getUTCDate() - back)
  return `week-of-${day.toISOString().slice(0, 10)}`
}

async function tick(): Promise<void> {
  const { runs } = await ledger()
  for (const job of SCHEDULE) {
    const slot = currentSlot(job.cadence, new Date())
    if (!slot) continue
    const key = `${job.kind}:${job.env}:${slot}`
    if (!runs[key])
      enqueue({
        key,
        kind: job.kind,
        env: job.env,
        days: job.days,
        trigger: 'schedule',
      })
  }
  // The pipeline is ledger state, so all of this resumes after a restart.
  await watchPullRequests()
  await retryUndelivered()
  await flushOutbox()
}

// Recover: finish interrupted runs (verify / fix / review included, under their
// original requestId), post anything settled but undelivered, and re-advance
// delivered runs (verify runs a crash dropped between a report and its
// verifies, fixes for confirmed verdicts, review / repair outcomes). Open PRs
// resume from their `pr` phase on the first tick.
for (const run of Object.values((await ledger()).runs)) {
  if (run.status === 'running' || !run.slackTs) enqueue(specOf(run))
  else await advance(run.key)
}
for (const run of Object.values((await ledger()).runs))
  if (run.pr && ACTIVE.has(run.pr.phase)) await ensurePipelineRuns(run.key)
await tick()
setInterval(
  () =>
    void tick().catch((error: unknown) =>
      log('tick failed', { error: String(error) }),
    ),
  60_000,
)

// ─── Operator API (Tailscale only) ──────────────────────────────────────────

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body, null, 2))
}

async function readJson(
  req: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

async function transcript(key: string): Promise<string | undefined> {
  const run = (await ledger()).runs[key]
  if (!run) return undefined
  const conversation = await harness.conversation(
    run.conversationId as Conversation['id'],
    ctx,
  )
  if (!conversation) return undefined
  const lines: string[] = []
  let cursor: Parameters<Conversation['entries']>[2]
  do {
    const page = await conversation.entries({}, 200, cursor, ctx)
    for (const entry of page.items) {
      for (const message of [...(entry.model ?? [])].reverse()) {
        if (typeof message.content === 'string') {
          lines.push(`[${message.role}] ${message.content}`)
          continue
        }
        for (const part of [...message.content].reverse()) {
          if (part.type === 'text') lines.push(`[${message.role}] ${part.text}`)
          else if (part.type === 'toolCall')
            lines.push(
              `[tool call] ${part.name} ${JSON.stringify(part.arguments)}`,
            )
          else if (part.type === 'image')
            lines.push(`[${message.role}] <image>`)
        }
      }
    }
    cursor = page.next
  } while (cursor)
  // entries() pages newest first
  return lines.reverse().join('\n\n')
}

/** Kinds `POST /runs` starts. A review needs an open PR in the pipeline, so it is never started by hand. */
const KINDS: readonly JobKind[] = [
  'debugall',
  'visual',
  'stats',
  'fix',
  'verify',
]
const ENVS: readonly LogRocketEnv[] = ['staging', 'prod']
const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const

function parseFinding(value: unknown): Finding | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const text = (name: string) =>
    typeof v[name] === 'string' ? (v[name] as string) : ''
  const severity = SEVERITIES.find((s) => s === v.severity)
  if (!severity || !text('title') || !text('code')) return null
  return {
    severity,
    title: text('title'),
    layer: text('layer'),
    whatUserSaw: text('whatUserSaw'),
    evidence: text('evidence'),
    replayUrl: text('replayUrl'),
    code: text('code'),
    suggestedFix: text('suggestedFix'),
  }
}

createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://agents')
    if (url.pathname === '/health') {
      return send(res, 200, {
        ok: true,
        sha: process.env.GIT_SHA,
        model: AGENT_MODEL,
        judgeModel: agentModel('verify'),
        autoMerge: AUTO_MERGE,
        queued: [...queued],
        schedule: SCHEDULE,
      })
    }
    if (req.headers.authorization !== `Bearer ${HTTP_TOKEN}`)
      return send(res, 401, { error: 'unauthorized' })

    if (req.method === 'GET' && url.pathname === '/runs') {
      const doc = await ledger()
      const all = Object.values(doc.runs).sort(
        (a, b) => b.startedAt - a.startedAt,
      )
      // One line per fix PR in the pipeline, newest first; full state is on each run's `pr`.
      const pullRequests = all.flatMap((r) =>
        r.pr
          ? [
              {
                key: r.key,
                url: r.pr.url,
                phase: r.pr.phase,
                attempts: r.pr.attempts,
                headSha: r.pr.headSha,
                reviewKey: r.pr.reviewKey,
                repairKey: r.pr.repairKey,
                note: r.pr.note,
              },
            ]
          : [],
      )
      const runs = all.map(({ task: _task, ...run }) => run)
      return send(res, 200, {
        pullRequests,
        outbox: doc.outbox.length,
        runs,
      })
    }
    const match = url.pathname.match(/^\/runs\/([^/]+)\/transcript$/)
    if (req.method === 'GET' && match) {
      const text = await transcript(decodeURIComponent(match[1] ?? ''))
      if (text === undefined) return send(res, 404, { error: 'unknown run' })
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      return res.end(text)
    }
    if (req.method === 'POST' && url.pathname === '/runs') {
      const body = await readJson(req)
      const kind = KINDS.find((k) => k === body.kind)
      const env = ENVS.find((e) => e === body.env)
      if (!kind || !env)
        return send(res, 400, {
          error: `kind must be one of ${KINDS}, env one of ${ENVS}`,
        })
      const needsFinding = kind === 'fix' || kind === 'verify'
      const finding = needsFinding ? parseFinding(body.finding) : null
      if (needsFinding && !finding)
        return send(res, 400, {
          error: `a ${kind} needs finding {severity, title, code, ...}`,
        })
      const days =
        typeof body.days === 'number' && body.days > 0 && body.days <= 30
          ? Math.floor(body.days)
          : 7
      const requestId =
        typeof body.requestId === 'string' && body.requestId
          ? body.requestId
          : String(Date.now())
      const key = `${kind}:${env}:manual-${requestId}`
      const parentKey =
        typeof body.parentKey === 'string' ? body.parentKey : undefined
      const accepted = enqueue({
        key,
        kind,
        env,
        days,
        trigger: 'manual',
        finding: finding ?? undefined,
        parentKey,
      })
      return send(res, 202, { key, accepted, queuedAhead: queued.size - 1 })
    }
    return send(res, 404, { error: 'not found' })
  })().catch((error: unknown) => send(res, 500, { error: String(error) }))
}).listen(HTTP_PORT, () =>
  log('listening', {
    port: HTTP_PORT,
    sha: process.env.GIT_SHA,
    model: AGENT_MODEL,
  }),
)

async function shutdown(signal: string): Promise<void> {
  log('shutting down; in-flight runs resume on next start', { signal })
  await harness.close(ctx)
  process.exit(0)
}
process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
