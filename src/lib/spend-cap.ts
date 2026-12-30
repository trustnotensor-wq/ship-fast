/**
 * Global model-spend cap.
 *
 * LLM routes use their own admission controls, but nothing bounded the TOTAL:
 * with N routes at M requests each, per-route controls multiply into an
 * unbounded bill. This adds one shared daily ceiling across legacy call-count
 * guarded routes. The manual kill switch lives in the `generation.enabled`
 * feature flag (see `src/lib/generation-enabled.ts`), not here.
 *
 * Counting is process-local (same trade-off as the rate limiter), so with
 * multiple replicas the effective ceiling is `replicas × MODEL_DAILY_CALL_CAP`.
 * Set the cap accordingly. It is a backstop against runaway cost, not an
 * accounting system.
 */

const DAY_MS = 24 * 60 * 60 * 1000

type SpendWindow = { startedAt: number; calls: number }

let window: SpendWindow | undefined

/** Exposed for tests. */
export function resetSpendCounters(): void {
  window = undefined
}

/**
 * Fallback ceiling when `MODEL_DAILY_CALL_CAP` is unset or unparseable.
 *
 * This used to be `Infinity`: a missing or typo'd env var silently disabled
 * the only global cost backstop, which is exactly the configuration a runaway
 * bill arrives under. A finite default fails safe — a real incident is capped
 * even when nobody remembered to set the variable — while still sitting far
 * above any plausible legitimate day, so normal traffic never notices it.
 *
 * Raise it deliberately via a positive integer in `MODEL_DAILY_CALL_CAP` when
 * real usage grows. Every other value keeps the finite fail-safe default.
 */
export const DEFAULT_MODEL_DAILY_CALL_CAP = 10_000

export function dailyCallCap(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.MODEL_DAILY_CALL_CAP ?? '').trim()
  const configured = Number.parseInt(raw, 10)
  return Number.isSafeInteger(configured) && configured > 0
    ? configured
    : DEFAULT_MODEL_DAILY_CALL_CAP
}

export type SpendDecision =
  | { allowed: true }
  | { allowed: false; reason: 'daily_cap' }

/**
 * Record one model call against the global budget and say whether it may
 * proceed. Call this immediately before dispatching to a model.
 */
export function admitModelCall(
  now = Date.now(),
  env: NodeJS.ProcessEnv = process.env,
): SpendDecision {
  const cap = dailyCallCap(env)
  if (cap === Number.POSITIVE_INFINITY) return { allowed: true }

  const currentWindow =
    window === undefined || now - window.startedAt >= DAY_MS
      ? { startedAt: now, calls: 0 }
      : window

  if (currentWindow.calls >= cap) {
    window = currentWindow
    return { allowed: false, reason: 'daily_cap' }
  }

  currentWindow.calls += 1
  window = currentWindow
  return { allowed: true }
}

export function modelSpendBlockedResponse(): Response {
  return new Response(
    JSON.stringify({
      error:
        'AI generation is temporarily unavailable. Please try again later.',
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Retry-After': '3600',
      },
    },
  )
}
