/**
 * Read-time freshness contracts for the shared content caches.
 *
 * Writing a row and never checking its age is not a TTL: a cached plan or
 * translation stays live forever and keeps serving content the product contract
 * says should have expired. These helpers make expiry a property of the *read*,
 * so a row that outlives its window is invisible even if a cleanup job has not
 * run yet — cleanup then becomes a storage optimisation rather than the only
 * thing standing between the product and an unbounded retention window.
 */

/** Generated plan/section content: 24 hours. */
export const PLAN_CACHE_TTL_MS = 24 * 60 * 60 * 1000

/** Translated strings: 7 days. */
export const TRANSLATION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * True when a cache row may still be served.
 *
 * Boundary: an entry is fresh for ages in `[0, ttlMs)`. At exactly `ttlMs` it
 * is expired — a half-open window, so "24 hours old" is never simultaneously
 * fresh and expired depending on clock rounding.
 *
 * A missing or non-numeric timestamp is treated as expired. Rows written before
 * timestamps existed cannot be proven fresh, and silently serving them would
 * reintroduce the unbounded window this exists to close.
 *
 * A timestamp in the future (negative age) is also treated as expired rather
 * than trusted, so a bad clock or a forged write cannot mint an immortal row.
 */
export function isCacheEntryFresh(
  createdAt: number | undefined | null,
  ttlMs: number,
  now: number,
): boolean {
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return false
  const age = now - createdAt
  return age >= 0 && age < ttlMs
}

/** Timestamp before which rows are expired for the given TTL. */
export function cacheExpiryCutoff(ttlMs: number, now: number): number {
  return now - ttlMs
}
