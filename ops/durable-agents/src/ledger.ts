import { defineDoc } from '@earendil-works/pi-durable'
import type { SharedNotificationEvent } from '../../../convex/lib/slack_notifications_shared.ts'
import type { JobKind, LogRocketEnv } from './config.ts'

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export type Finding = {
  severity: Severity
  title: string
  layer: string
  whatUserSaw: string
  evidence: string
  replayUrl: string
  code: string
  suggestedFix: string
}

export type Report = {
  headline: string
  findings: Finding[]
  notABug: string[]
  unproven: string[]
  dataQuality: string
}

/** What the fix agent hands back through `submit_fix`. */
export type FixOutcome = {
  decision: 'fixed' | 'not-fixed'
  prTitle: string
  summary: string
  mechanism: string
  evidence: string
  verification: string
  notChanged: string
}

/** What the verifier (Kimi-K3) hands back through `submit_verdict`. */
export type Verdict = {
  decision: 'confirmed' | 'rejected' | 'inconclusive'
  reason: string
  /** Frame files (and replay URLs) the verifier itself opened. */
  framesSeen: string[]
  /** Exact `path:line` of the responsible code, or "not found". */
  codeLocation: string
  /** Whether the observed behaviour contradicts specs/PRODUCT-SPEC.md, with the line cited, or "none". */
  specConflict: string
}

/** What the reviewer (Kimi-K3) hands back through `submit_review`. */
export type ReviewOutcome = {
  decision: 'approve' | 'request-changes'
  /** Why, point by point; for request-changes this is what a repair run must address. */
  reasons: string[]
  summary: string
}

/**
 * Where a fix PR is in the daemon's pipeline (daemon code, no model):
 *   ci-pending  -> waiting for every check of `headSha`
 *   ci-passed   -> CI green; the review run `reviewKey` is (being) run
 *   approved    -> review approved `reviewSha`; merge on the next tick
 *   repairing   -> repair run `repairKey` will commit on top of the branch
 *   merged      -> squash-merged into develop (terminal)
 *   blocked     -> CI or mergeability timed out (terminal, human)
 *   needs-human -> repairs exhausted, a conflict, or the AI did not finish (terminal, human)
 *   closed      -> closed or merged by a human outside the pipeline (terminal)
 * `ci-failed` and `changes-requested` are transient: the same transition
 * moves on to `repairing` or `needs-human`, and they are kept as `lastFailure`.
 */
export type PullRequestPhase =
  | 'ci-pending'
  | 'ci-passed'
  | 'approved'
  | 'repairing'
  | 'merged'
  | 'blocked'
  | 'needs-human'
  | 'closed'

export type CheckResult = {
  name: string
  /** success, neutral, skipped, failure, pending, ... (check-run conclusion or commit-status state). */
  outcome: string
  url: string
  /** Truncated `output.summary` + `output.text` (check runs) or description (statuses). */
  output: string
}

export type PullRequestState = {
  number: number
  url: string
  branch: string
  /** The commit the pipeline is gating on; a push by anyone else resets CI and review. */
  headSha: string
  phase: PullRequestPhase
  /** Repair runs started so far (max PIPELINE.maxRepairs). */
  attempts: number
  openedAt: number
  phaseChangedAt: number
  /** When `headSha` was pushed (the CI timeout counts from here). */
  headSince: number
  lastPolledAt: number
  /** Last CI read: every check of `headSha`. */
  checks: CheckResult[]
  reviewKey: string | null
  /** The head SHA the review saw; a merge requires the head to still be exactly this. */
  reviewSha: string | null
  repairKey: string | null
  /** What the next repair must address: failing checks or the reviewer's reasons. */
  lastFailure: string | null
  mergedAt: number | null
  mergeSha: string | null
  /** Human-readable reason for the current phase (blocked / needs-human). */
  note: string | null
}

export type RunStatus = 'running' | 'reported' | 'failed'

export type RunRecord = {
  key: string
  kind: JobKind
  env: LogRocketEnv
  days: number
  trigger: 'schedule' | 'manual' | 'finding'
  conversationId: number
  startedAt: number
  settledAt: number | null
  status: RunStatus
  report: Report | null
  /** Final assistant text, used when the agent never called `submit_report`/`submit_fix`. */
  finalText: string | null
  error: string | null
  /** Slack `ts` of the posted summary; set once, so a restart never posts twice. */
  slackTs: string | null
  /** The exact submitted task, so a resume resubmits an identical request under the same requestId. */
  task: string
  // ─── pipeline runs only (null on reports) ───
  /** The finding being verified / fixed / reviewed, and the report run it came from (whose Slack thread it replies in). */
  finding: Finding | null
  parentKey: string | null
  /** verify runs: the verifier's verdict. Fix runs: the key of the verify run that confirmed the finding. */
  verdict: Verdict | null
  verifyKey: string | null
  /** Repair fix runs and review runs: the fix run that owns the PR (and its `pr` state). */
  prOwnerKey: string | null
  /** review runs: the reviewer's outcome. */
  review: ReviewOutcome | null
  /** Private copy of the repository the fix agent edits. */
  workspace: string | null
  /** Repository-relative paths the guarded write/edit tools changed. */
  changedFiles: string[]
  fix: FixOutcome | null
  pullRequestUrl: string | null
  /** The fix run that opened a PR keeps its pipeline state here. */
  pr: PullRequestState | null
}

/** A daemon-side pipeline transition waiting to be posted in a report's Slack thread. */
export type SlackNotice = {
  id: string
  env: LogRocketEnv
  /** The report run whose thread this replies in. */
  parentKey: string | null
  event: SharedNotificationEvent
  /** Also show the reply in the channel (merges and anything that needs a human). */
  broadcast: boolean
  createdAt: number
}

/**
 * The single source of truth for every run, committed in the same atomic
 * checkpoints as the transcripts. `runs` is keyed by the run's `requestId`;
 * `verifies` / `fixes` map a finding's identity to the verify / fix run that
 * took it, so the same bug reported again tomorrow is never verified twice and
 * never gets a second PR. `outbox` holds pipeline transitions not yet posted
 * to Slack (committed with the transition, removed once posted).
 */
export const Ledger = defineDoc<{
  runs: Record<string, RunRecord>
  fixes: Record<string, string>
  verifies: Record<string, string>
  outbox: SlackNotice[]
}>({
  kind: 'ship-fast.agent-runs',
  version: 1,
  scope: 'session',
  initial: () => ({ runs: {}, fixes: {}, verifies: {}, outbox: [] }),
})

/** Identity of a finding across runs: the file it points at plus its normalised title. */
export function findingIdentity(finding: Finding): string {
  const file =
    finding.code.match(/[\w./-]+\.(?:tsx?|jsx?|css|mjs|html)/)?.[0] ?? 'unknown'
  const title = finding.title
    .toLowerCase()
    .replace(/^still present:\s*/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 8)
    .join(' ')
  return `${file}|${title}`
}
