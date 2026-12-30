/**
 * Convex-side facade over the canonical retry policy in
 * `packages/ship-fast-engine/src/llm/retry-policy.ts` — the same 250ms base,
 * 30s cap, 5 attempts, and full-jitter schedule. The engine module is the
 * single source of truth; this wrapper keeps the Convex callers' import path
 * and the simpler signature that has no error-classification input.
 */
import {
  fullJitterDelayMs,
  nextRetryDelayMs,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_ATTEMPTS,
  RETRY_MAX_DELAY_MS,
} from '@ship-fast/engine/llm/retry-policy.js'

export { RETRY_BASE_DELAY_MS, RETRY_MAX_ATTEMPTS, RETRY_MAX_DELAY_MS }

export const calculateFullJitterDelayMs = (
  attemptCount: number,
  random: () => number = Math.random,
): number => fullJitterDelayMs(attemptCount, random)

export const getRetryDelayMs = (
  attemptCount: number,
  random: () => number = Math.random,
): number | null => nextRetryDelayMs(attemptCount, 'transient', random)
