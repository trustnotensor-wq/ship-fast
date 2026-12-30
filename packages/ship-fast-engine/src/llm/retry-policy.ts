/**
 * One retry policy for every provider call.
 *
 * There were two, and they disagreed. The Convex helper used five attempts with
 * full jitter, a 250ms base and a 30s cap; the engine used three attempts of
 * plain exponential backoff from 1s with no cap, and — because it caught every
 * throw — retried permanent, malformed and cancelled requests too. Retrying a
 * malformed request cannot succeed, and retrying a cancelled one does work the
 * customer already walked away from.
 *
 * Classification decides retryability; the schedule decides when.
 */

export const RETRY_MAX_ATTEMPTS = 5
export const RETRY_BASE_DELAY_MS = 250
export const RETRY_MAX_DELAY_MS = 30_000

export type ErrorClassification =
  | 'transient'
  | 'permanent'
  | 'malformed'
  | 'cancelled'
  | 'quota'

/** Only transient provider failures and repairable output failures get another call. */
const RETRYABLE: ReadonlySet<ErrorClassification> = new Set([
  'transient',
  'malformed',
])

const messageOf = (error: unknown): string => {
  if (typeof error === 'string') return error
  if (error instanceof Error) return `${error.name}: ${error.message}`
  if (error !== null && typeof error === 'object') {
    const record = error as Record<string, unknown>
    if (typeof record.error === 'string') return record.error
    if (typeof record.message === 'string') return record.message
  }
  return String(error ?? '')
}

/**
 * Order matters: cancellation and quota are checked before the generic
 * transient patterns, because "429 rate limit exceeded for your quota" would
 * otherwise be read as an ordinary rate limit and retried on the same schedule
 * as a blip.
 */
export const classifyProviderError = (error: unknown): ErrorClassification => {
  const raw = messageOf(error)
  const message = raw.toLowerCase()

  if (
    message.includes('abort') ||
    message.includes('cancel') ||
    message.includes('user aborted')
  ) {
    return 'cancelled'
  }

  if (
    message.includes('insufficient_quota') ||
    message.includes('quota exceeded') ||
    message.includes('billing') ||
    message.includes('credit balance') ||
    /\b402\b/.test(message)
  ) {
    return 'quota'
  }

  if (
    message.includes('json') ||
    message.includes('unexpected token') ||
    message.includes('schema') ||
    message.includes('could not parse') ||
    message.includes('invalid response')
  ) {
    return 'malformed'
  }

  if (
    message.includes('rate limit') ||
    message.includes('rate_limit') ||
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('overloaded') ||
    message.includes('service unavailable') ||
    message.includes('bad gateway') ||
    message.includes('connection') ||
    message.includes('econnreset') ||
    message.includes('socket hang up') ||
    /\b(429|500|502|503|504)\b/.test(message)
  ) {
    return 'transient'
  }

  // Unrecognised errors are permanent. Retrying something we do not understand
  // spends money and time on a call that has given no sign it might succeed.
  return 'permanent'
}

export const isRetryable = (classification: ErrorClassification): boolean =>
  RETRYABLE.has(classification)

/**
 * Classifies an HTTP status from a resolved response.
 *
 * 408/425/429 and 5xx are the provider telling us to come back later. 4xx
 * otherwise means the request itself is wrong, and repeating it verbatim cannot
 * change that.
 */
export const classifyHttpStatus = (status: number): ErrorClassification => {
  if (status === 402) return 'quota'
  if (status === 408 || status === 425 || status === 429) return 'transient'
  if (status >= 500) return 'transient'
  return 'permanent'
}

/**
 * Full jitter: a uniform draw from `[0, cap)` rather than a fixed backoff, so
 * a provider recovering from an outage is not hit by every client at once.
 *
 * @param attempt 1-based attempt that just failed.
 */
export const fullJitterDelayMs = (
  attempt: number,
  random: () => number = Math.random,
): number => {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError('attempt must be a positive integer')
  }
  const cap = Math.min(
    RETRY_MAX_DELAY_MS,
    RETRY_BASE_DELAY_MS * 2 ** (attempt - 1),
  )
  return Math.floor(random() * cap)
}

/** `null` once the attempts are exhausted or the error is not worth retrying. */
export const nextRetryDelayMs = (
  attempt: number,
  classification: ErrorClassification,
  random: () => number = Math.random,
): number | null => {
  if (!isRetryable(classification)) return null
  if (attempt >= RETRY_MAX_ATTEMPTS) return null
  return fullJitterDelayMs(attempt, random)
}

export type BreakerState = 'closed' | 'open' | 'half_open'

export type BreakerOptions = {
  /** Consecutive retryable failures that trip the breaker. */
  failureThreshold?: number
  /** How long it stays open before allowing one probe. */
  openDurationMs?: number
}

/**
 * Per-provider circuit breaker.
 *
 * **Scope is one replica.** State lives in memory and is not shared, so with N
 * replicas a provider can absorb up to N probe calls per window. That is
 * documented rather than solved: a shared breaker needs coordinated state, and
 * the cost of a few extra probes is far below the cost of getting that wrong.
 */
export class ProviderCircuitBreaker {
  private failures = 0
  private openedAt: number | null = null
  private readonly failureThreshold: number
  private readonly openDurationMs: number

  constructor(options: BreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 5
    this.openDurationMs = options.openDurationMs ?? 30_000
  }

  state(now: number): BreakerState {
    if (this.openedAt === null) return 'closed'
    return now - this.openedAt >= this.openDurationMs ? 'half_open' : 'open'
  }

  /** False while the breaker is open; a half-open breaker allows one probe. */
  allowsRequest(now: number): boolean {
    return this.state(now) !== 'open'
  }

  recordSuccess(): void {
    this.failures = 0
    this.openedAt = null
  }

  /**
   * Only transient provider failures count. Malformed output is worth one
   * more generation attempt, but is not evidence that the provider is down.
   * Quota exhaustion is account state and likewise must not poison provider
   * health for other credentials or replicas.
   */
  recordFailure(classification: ErrorClassification, now: number): void {
    if (classification !== 'transient') return
    this.failures += 1
    if (this.failures >= this.failureThreshold) this.openedAt = now
  }
}
