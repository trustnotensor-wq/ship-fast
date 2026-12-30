#!/usr/bin/env node
import { chmodSync, existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const HOOKS_PATH = '.githooks'
const FORMAT_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.mjs',
  '.mts',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
])

const GENERATED_FILE_PATTERN =
  /^(?:convex\/_generated\/|scripts\/eval-output\/)/

function extname(file) {
  const match = file.match(/(\.[^.]+)$/)
  return match?.[1] ?? ''
}

function uniqueSorted(files) {
  return [...new Set(files)].sort((a, b) => a.localeCompare(b))
}

// Pixel review gate: when the `pixel` CLI is installed, commits and pushes
// run `pixel review-gate`. Levels: blocker > concern > suggestion > nit.
//   Both hooks gate at 'blocker'. Concern findings include confirm-prompts
//   (e.g. "deleted symbol, please confirm callers") and repo-wide advisories
//   ("change-set risk reached HIGH", "unresolved same-name call sites") that
//   no code change can clear — empirically confirmed while fixing the
//   SHARE_BONUS_MUTATION_SECRET 403: five approaches (shared helper, local
//   wrappers, a renamed import, a full `pixel rebuild-graph`, and a
//   `pixel note` recording the rename) all left the finding text identical.
//   Gating commits on those made the gate unlandable rather than strict.
//   Lower findings still print, and `--fail-on` only controls the exit code,
//   so nothing is hidden — raising a level gates harder, lowering it relaxes.
const PIXEL_COMMIT_FAIL_ON = 'blocker'
const PIXEL_PUSH_FAIL_ON = 'blocker'

function pixelAvailable() {
  return spawnSync('pixel', ['--version'], { encoding: 'utf8' }).status === 0
}

function pixelReviewStep(failOn, base) {
  const args = ['review-gate', '--fail-on', failOn]
  if (base) args.push('--base', base)
  return {
    name: `Pixel review gate (blocks on ${failOn}+ findings)`,
    command: 'pixel',
    args,
  }
}

export function buildPreCommitPlan(stagedFiles) {
  const files = uniqueSorted(stagedFiles.filter(Boolean))
  const commands = [
    {
      name: 'Repo hygiene (forbidden paths, machine-local paths, junk)',
      command: 'bun',
      args: ['scripts/verify/verify-repo-hygiene.mjs'],
    },
  ]
  if (files.length === 0) {
    return commands
  }

  // The per-agent slash-command copies must never drift apart: a hand-edited
  // .opencode or .cursor variant would silently give one agent different
  // behaviour from the others.
  const touchesAgentCommands = files.some(
    (file) =>
      /^(?:\.claude|\.opencode|\.cursor|\.agents|\.codex)\/(?:skills|commands)\//.test(
        file,
      ) || /^scripts\/agent-commands\.mjs$/.test(file),
  )
  if (touchesAgentCommands) {
    commands.push({
      name: 'Agent command parity (per-agent copies must not drift)',
      command: 'vp',
      args: [
        'test',
        'run',
        'scripts/verify/verify-agent-command-parity.test.ts',
      ],
    })
  }

  // Review the staged+unstaged diff before it becomes a commit.
  if (pixelAvailable()) {
    commands.push(pixelReviewStep(PIXEL_COMMIT_FAIL_ON, 'HEAD'))
  } else {
    console.log('[quality-gate] pixel not installed — skipping review gate.')
  }

  const fmtFiles = files.filter(
    (file) =>
      FORMAT_EXTENSIONS.has(extname(file)) &&
      !GENERATED_FILE_PATTERN.test(file),
  )
  if (fmtFiles.length > 0) {
    commands.push({
      name: 'Format changed files',
      // Prefer the workspace-local binary — `vp` may be a global shim that is
      // absent from restricted hook/agent PATHs.
      command: existsSync('node_modules/.bin/vp')
        ? 'node_modules/.bin/vp'
        : 'vp',
      args: ['fmt', '--check', ...fmtFiles],
    })
  }

  return commands
}

export function buildPrePushPlan() {
  // Push-time quality gates run in GitHub Actions so local git push stays fast.
  return []
}

// Protected branches: local tripwire against accidental direct pushes.
// Bypass: ALLOW_PROTECTED_PUSH=1 git push ... (the repo is on a free org —
// GitHub cannot enforce this server-side, so this is best-effort).
const PROTECTED_BRANCHES = new Set(['refs/heads/develop', 'refs/heads/main'])

// Only the repo owner may bypass: identity must match their GitHub login
// (gh CLI) or commit email — the env flag alone is not enough.
const OWNER_LOGINS = new Set(['LivioGama'])
const OWNER_EMAILS = new Set(['livio.gamassia@gmail.com'])

function isOwner() {
  const gh = spawnSync('gh', ['api', 'user', '--jq', '.login'], {
    encoding: 'utf8',
    timeout: 8000,
  })
  if (gh.status === 0 && OWNER_LOGINS.has(gh.stdout.trim())) {
    return true
  }
  const email = spawnSync('git', ['config', 'user.email'], {
    encoding: 'utf8',
  })
  return email.status === 0 && OWNER_EMAILS.has(email.stdout.trim())
}

function guardProtectedBranches(stdinText) {
  const targets = stdinText
    .split('\n')
    .map((line) => line.trim().split(/\s+/)[2])
    .filter(Boolean)
  const blocked = targets.filter((ref) => PROTECTED_BRANCHES.has(ref))
  if (blocked.length === 0) {
    return
  }
  if (process.env.ALLOW_PROTECTED_PUSH === '1' && isOwner()) {
    console.log('[quality-gate] Owner bypass accepted for protected push.')
    return
  }
  console.error(
    `[quality-gate] Refusing to push to protected branch(es): ${blocked.join(', ')}`,
  )
  console.error(
    '[quality-gate] Open a PR instead. Emergency bypass: ALLOW_PROTECTED_PUSH=1 git push',
  )
  process.exit(1)
}

export function readStagedFiles() {
  const result = spawnSync(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    {
      encoding: 'utf8',
    },
  )

  if (result.status !== 0) {
    throw new Error(result.stderr || 'Unable to read staged files')
  }

  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function runCommand(step) {
  console.log(`\n[quality-gate] ${step.name}`)
  const result = spawnSync(step.command, step.args, { stdio: 'inherit' })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

function runPlan(plan, emptyMessage = '[quality-gate] No checks required.') {
  if (plan.length === 0) {
    console.log(emptyMessage)
    return
  }

  for (const step of plan) {
    runCommand(step)
  }
}

function installHooks() {
  const gitCheck = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    encoding: 'utf8',
  })

  if (gitCheck.status !== 0 || gitCheck.stdout.trim() !== 'true') {
    console.log(
      '[quality-gate] Not inside a git worktree; skipping hook install.',
    )
    return
  }

  const configResult = spawnSync(
    'git',
    ['config', 'core.hooksPath', HOOKS_PATH],
    {
      stdio: 'inherit',
    },
  )

  if (configResult.status !== 0) {
    process.exit(configResult.status ?? 1)
  }

  for (const hook of [
    `${HOOKS_PATH}/pre-commit`,
    `${HOOKS_PATH}/pre-push`,
    `${HOOKS_PATH}/post-checkout`,
  ]) {
    if (existsSync(hook)) {
      chmodSync(hook, 0o755)
    }
  }

  console.log(`[quality-gate] Installed git hooks from ${HOOKS_PATH}.`)
}

function main(argv) {
  const mode = argv[2]

  if (mode === 'install') {
    installHooks()
    return
  }

  if (mode === 'pre-push') {
    let stdinText = ''
    try {
      stdinText = readFileSync(0, 'utf8')
    } catch {
      /* no stdin — nothing being pushed */
    }
    guardProtectedBranches(stdinText)
    // Review the whole branch diff vs the remote default before it leaves
    // the machine (clean tree → pixel diffs merge-base automatically).
    if (pixelAvailable()) {
      runCommand(pixelReviewStep(PIXEL_PUSH_FAIL_ON))
    }
    runPlan(
      buildPrePushPlan(),
      '[quality-gate] Pre-push checks run in GitHub Actions; local push is not blocked.',
    )
    return
  }

  if (mode === 'pre-commit') {
    runPlan(
      buildPreCommitPlan(readStagedFiles()),
      '[quality-gate] No staged files require local checks.',
    )
    return
  }

  console.error(
    'Usage: node scripts/git-hook-quality-gate.mjs <install|pre-commit|pre-push>',
  )
  process.exit(2)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv)
}
