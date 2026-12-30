import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import {
  sendSharedNotification,
  SLACK_COLORS,
  type NotificationEnv,
  type FetchLike,
  type NotificationSendResult,
  type SharedNotificationEvent,
} from '../slack_notifications_shared'

export type OperationalNotificationPayload = {
  sessionId: Id<'sessions'>
  eventType: string
  message?: string
  elapsedMs?: number
  cost?: number
  provider?: string
  error?: string
  quotaHit?: boolean
  cacheHit?: boolean
  prompt?: string
  link?: string
  correlationId?: string
  eventId?: string
  attempt?: number
  attemptLimit?: number
  remainingAttempts?: number
  classification?: string
  model?: string
  phase?: string
  subject?: string
  retryDelayMs?: number
  // AI inline edit fields — shown in Slack for audit and review.
  instruction?: string
  beforeImageUrl?: string
  afterImageUrl?: string
}

export type RecordOperationalGenerationEventInput =
  OperationalNotificationPayload & {
    userId?: string
    anonymousClientIdHash?: string
    createdAt?: number
  }

type OperationalNotificationReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]

type OperationalNotificationCtx = Pick<MutationCtx, 'db' | 'scheduler'>

export type { NotificationSendResult }

export type OperationalNotificationSendResult =
  | { sent: false; reason: 'not_alertable' }
  | {
      sent: boolean
      slack: NotificationSendResult
    }

export function shouldNotifyOperationalEvent(
  event: Pick<
    OperationalNotificationPayload,
    'cacheHit' | 'cost' | 'error' | 'eventType' | 'quotaHit'
  >,
): boolean {
  return (
    event.error !== undefined ||
    event.eventType === 'generation_failed' ||
    // A completed generation is an operational fact whether or not we managed to
    // price it. Gating this on cost > 0 meant any run whose usage came back
    // without a cost field produced NO Slack message at all — the failure mode
    // looked identical to "no generation happened".
    event.eventType === 'generation_done' ||
    event.quotaHit === true ||
    event.cacheHit === true ||
    (event.cost ?? 0) > 0
  )
}

/**
 * Plain-text format — kept for backward compatibility and tests.
 * The actual Slack message is built as a rich attachment by
 * `operationalEvent` / `operationalAlertEvent`.
 */
export function formatOperationalNotification(
  event: OperationalNotificationPayload,
): string {
  const details = [
    `event=${event.eventType}`,
    `session=${event.sessionId}`,
    event.provider === undefined ? undefined : `provider=${event.provider}`,
    event.elapsedMs === undefined ? undefined : `elapsedMs=${event.elapsedMs}`,
    event.cost === undefined ? undefined : `cost=${event.cost}`,
    event.quotaHit === true ? 'quotaHit=true' : undefined,
    event.cacheHit === true ? 'cacheHit=true' : undefined,
    event.error === undefined ? undefined : `error=${event.error}`,
  ].filter((item): item is string => item !== undefined)

  return [`Ship Fast operational event`, ...details, event.message]
    .filter(Boolean)
    .join('\n')
}

// ─── Event builders (rich attachments, consistent with shared module) ───────

const OPERATIONAL_EMOJI: Record<string, string> = {
  generation_failed: '⛔',
  generation_done: '🎉',
  quota_hit: '🚧',
  cache_hit: '⚡',
  generation_retrying: '🔄',
}

const OPERATIONAL_COLOR: Record<string, string> = {
  generation_failed: SLACK_COLORS.BLOCKER_RED,
  quota_hit: SLACK_COLORS.CONFIG_AMBER,
  cache_hit: SLACK_COLORS.SHIP_BLUE,
  generation_retrying: SLACK_COLORS.EXECUTION_ORANGE,
}

function operationalColor(eventType: string, hasError: boolean): string {
  if (eventType === 'generation_retrying') {
    return SLACK_COLORS.EXECUTION_ORANGE
  }
  if (hasError) return SLACK_COLORS.BLOCKER_RED
  return OPERATIONAL_COLOR[eventType] ?? SLACK_COLORS.EXECUTION_ORANGE
}

function operationalEmoji(eventType: string, hasError: boolean): string {
  if (eventType === 'generation_retrying') return '🔄'
  if (hasError) return '⛔'
  return OPERATIONAL_EMOJI[eventType] ?? '📡'
}

function operationalTitle(eventType: string): string {
  if (eventType === 'generation_retrying') {
    return 'Generation Attempt Failed — Retrying'
  }
  // Convert snake_case to Title Case
  const words = eventType
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
  return words.join(' ')
}

/**
 * Truncate a prompt for Slack — keep the first 200 chars so the
 * attachment stays readable without losing the gist.
 */
function truncatePrompt(prompt: string): string {
  const trimmed = prompt.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= 200) return trimmed
  return `${trimmed.slice(0, 197)}…`
}

/**
 * Build a clickable dashboard link for a session.
 * Uses APP_BASE_URL env var (defaults to https://ship-fast.ai).
 */
const CREDENTIAL_ASSIGNMENT =
  /\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?)\b\s*=\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi
const CREDENTIAL_QUERY_PARAMETER =
  /[?&](?:api[_-]?key|token|secret|password|credential)=[^&#\s]*/gi
const BEARER_CREDENTIAL = /\bBearer\s+[^\s,;]+/gi
const KNOWN_SECRET_PREFIX =
  /\b(?:sk_(?:live|test)|gh[opsu]_|xox[baprs]-)[A-Za-z0-9_-]+\b/g
const INTERNAL_PATH =
  /\/(?:Users|home|root|private|tmp|var\/folders|opt|srv|Volumes)\/[^\s,;:)]+/g
const MAX_OPERATIONAL_ERROR_LENGTH = 500

export function sanitizeOperationalError(error: string): string {
  return error
    .replace(CREDENTIAL_ASSIGNMENT, '[redacted credential]')
    .replace(CREDENTIAL_QUERY_PARAMETER, '[redacted credential]')
    .replace(BEARER_CREDENTIAL, 'Bearer [redacted]')
    .replace(KNOWN_SECRET_PREFIX, '[redacted credential]')
    .replace(INTERNAL_PATH, '[internal path]')
    .slice(0, MAX_OPERATIONAL_ERROR_LENGTH)
}

function newOperationalCorrelationId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return `ntf_${Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')}`
}

function buildSessionLink(
  sessionId: Id<'sessions'>,
  correlationId?: string,
): string {
  const baseUrl = (process.env.APP_BASE_URL ?? 'https://ship-fast.ai').replace(
    /\/+$/,
    '',
  )
  const url = new URL(`${baseUrl}/generate/${sessionId}/`)
  if (correlationId !== undefined) {
    url.searchParams.set('src', 'slack')
    url.searchParams.set('cid', correlationId)
  }
  return url.toString()
}

/**
 * Build a rich `SharedNotificationEvent` from an operational payload.
 * Produces the same colored-attachment structure as the business
 * notifications in `slack_notifications_shared.ts`.
 */
export function operationalEvent(
  payload: OperationalNotificationPayload,
): SharedNotificationEvent {
  const hasError = payload.error !== undefined
  const elapsedStr =
    payload.elapsedMs !== undefined
      ? `${(payload.elapsedMs / 1000).toFixed(1)}s`
      : undefined
  const attemptStr =
    payload.attempt !== undefined && payload.attemptLimit !== undefined
      ? `\`${payload.attempt}/${payload.attemptLimit}\`${
          payload.remainingAttempts === undefined
            ? ''
            : ` (${payload.remainingAttempts} remaining)`
        }`
      : undefined
  const retryDelayStr =
    payload.retryDelayMs === undefined
      ? undefined
      : payload.retryDelayMs === 0
        ? 'immediate'
        : `${payload.retryDelayMs}ms`
  const linkLabel =
    payload.eventType === 'generation_retrying' ? 'Private Link' : 'Link'

  // AI inline edit events get instruction + before/after image fields
  const isAiEdit = payload.eventType.startsWith('ai_edit_')
  const instructionStr = payload.instruction
    ? payload.instruction.length > 500
      ? `\`${payload.instruction.slice(0, 500)}…\``
      : `\`${payload.instruction}\``
    : undefined

  const beforeImageStr = payload.beforeImageUrl
    ? `<${payload.beforeImageUrl}|Before>`
    : undefined
  const afterImageStr = payload.afterImageUrl
    ? `<${payload.afterImageUrl}|After>`
    : undefined

  return {
    emoji: operationalEmoji(payload.eventType, hasError),
    title: operationalTitle(payload.eventType),
    color: operationalColor(payload.eventType, hasError),
    fields: [
      ...(payload.prompt
        ? [{ label: 'Prompt', value: truncatePrompt(payload.prompt) }]
        : []),
      ...(instructionStr
        ? [{ label: 'Instruction', value: instructionStr }]
        : []),
      ...(payload.link ? [{ label: linkLabel, value: payload.link }] : []),
      { label: 'Session', value: `\`${payload.sessionId}\`` },
      { label: 'Event', value: `\`${payload.eventType}\`` },
      ...(attemptStr ? [{ label: 'Attempt', value: attemptStr }] : []),
      ...(payload.classification
        ? [
            {
              label: 'Classification',
              value: `\`${payload.classification}\``,
            },
          ]
        : []),
      ...(payload.model
        ? [{ label: 'Model', value: `\`${payload.model}\`` }]
        : []),
      ...(payload.phase
        ? [{ label: 'Phase', value: `\`${payload.phase}\`` }]
        : []),
      ...(payload.subject
        ? [{ label: 'Subject', value: `\`${payload.subject}\`` }]
        : []),
      ...(retryDelayStr ? [{ label: 'Next Retry', value: retryDelayStr }] : []),
      ...(elapsedStr ? [{ label: 'Elapsed', value: elapsedStr }] : []),
      ...(payload.provider
        ? [{ label: 'Provider', value: `\`${payload.provider}\`` }]
        : []),
      ...(payload.cost !== undefined
        ? [{ label: 'Cost', value: `$${payload.cost.toFixed(4)}` }]
        : []),
      ...(payload.quotaHit === true
        ? [{ label: 'Quota Hit', value: '✅' }]
        : []),
      ...(payload.cacheHit === true
        ? [{ label: 'Cache Hit', value: '✅' }]
        : []),
      ...(payload.error ? [{ label: 'Error', value: payload.error }] : []),
      ...(payload.correlationId
        ? [
            {
              label: 'Correlation',
              value: `\`${payload.correlationId}\``,
            },
          ]
        : []),
      ...(payload.message
        ? [{ label: 'Message', value: payload.message }]
        : []),
      // Before/After images for AI edits — clickable to view in browser
      ...(beforeImageStr ? [{ label: 'Before', value: beforeImageStr }] : []),
      ...(afterImageStr ? [{ label: 'After', value: afterImageStr }] : []),
    ],
    footer: 'Ship Fast • Operational',
    imageUrl: isAiEdit
      ? (payload.afterImageUrl ?? payload.beforeImageUrl)
      : undefined,
    imageAlt: isAiEdit
      ? `After: ${payload.instruction?.slice(0, 80) ?? payload.instruction}`
      : undefined,
  }
}

/**
 * Wrap a raw message string in a rich attachment — used by callers
 * like `partners_worker.ts` that only have a plain-text message.
 */
export function operationalAlertEvent(
  message: string,
): SharedNotificationEvent {
  return {
    emoji: '🚨',
    title: 'Operational Alert',
    color: SLACK_COLORS.CONFIG_AMBER,
    fields: [{ label: 'Details', value: message }],
    footer: 'Ship Fast • Operational',
  }
}

// ─── Send functions ─────────────────────────────────────────────────────────

export async function sendSlackOperationalMessage(
  args: {
    message: string
    webhookUrl?: string
  },
  env: NotificationEnv = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<NotificationSendResult> {
  // Build a rich attachment from the raw message, consistent with
  // the shared module's SlackWebhookPayload structure.
  const event = operationalAlertEvent(args.message)
  const envWithOverride: NotificationEnv = { ...env }
  if (args.webhookUrl) {
    envWithOverride.SLACK_WEBHOOK_URL = args.webhookUrl
  }
  return sendSharedNotification(event, envWithOverride, fetchImpl)
}

export async function sendOperationalNotificationAdapters(
  args: OperationalNotificationPayload,
  env: NotificationEnv = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<OperationalNotificationSendResult> {
  if (!shouldNotifyOperationalEvent(args)) {
    return {
      sent: false,
      reason: 'not_alertable',
    }
  }

  const event = operationalEvent(args)
  const slack = await sendSharedNotification(event, env, fetchImpl)
  return {
    sent: slack.sent,
    slack,
  }
}

export async function scheduleOperationalNotification(
  ctx: Pick<MutationCtx, 'scheduler'>,
  event: OperationalNotificationPayload,
  sendOperationalNotification: OperationalNotificationReference,
): Promise<void> {
  if (!shouldNotifyOperationalEvent(event)) return

  await ctx.scheduler.runAfter(0, sendOperationalNotification, event)
}

export async function recordOperationalGenerationEvent(
  ctx: OperationalNotificationCtx,
  args: RecordOperationalGenerationEventInput,
  sendOperationalNotification: OperationalNotificationReference,
) {
  const session = await ctx.db.get(args.sessionId)
  const now = args.createdAt ?? Date.now()

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  if (args.eventId !== undefined) {
    const existing = await ctx.db
      .query('generationEvents')
      .withIndex('by_sessionId_eventId', (index) =>
        index.eq('sessionId', args.sessionId).eq('eventId', args.eventId),
      )
      .unique()
    if (existing !== null) {
      return {
        recorded: false,
        usageRecorded: false,
        alertable: shouldNotifyOperationalEvent(args),
        duplicate: true,
      }
    }
  }

  const safeError =
    args.error === undefined
      ? undefined
      : args.eventType === 'generation_retrying'
        ? sanitizeOperationalError(args.error)
        : args.error
  const correlationId =
    args.correlationId ??
    (args.eventType === 'generation_retrying'
      ? newOperationalCorrelationId()
      : undefined)

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: args.eventType,
    message: args.message,
    createdAt: now,
    elapsedMs: args.elapsedMs,
    cost: args.cost,
    provider: args.provider,
    error: safeError,
    ...(args.eventId === undefined ? {} : { eventId: args.eventId }),
    ...(correlationId === undefined ? {} : { correlationId }),
    ...(args.attempt === undefined ? {} : { attempt: args.attempt }),
    ...(args.attemptLimit === undefined
      ? {}
      : { attemptLimit: args.attemptLimit }),
    ...(args.remainingAttempts === undefined
      ? {}
      : { remainingAttempts: args.remainingAttempts }),
    ...(args.classification === undefined
      ? {}
      : { classification: args.classification }),
    ...(args.model === undefined ? {} : { model: args.model }),
    ...(args.phase === undefined ? {} : { phase: args.phase }),
    ...(args.subject === undefined ? {} : { subject: args.subject }),
    ...(args.retryDelayMs === undefined
      ? {}
      : { retryDelayMs: args.retryDelayMs }),
    quotaHit: args.quotaHit,
    cacheHit: args.cacheHit,
  })

  const shouldRecordUsage =
    args.elapsedMs !== undefined ||
    args.cost !== undefined ||
    args.provider !== undefined ||
    args.userId !== undefined ||
    args.anonymousClientIdHash !== undefined

  if (shouldRecordUsage) {
    await ctx.db.insert('usageMetrics', {
      sessionId: args.sessionId,
      eventType: args.eventType,
      timestamp: now,
      elapsedMs: args.elapsedMs ?? 0,
      cost: args.cost ?? 0,
      provider: args.provider ?? 'unknown',
      userId: args.userId ?? session.userId,
      anonymousClientIdHash:
        args.anonymousClientIdHash ?? session.anonymousClientIdHash,
    })
  }

  await scheduleOperationalNotification(
    ctx,
    {
      sessionId: args.sessionId,
      eventType: args.eventType,
      message: args.message,
      elapsedMs: args.elapsedMs,
      cost: args.cost,
      provider: args.provider,
      error: safeError,
      quotaHit: args.quotaHit,
      cacheHit: args.cacheHit,
      prompt:
        args.eventType === 'generation_retrying'
          ? undefined
          : (args.prompt ?? session.prompt),
      link: args.link ?? buildSessionLink(args.sessionId, correlationId),
      ...(correlationId === undefined ? {} : { correlationId }),
      ...(args.eventId === undefined ? {} : { eventId: args.eventId }),
      ...(args.attempt === undefined ? {} : { attempt: args.attempt }),
      ...(args.attemptLimit === undefined
        ? {}
        : { attemptLimit: args.attemptLimit }),
      ...(args.remainingAttempts === undefined
        ? {}
        : { remainingAttempts: args.remainingAttempts }),
      ...(args.classification === undefined
        ? {}
        : { classification: args.classification }),
      ...(args.model === undefined ? {} : { model: args.model }),
      ...(args.phase === undefined ? {} : { phase: args.phase }),
      ...(args.subject === undefined ? {} : { subject: args.subject }),
      ...(args.retryDelayMs === undefined
        ? {}
        : { retryDelayMs: args.retryDelayMs }),
      ...(args.instruction === undefined
        ? {}
        : { instruction: args.instruction }),
      ...(args.beforeImageUrl === undefined
        ? {}
        : { beforeImageUrl: args.beforeImageUrl }),
      ...(args.afterImageUrl === undefined
        ? {}
        : { afterImageUrl: args.afterImageUrl }),
    },
    sendOperationalNotification,
  )

  return {
    recorded: true,
    usageRecorded: shouldRecordUsage,
    alertable: shouldNotifyOperationalEvent(args),
    ...(args.eventId === undefined ? {} : { duplicate: false }),
  }
}
