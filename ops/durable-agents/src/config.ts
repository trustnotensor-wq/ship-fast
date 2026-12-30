// Every behaviour knob of the agent fleet lives here as a plain constant.
// Flip a value and redeploy (merge to main; CI deploys via Dokploy). Environment
// variables carry only secrets and the paths the container mounts.

export type LogRocketEnv = 'staging' | 'prod'

/** The report-only project commands in `.claude/commands/`. */
export type ReportKind = 'debugall' | 'visual' | 'stats'

/**
 * Every run kind the fleet executes. Only the report kinds are scheduled. The
 * pipeline kinds are started by the daemon, per finding of a delivered
 * `debugall`/`visual` report (see FIX and PIPELINE), or by hand through
 * `POST /runs`:
 *   verify (Kimi-K3)  -> independent, adversarial re-check of ONE finding
 *   fix    (Qwen)     -> `logrocket-fix` for a confirmed finding, or a repair
 *                        of an open fix PR after failed CI / requested changes
 *   review (Kimi-K3)  -> reviews the fix PR diff once CI passed
 */
export type JobKind = ReportKind | 'fix' | 'verify' | 'review'

export type Cadence =
  | { every: 'day'; atUtcHour: number }
  | { every: 'week'; weekday: number; atUtcHour: number } // 0 = Sunday

export type ScheduledJob = {
  kind: ReportKind
  env: LogRocketEnv
  /** Day window passed as `$2` to the command. */
  days: number
  cadence: Cadence
}

/**
 * The periodic runs. Times are UTC, staggered so that only one agent works
 * at a time (the scheduler also serialises runs, so an overlap only queues).
 * Any kind can also be started by hand with `POST /runs`.
 */
export const SCHEDULE: readonly ScheduledJob[] = [
  {
    kind: 'debugall',
    env: 'prod',
    days: 1,
    cadence: { every: 'day', atUtcHour: 5 },
  },
  {
    kind: 'visual',
    env: 'prod',
    days: 1,
    cadence: { every: 'day', atUtcHour: 6 },
  },
  {
    kind: 'debugall',
    env: 'staging',
    days: 1,
    cadence: { every: 'day', atUtcHour: 7 },
  },
  {
    kind: 'visual',
    env: 'staging',
    days: 1,
    cadence: { every: 'day', atUtcHour: 9 },
  },
  {
    kind: 'stats',
    env: 'prod',
    days: 7,
    cadence: { every: 'week', weekday: 1, atUtcHour: 8 },
  },
]

/**
 * The fix agent. It edits a private copy of the repository snapshot; the
 * daemon (never the model) turns the edit into a `fix/agent-*` branch and a
 * PR against develop through the Ship Fast GitHub App. A fix only starts for
 * a finding the verifier confirmed; the PR then has to pass CI and a Kimi-K3
 * review before the daemon squash-merges it into develop (see PIPELINE and
 * AUTO_MERGE). Promotion from develop to main stays human.
 */
export const FIX = {
  /** Findings of these reports are verified, and fixed when confirmed. */
  fromReports: ['debugall', 'visual'] as readonly ReportKind[],
  severities: ['critical', 'high', 'medium', 'low'] as readonly string[],
  /** At most this many fix runs start per UTC day, across all reports (repairs not counted). */
  maxPerDay: 12,
  /** A fix touching more files than this is refused (one bug per PR). */
  maxFiles: 8,
  /**
   * Paths a fix may never change, whatever the model writes. CI workflows,
   * the agents themselves, their skill/commands, dependencies and the
   * product contract stay human-only.
   */
  forbiddenPaths: [
    /^\.github\//,
    /^ops\//,
    /^\.claude\//,
    /^\.agents\//,
    /^\.opencode\//,
    /^specs\/PRODUCT-SPEC\.md$/,
    /(^|\/)package\.json$/,
    /(^|\/)(bun\.lock|package-lock\.json)$/,
    /(^|\/)\.env/,
    /^\.infisical\.json$/,
    /(^|\/)Dockerfile/,
  ] as readonly RegExp[],
  repo: { owner: 'ShipFastAI', name: 'ship-fast' },
  baseBranch: 'develop',
  branchPrefix: 'fix/agent-',
} as const

/**
 * What happens to a fix PR after it opens. All of it is daemon code (no
 * model): it reads check runs + commit statuses of the PR head through the
 * GitHub App, starts the review run, merges, and starts repairs.
 */
export const PIPELINE = {
  /** At most this many verify runs start per UTC day (Kimi-K3 is ~7x Qwen's price). */
  maxVerifiesPerDay: 24,
  /** A confirmed verdict older than this no longer starts a fix (the snapshot has moved on). */
  verdictMaxAgeMs: 48 * 60 * 60_000,
  /** Each open PR is polled on GitHub at most this often (the scheduler ticks every 60 s). */
  pollEveryMs: 2 * 60_000,
  /** CI that has not finished this long after the head commit was pushed -> `blocked`. */
  ciTimeoutMs: 120 * 60_000,
  /** An approved PR GitHub has not marked mergeable this long after approval -> `blocked`. */
  mergeableTimeoutMs: 30 * 60_000,
  /** Repair runs per PR after failed CI or requested changes; then `needs-human`. */
  maxRepairs: 2,
  /** The PR diff handed to the reviewer and to a repair run is cut at this size. */
  diffMaxBytes: 60_000,
  /** Failing check output (summary + text) handed to a repair run, per check. */
  checkOutputMaxChars: 3_000,
} as const

/**
 * When true, the daemon squash-merges a fix PR into develop once CI passed,
 * the Kimi-K3 review approved it, GitHub reports it mergeable and its head is
 * the reviewed commit. Set to false to stop at "approved" and let a human
 * merge; flip it here and redeploy. It never merges into main.
 */
export const AUTO_MERGE = true

type WaferModel = {
  provider: 'wafer'
  id: string
  baseUrl: string
  contextWindow: number
  maxTokens: number
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number }
}

/** Qwen3.8-27B served by Wafer (pricing: `convex/model_pricing.ts`). Vision-capable. Reports and fixes. */
export const MODEL = {
  provider: 'wafer',
  id: 'Qwen3.8-27B',
  baseUrl: 'https://pass.wafer.ai/v1',
  contextWindow: 262_144,
  maxTokens: 16_384,
  cost: { input: 0.42, output: 2.55, cacheRead: 0.09, cacheWrite: 0 },
} as const satisfies WaferModel

/**
 * Kimi-K3 on the same Wafer endpoint and key (pricing: `convex/model_pricing.ts`,
 * row `Kimi-K3`). Image input verified with WAFER_API_KEY. Verifies findings
 * and reviews fix PRs: a stronger, independent model checks the smaller one.
 */
export const JUDGE_MODEL = {
  provider: 'wafer',
  id: 'Kimi-K3',
  baseUrl: 'https://pass.wafer.ai/v1',
  contextWindow: 1_000_000,
  maxTokens: 32_768,
  cost: { input: 3.0, output: 15.0, cacheRead: 0.3, cacheWrite: 0 },
} as const satisfies WaferModel

/** Which model runs each kind. */
export const MODEL_FOR: Record<JobKind, WaferModel> = {
  debugall: MODEL,
  visual: MODEL,
  stats: MODEL,
  fix: MODEL,
  verify: JUDGE_MODEL,
  review: JUDGE_MODEL,
}

/**
 * Where reports go. Bug reports are developer traffic, so both environments
 * post to the dev and GitHub feed; the `[STAGING]` prefix (added by the
 * shared Slack template) tells them apart. Fix results thread under the
 * report they came from.
 */
export const SLACK_CHANNEL: Record<LogRocketEnv, string> = {
  staging: 'C0B8F69RQCB',
  prod: 'C0B8F69RQCB',
}

/** A run that has not settled after this long is aborted and reported. */
export const RUN_DEADLINE_MS = 90 * 60_000

/** Frames are downscaled before the model sees them (and before they are stored in the transcript). */
export const FRAME_MAX_WIDTH = 1280
export const FRAMES_PER_VIEW = 4

/**
 * The model's shell runs as this unprivileged user (via setpriv, see the
 * Dockerfile's `agent-shell`), while the daemon holding the secrets runs as
 * root. A different uid cannot read the daemon's environment or its SQLite.
 */
export const AGENT_SHELL = '/usr/local/bin/agent-shell'

/** Container paths. The repository snapshot is baked into the image, root-owned, read-only to the model. */
export const REPO_DIR = process.env.REPO_DIR ?? '/repo'
export const DATA_DIR = process.env.DATA_DIR ?? '/data'
/**
 * Private copies of the snapshot, one per fix run, on the persistent volume
 * so a restart mid-fix keeps the agent's edits; removed when the run settles.
 */
export const FIX_WORK_ROOT = `${DATA_DIR}/fix`
export const HTTP_PORT = 4790
