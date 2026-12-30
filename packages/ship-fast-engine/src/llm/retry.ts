import {
  classifyHttpStatus,
  classifyProviderError,
  isRetryable,
  nextRetryDelayMs,
  RETRY_MAX_ATTEMPTS,
  type ErrorClassification,
} from './retry-policy'

export type LLMRetryOptions = {
  /** Overridable for tests; production uses the shared policy. */
  attempts?: number
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  /** Shared across retries, keys, and provider fallbacks for one generation. */
  attemptBudget?: AttemptBudget
  /** Overrides resolved-result classification for provider-specific failover. */
  classifyResult?: (result: unknown) => ErrorClassification | null
  /** Carried into the failure callback so a run is traceable across attempts. */
  correlationId?: string
  onAttemptFailed?: (info: {
    attempt: number
    classification: ErrorClassification
    delayMs: number | null
    correlationId?: string
  }) => void
}

export type AttemptBudget = {
  readonly limit: number
  readonly used: number
  readonly remaining: number
  consume: () => number
}

export class LLMAttemptBudgetExceededError extends Error {
  constructor(readonly budget: Pick<AttemptBudget, 'limit' | 'used'>) {
    super(
      `LLM provider attempt budget exhausted (${budget.used}/${budget.limit})`,
    )
    this.name = 'LLMAttemptBudgetExceededError'
  }
}

export const createAttemptBudget = (
  limit = RETRY_MAX_ATTEMPTS,
): AttemptBudget => {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Attempt budget limit must be a positive integer.')
  }

  let used = 0
  return {
    get limit() {
      return limit
    },
    get used() {
      return used
    },
    get remaining() {
      return limit - used
    },
    consume: () => {
      if (used >= limit) {
        throw new LLMAttemptBudgetExceededError({ limit, used })
      }
      used += 1
      return used
    },
  }
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

const isResponseLike = (
  value: unknown,
): value is { ok: boolean; status: number } =>
  value !== null &&
  typeof value === 'object' &&
  typeof (value as { status?: unknown }).status === 'number' &&
  typeof (value as { ok?: unknown }).ok === 'boolean'

/**
 * Classifies a *resolved* value as a failure, or returns `null` if it succeeded.
 *
 * This is the case the previous implementation missed entirely: `fetch` does
 * not reject on 429 or 503, it resolves with a non-ok `Response`. Every
 * provider rate limit therefore sailed straight through the retry wrapper and
 * was reported to the customer as a hard failure on the first attempt.
 */
const classifyResult = (result: unknown): ErrorClassification | null => {
  if (isResponseLike(result)) {
    return result.ok ? null : classifyHttpStatus(result.status)
  }
  if (
    result !== null &&
    typeof result === 'object' &&
    'error' in result &&
    typeof (result as Record<string, unknown>).error === 'string' &&
    (result as Record<string, string>).error !== ''
  ) {
    return classifyProviderError((result as Record<string, string>).error)
  }
  return null
}

/**
 * Runs a provider call under the shared retry policy.
 *
 * Retries only what classification says is worth retrying: a malformed
 * response, a permanent refusal, and a cancelled request each fail immediately
 * rather than spending the full schedule on a call that cannot succeed.
 *
 * When the attempts are exhausted the last value is *returned* if the call
 * resolved, and re-thrown if it threw — so a caller that inspects a non-ok
 * `Response` still gets to, exactly as before.
 */
export async function withLLMRetry<T>(
  fn: () => Promise<T>,
  opts: LLMRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, opts.attempts ?? RETRY_MAX_ATTEMPTS)
  const sleep = opts.sleep ?? defaultSleep
  const random = opts.random ?? Math.random
  const attemptBudget = opts.attemptBudget

  if (attemptBudget?.remaining === 0) {
    throw new LLMAttemptBudgetExceededError(attemptBudget)
  }

  let lastResult: T | undefined
  let lastThrown: unknown
  // `response` — a resolved non-ok Response, which the caller still wants to
  // inspect. `embedded` — a result carrying an `error` string, which means the
  // provider reported failure in the body; exhausting retries on that is
  // "we gave up", and the caller must not mistake it for a usable result.
  let lastKind: 'none' | 'response' | 'embedded' = 'none'

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let classification: ErrorClassification | null = null

    try {
      attemptBudget?.consume()
      const result = await fn()
      classification = opts.classifyResult
        ? opts.classifyResult(result)
        : classifyResult(result)
      if (classification === null) return result

      // A failure we will not retry is the caller's to inspect, not ours to
      // convert into a throw: `{content:'', error:'invalid prompt'}` is a
      // usable answer about what went wrong.
      if (!isRetryable(classification) && !isResponseLike(result)) {
        return result
      }

      lastResult = result
      lastKind = isResponseLike(result) ? 'response' : 'embedded'
      lastThrown = isResponseLike(result)
        ? undefined
        : new Error(String((result as Record<string, unknown>).error))
    } catch (error) {
      lastThrown = error
      lastKind = 'none'
      classification = classifyProviderError(error)
    }

    const delayMs =
      attempt >= maxAttempts || attemptBudget?.remaining === 0
        ? null
        : nextRetryDelayMs(attempt, classification, random)

    opts.onAttemptFailed?.({
      attempt,
      classification,
      delayMs,
      correlationId: opts.correlationId,
    })

    if (delayMs === null) break
    await sleep(delayMs)
  }

  if (lastKind === 'response') return lastResult as T
  throw lastThrown
}

export { classifyProviderError, isRetryable } from './retry-policy'
