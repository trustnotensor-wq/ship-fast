import type { Doc } from '../../_generated/dataModel'
import { isSessionOwner, isUserAdmin } from './session_access_helpers'

/**
 * `generationEvents` rows carry three fields that describe how we ran the
 * generation rather than what the customer asked for:
 *
 * - `cost` is our unit economics for the run,
 * - `provider` names the upstream model vendor we routed to,
 * - `error` is raw engine text and can contain internal identifiers, upstream
 *   response bodies, and stack fragments.
 *
 * They are legitimate for the session owner and for operators. They are
 * privileged with respect to everybody else, including an anonymous visitor
 * reading a *public* session, so they must be removed at the Convex boundary
 * before any HTTP or SSE serialization happens.
 */
export const PRIVILEGED_GENERATION_EVENT_FIELDS = [
  'cost',
  'provider',
  'error',
  'model',
  'classification',
  'phase',
  'subject',
  'eventId',
  'correlationId',
  'attempt',
  'attemptLimit',
  'remainingAttempts',
  'retryDelayMs',
] as const

export type PrivilegedGenerationEventField =
  (typeof PRIVILEGED_GENERATION_EVENT_FIELDS)[number]

/**
 * Stable, non-revealing stand-in for raw engine error text. Public consumers
 * still learn *that* a run failed (they need it to render a failed state) but
 * not the internal reason.
 */
export const PUBLIC_GENERATION_FAILURE_MESSAGE = 'Generation failed.'

type GenerationEventLike = {
  cost?: number
  provider?: string
  error?: string
  model?: string
  classification?: string
  phase?: string
  subject?: string
  eventId?: string
  correlationId?: string
  attempt?: number
  attemptLimit?: number
  remainingAttempts?: number
  retryDelayMs?: number
} & Record<string, unknown>

export type PublicGenerationEvent = Omit<
  Doc<'generationEvents'>,
  PrivilegedGenerationEventField
> & { error?: string }

type ViewerSession = {
  userId?: string
  anonOwnerSecretHash?: string
}

type ViewerCtx = {
  auth?: { getUserIdentity: () => Promise<unknown> }
}

/**
 * Drops every privileged field from one event. `error` is replaced rather than
 * deleted so a public consumer can still distinguish a failed run from a
 * successful one without learning the internal reason.
 */
export function redactGenerationEvent<T extends GenerationEventLike>(
  event: T,
): Omit<T, PrivilegedGenerationEventField> & { error?: string } {
  const {
    cost: _cost,
    provider: _provider,
    error,
    model: _model,
    classification: _classification,
    phase: _phase,
    subject: _subject,
    eventId: _eventId,
    correlationId: _correlationId,
    attempt: _attempt,
    attemptLimit: _attemptLimit,
    remainingAttempts: _remainingAttempts,
    retryDelayMs: _retryDelayMs,
    ...rest
  } = event as GenerationEventLike
  const redacted = rest as Omit<T, PrivilegedGenerationEventField> & {
    error?: string
  }
  return error === undefined
    ? redacted
    : { ...redacted, error: PUBLIC_GENERATION_FAILURE_MESSAGE }
}

/**
 * Privileged viewers are the session owner (signed-in owner or the holder of
 * the anonymous owner secret) and admins. Everyone else — a signed-in user who
 * does not own the session, and any anonymous reader of a public session — is
 * a public viewer.
 */
export async function isPrivilegedSessionViewer(
  ctx: ViewerCtx,
  session: ViewerSession,
  anonymousOwnerSecret?: string,
): Promise<boolean> {
  // A context with no auth surface cannot prove anybody's identity, so it
  // cannot prove privilege either. Fail closed rather than throw: the caller
  // gets the redacted view, never an error page and never the raw one.
  if (typeof ctx.auth?.getUserIdentity !== 'function') return false
  if (await isUserAdmin(ctx as Parameters<typeof isUserAdmin>[0])) return true
  return isSessionOwner(
    ctx as Parameters<typeof isSessionOwner>[0],
    session,
    anonymousOwnerSecret,
  )
}

export async function redactGenerationEventsForViewer<
  T extends GenerationEventLike,
>(
  ctx: ViewerCtx,
  session: ViewerSession,
  events: T[],
  anonymousOwnerSecret?: string,
): Promise<
  T[] | (Omit<T, PrivilegedGenerationEventField> & { error?: string })[]
> {
  if (await isPrivilegedSessionViewer(ctx, session, anonymousOwnerSecret)) {
    return events
  }
  return events.map(redactGenerationEvent)
}
