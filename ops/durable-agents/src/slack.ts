import {
  SLACK_COLORS,
  sendSharedNotification,
  type NotificationEnv,
  type SharedNotificationEvent,
} from '../../../convex/lib/slack_notifications_shared.ts'
import { MODEL_FOR, SLACK_CHANNEL, type LogRocketEnv } from './config.ts'
import type {
  CheckResult,
  Finding,
  PullRequestState,
  RunRecord,
  Severity,
  SlackNotice,
} from './ledger.ts'

// Delivery reuses the app's shared Slack template (`sendSharedNotification`):
// same emoji/title/colour/fields attachment as every other Ship Fast event.

const FIELD_LIMIT = 1900
const clip = (value: string) =>
  (value.length > FIELD_LIMIT ? `${value.slice(0, FIELD_LIMIT)}…` : value) ||
  '—'

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low']
const SEVERITY_COLOR: Record<Severity, string> = {
  critical: SLACK_COLORS.BLOCKER_RED,
  high: SLACK_COLORS.EXECUTION_ORANGE,
  medium: SLACK_COLORS.CONFIG_AMBER,
  low: SLACK_COLORS.SHIP_BLUE,
}
const JOB_TITLE = {
  debugall: 'LogRocket triage',
  visual: 'LogRocket visual bug hunt',
  stats: 'LogRocket behaviour stats',
  fix: 'LogRocket fix',
  verify: 'LogRocket finding verification',
  review: 'LogRocket fix review',
}

function slackEnv(env: LogRocketEnv): NotificationEnv {
  return {
    SLACK_BOT_TOKEN: process.env.SLACK_BOT_TOKEN,
    SLACK_CHANNEL: SLACK_CHANNEL[env],
    // Picks the shared template's title prefix: `[STAGING]` for staging, none for prod.
    NODE_ENV: 'production',
    STAGING: env === 'staging' ? 'true' : 'false',
  }
}

const footer = (run: RunRecord, costUsd: number) =>
  `durable agent on exodus · ${run.key} · ${MODEL_FOR[run.kind].id} · $${costUsd.toFixed(4)}`

function findingEvent(f: Finding): SharedNotificationEvent {
  return {
    emoji: '🐛',
    title: `[${f.severity}] ${f.title}`,
    color: SEVERITY_COLOR[f.severity],
    fields: [
      {
        label: 'What the user saw',
        value: clip(`${f.whatUserSaw} _(layer: ${f.layer})_`),
      },
      { label: 'Evidence', value: clip(f.evidence) },
      { label: 'Replay', value: clip(f.replayUrl) },
      { label: 'Code', value: clip(f.code) },
      { label: 'Suggested fix', value: clip(f.suggestedFix) },
    ],
  }
}

function failureEvent(
  run: RunRecord,
  costUsd: number,
): SharedNotificationEvent {
  return {
    footer: footer(run, costUsd),
    emoji: '⚠️',
    title: `${JOB_TITLE[run.kind]} (${run.env}) did not finish`,
    color: SLACK_COLORS.CONFIG_AMBER,
    fields: [
      {
        label: 'Reason',
        value: clip(run.error ?? 'The agent ended without a result.'),
      },
    ],
  }
}

function summaryEvent(
  run: RunRecord,
  costUsd: number,
): SharedNotificationEvent {
  if (run.status === 'failed' || (!run.report && !run.finalText))
    return failureEvent(run, costUsd)
  if (!run.report) {
    return {
      footer: footer(run, costUsd),
      emoji: '🔍',
      title: `${JOB_TITLE[run.kind]} (${run.env}): unstructured report`,
      color: SLACK_COLORS.COMPLETE_SLATE,
      fields: [{ label: 'Agent output', value: clip(run.finalText ?? '') }],
    }
  }
  const { findings } = run.report
  const worst = SEVERITY_ORDER.find((s) =>
    findings.some((f) => f.severity === s),
  )
  const counts = SEVERITY_ORDER.map(
    (s) => `${s}: ${findings.filter((f) => f.severity === s).length}`,
  ).join(' · ')
  return {
    footer: footer(run, costUsd),
    emoji: findings.length ? '🐛' : '🔍',
    title: `${JOB_TITLE[run.kind]} (${run.env}, last ${run.days}d): ${run.report.headline}`,
    color: worst ? SEVERITY_COLOR[worst] : SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      {
        label: 'Findings',
        value: findings.length ? counts : 'none confirmed in a frame',
      },
      { label: 'Data quality', value: clip(run.report.dataQuality) },
    ],
  }
}

function fixEvent(run: RunRecord, costUsd: number): SharedNotificationEvent {
  const fix = run.fix
  if (run.status === 'failed' || !fix) return failureEvent(run, costUsd)
  const target = run.finding?.title ?? 'finding'
  if (run.prOwnerKey) {
    const pushed = Boolean(run.pullRequestUrl)
    return {
      footer: footer(run, costUsd),
      emoji: pushed ? '🔄' : '🚧',
      title: pushed
        ? `Repair pushed to the fix PR: ${fix.prTitle}`
        : `Repair failed for: ${target}`,
      color: pushed ? SLACK_COLORS.SHIP_BLUE : SLACK_COLORS.CONFIG_AMBER,
      fields: [
        { label: 'Pull request', value: clip(run.pullRequestUrl ?? '') },
        { label: 'What changed', value: clip(fix.summary) },
        { label: 'Files', value: clip(run.changedFiles.join('\n')) },
        {
          label: pushed ? 'Next' : 'Why',
          value: clip(
            pushed
              ? 'CI runs again on the new head; then the Kimi-K3 review.'
              : (run.error ?? fix.notChanged),
          ),
        },
      ],
    }
  }
  if (run.pullRequestUrl) {
    return {
      footer: footer(run, costUsd),
      emoji: '📦',
      title: `Fix PR opened: ${fix.prTitle}`,
      color: SLACK_COLORS.SUCCESS_GREEN,
      fields: [
        { label: 'Pull request', value: run.pullRequestUrl },
        { label: 'Finding', value: clip(target) },
        { label: 'What changed', value: clip(fix.summary) },
        { label: 'Mechanism', value: clip(fix.mechanism) },
        { label: 'Files', value: clip(run.changedFiles.join('\n')) },
        {
          label: 'Verification',
          value: clip(
            `${fix.verification}\nCI runs typecheck and tests on the PR; once green, Kimi-K3 reviews the diff and an approved PR is auto-merged into develop.`,
          ),
        },
      ],
    }
  }
  return {
    footer: footer(run, costUsd),
    emoji: '🔍',
    title: `No fix PR for: ${target}`,
    color: SLACK_COLORS.COMPLETE_SLATE,
    fields: [
      { label: 'Why', value: clip(run.error ?? fix.notChanged) },
      { label: 'Agent summary', value: clip(fix.summary) },
      { label: 'Mechanism', value: clip(fix.mechanism) },
    ],
  }
}

function verdictEvent(
  run: RunRecord,
  costUsd: number,
): SharedNotificationEvent {
  const verdict = run.verdict
  if (run.status === 'failed' || !verdict) return failureEvent(run, costUsd)
  const target = run.finding?.title ?? 'finding'
  const look = {
    confirmed: {
      emoji: '🐛',
      word: 'Confirmed',
      color: SLACK_COLORS.EXECUTION_ORANGE,
      next: 'A fix run starts (Qwen3.8-27B) and opens a PR against develop.',
    },
    rejected: {
      emoji: '❌',
      word: 'Rejected',
      color: SLACK_COLORS.COMPLETE_SLATE,
      next: 'No fix. Re-run by hand (`POST /runs {kind:"fix"}`) if you disagree.',
    },
    inconclusive: {
      emoji: '🔍',
      word: 'Inconclusive',
      color: SLACK_COLORS.CONFIG_AMBER,
      next: 'No fix: not enough evidence. A human can look at the replay.',
    },
  }[verdict.decision]
  return {
    footer: footer(run, costUsd),
    emoji: look.emoji,
    title: `${look.word} by the verifier: ${target}`,
    color: look.color,
    fields: [
      { label: 'Why', value: clip(verdict.reason) },
      { label: 'Frames seen', value: clip(verdict.framesSeen.join('\n')) },
      { label: 'Code', value: clip(verdict.codeLocation) },
      { label: 'Product spec', value: clip(verdict.specConflict) },
      { label: 'Next', value: look.next },
    ],
  }
}

function reviewEvent(run: RunRecord, costUsd: number): SharedNotificationEvent {
  const review = run.review
  if (run.status === 'failed' || !review) return failureEvent(run, costUsd)
  const approved = review.decision === 'approve'
  return {
    footer: footer(run, costUsd),
    emoji: approved ? '🤝' : '🔄',
    title: approved
      ? `Review approved: ${run.finding?.title ?? 'fix PR'}`
      : `Review requested changes: ${run.finding?.title ?? 'fix PR'}`,
    color: approved ? SLACK_COLORS.SUCCESS_GREEN : SLACK_COLORS.CONFIG_AMBER,
    fields: [
      { label: 'Summary', value: clip(review.summary) },
      {
        label: approved ? 'Checked' : 'Changes requested',
        value: clip(review.reasons.map((r) => `• ${r}`).join('\n')),
      },
    ],
  }
}

const checkList = (checks: readonly CheckResult[]) =>
  clip(checks.map((c) => `• ${c.name}: ${c.outcome}`).join('\n'))

/**
 * Daemon-side pipeline transitions (no model, no cost), in the same template.
 * Built when the transition is committed and stored in the ledger outbox.
 */
export function pipelineEvent(
  step:
    | 'ci-passed'
    | 'ci-failed'
    | 'changes-requested'
    | 'repairing'
    | 'merged'
    | 'awaiting-merge'
    | 'blocked'
    | 'needs-human'
    | 'closed',
  owner: RunRecord,
  pr: PullRequestState,
): SharedNotificationEvent {
  const target = owner.finding?.title ?? 'fix PR'
  const base = {
    footer: `durable agent on exodus · ${owner.key} · pipeline (daemon)`,
  }
  const link = { label: 'Pull request', value: pr.url }
  const commit = { label: 'Head', value: pr.headSha.slice(0, 12) }
  switch (step) {
    case 'ci-passed':
      return {
        ...base,
        emoji: '⚡',
        title: `CI passed: ${target}`,
        color: SLACK_COLORS.SUCCESS_GREEN,
        fields: [
          link,
          commit,
          { label: 'Checks', value: checkList(pr.checks) },
          { label: 'Next', value: 'Kimi-K3 reviews the diff.' },
        ],
      }
    case 'ci-failed':
      return {
        ...base,
        emoji: '❌',
        title: `CI failed: ${target}`,
        color: SLACK_COLORS.BLOCKER_RED,
        fields: [
          link,
          commit,
          {
            label: 'Failing checks',
            value: checkList(
              pr.checks.filter(
                (c) => !['success', 'neutral', 'skipped'].includes(c.outcome),
              ),
            ),
          },
        ],
      }
    case 'changes-requested':
      return {
        ...base,
        emoji: '🔄',
        title: `Changes requested on: ${target}`,
        color: SLACK_COLORS.CONFIG_AMBER,
        fields: [
          link,
          commit,
          { label: 'Reviewer', value: clip(pr.lastFailure ?? '') },
        ],
      }
    case 'repairing':
      return {
        ...base,
        emoji: '🔄',
        title: `Repair ${pr.attempts} of the fix PR started: ${target}`,
        color: SLACK_COLORS.SHIP_BLUE,
        fields: [link, { label: 'Repair run', value: pr.repairKey ?? '' }],
      }
    case 'merged':
      return {
        ...base,
        emoji: '🎉',
        title: `Merged into develop: ${target}`,
        color: SLACK_COLORS.SUCCESS_GREEN,
        fields: [
          link,
          { label: 'Merge commit', value: pr.mergeSha ?? '' },
          { label: 'Reviewed head', value: (pr.reviewSha ?? '').slice(0, 12) },
          {
            label: 'Next',
            value: 'Ships with the next develop → main promotion (human).',
          },
        ],
      }
    case 'awaiting-merge':
      return {
        ...base,
        emoji: '🤝',
        title: `Approved, waiting for a human merge: ${target}`,
        color: SLACK_COLORS.SHIP_BLUE,
        fields: [
          link,
          {
            label: 'Why',
            value: 'AUTO_MERGE is false in ops/durable-agents/src/config.ts.',
          },
        ],
      }
    case 'blocked':
    case 'needs-human':
      return {
        ...base,
        emoji: '🚧',
        title: `${step === 'blocked' ? 'Blocked' : 'Needs a human'}: ${target}`,
        color: SLACK_COLORS.BLOCKER_RED,
        fields: [
          link,
          { label: 'Why', value: clip(pr.note ?? '') },
          { label: 'Last failure', value: clip(pr.lastFailure ?? '') },
          {
            label: 'Take over',
            value: `Push to \`${pr.branch}\` or close the PR; the pipeline has stopped on it.`,
          },
        ],
      }
    case 'closed':
      return {
        ...base,
        emoji: '🔍',
        title: `Fix PR closed outside the pipeline: ${target}`,
        color: SLACK_COLORS.COMPLETE_SLATE,
        fields: [link, { label: 'Note', value: clip(pr.note ?? '') }],
      }
  }
}

export type PostResult = { ts: string } | { error: string }

/** Report runs: summary in the channel, one threaded reply per finding, then the unproven / not-a-bug notes. */
export async function postRunReport(
  run: RunRecord,
  costUsd: number,
): Promise<PostResult> {
  const env = slackEnv(run.env)
  const head = await sendSharedNotification(summaryEvent(run, costUsd), env)
  if (!head.sent) return { error: head.reason }
  const ts = head.ts ?? ''
  if (!run.report || !ts) return { ts }
  const ordered = [...run.report.findings].sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
  )
  for (const finding of ordered)
    await sendSharedNotification(findingEvent(finding), env, fetch, ts)
  const { unproven, notABug } = run.report
  if (unproven.length || notABug.length) {
    await sendSharedNotification(
      {
        emoji: '🔍',
        title: 'Unproven and cleared',
        color: SLACK_COLORS.COMPLETE_SLATE,
        fields: [
          {
            label: 'Unproven (not seen in a frame)',
            value: clip(unproven.map((u) => `• ${u}`).join('\n')),
          },
          {
            label: 'Not a bug',
            value: clip(notABug.map((n) => `• ${n}`).join('\n')),
          },
        ],
      },
      env,
      fetch,
      ts,
    )
  }
  return { ts }
}

/** Fix runs: one reply in the thread of the report the finding came from (also shown in the channel when a PR opened). */
export async function postFixResult(
  run: RunRecord,
  costUsd: number,
  parentTs: string | null,
): Promise<PostResult> {
  const sent = await sendSharedNotification(
    fixEvent(run, costUsd),
    slackEnv(run.env),
    fetch,
    parentTs ?? undefined,
    Boolean(parentTs && run.pullRequestUrl && !run.prOwnerKey),
  )
  return sent.sent ? { ts: sent.ts ?? parentTs ?? '' } : { error: sent.reason }
}

/** Verify runs: one reply in the report's thread, like a fix result. */
export async function postVerdictResult(
  run: RunRecord,
  costUsd: number,
  parentTs: string | null,
): Promise<PostResult> {
  const sent = await sendSharedNotification(
    verdictEvent(run, costUsd),
    slackEnv(run.env),
    fetch,
    parentTs ?? undefined,
    false,
  )
  return sent.sent ? { ts: sent.ts ?? parentTs ?? '' } : { error: sent.reason }
}

/** Review runs: one reply in the report's thread, like a fix result. */
export async function postReviewResult(
  run: RunRecord,
  costUsd: number,
  parentTs: string | null,
): Promise<PostResult> {
  const sent = await sendSharedNotification(
    reviewEvent(run, costUsd),
    slackEnv(run.env),
    fetch,
    parentTs ?? undefined,
    false,
  )
  return sent.sent ? { ts: sent.ts ?? parentTs ?? '' } : { error: sent.reason }
}

/** A pipeline transition from the outbox: a reply in the report's thread (and the channel when `broadcast`). */
export async function postNotice(
  notice: SlackNotice,
  parentTs: string | null,
): Promise<PostResult> {
  const sent = await sendSharedNotification(
    notice.event,
    slackEnv(notice.env),
    fetch,
    parentTs ?? undefined,
    Boolean(parentTs && notice.broadcast),
  )
  return sent.sent ? { ts: sent.ts ?? parentTs ?? '' } : { error: sent.reason }
}
