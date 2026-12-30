/**
 * Bounded candidate cache for normalized media-intent keys.
 *
 * Provider search results are cached for 24 hours so repeated requests for the
 * same normalized intent reuse the same candidate pool, saving API quota and
 * keeping selection deterministic within the cache window.
 *
 * Cache entries expire after 24 h (86 400 000 ms). The map is capped at 5 000
 * entries — once reached, the oldest entry (by expiry time) is evicted before
 * inserting a new one. Eviction runs lazily on every `set` once the cap is hit.
 */

/** One cache entry: the normalized key, the cached candidates, and when it
 * expires. */
interface CachedCandidates {
  normalizedKey: string
  expiresAt: number
  candidates: unknown
}

const TTL_MS = 24 * 60 * 60 * 1_000 // 24 hours
const MAX_ENTRIES = 5_000

const store = new Map<string, CachedCandidates>()
let totalEvicted = 0

/**
 * Normalize a media intent into a cache key.
 *
 * The key is derived from the intent fields that materially affect the search
 * result: the query text, requested dimensions, orientation, country, and
 * page/perPage bounds. Fields that vary per-placement (section purpose,
 * orientation hint for decoration, seed) are excluded so the same search
 * intent shares the same candidate pool across placements.
 */
export function normalizeIntentKey(params: {
  query: string
  w?: number | null
  h?: number | null
  country?: string | null
  page?: number | null
  perPage?: number | null
}): string {
  const query = (params.query ?? '').trim().toLowerCase()
  const w = params.w ?? null
  const h = params.h ?? null
  const country = (params.country ?? '').trim().toLowerCase()
  const page = params.page ?? null
  const perPage = params.perPage ?? null
  // Normalized to a single separator-delimited string.
  return `intent|${query}|${w ?? ''}x${h ?? ''}|${country}|${page ?? ''}|${perPage ?? ''}`
}

/** Look up a cache entry. Returns `null` when there is no entry or it has
 * expired. */
export function getCachedCandidates(key: string): unknown | null {
  const entry = store.get(key)
  if (!entry) return null
  if (Date.now() >= entry.expiresAt) {
    store.delete(key)
    return null
  }
  return entry.candidates
}

/** Store a candidates result. Evicts the oldest entry if the cache is full. */
export function setCachedCandidates(key: string, candidates: unknown): void {
  // Evict expired entries that were never touched.
  const now = Date.now()
  for (const [k, entry] of store) {
    if (now >= entry.expiresAt) store.delete(k)
  }

  // If still at capacity, evict the oldest remaining entry.
  if (store.size >= MAX_ENTRIES) {
    let oldestKey = ''
    let oldestExpiry = Infinity
    for (const [k, entry] of store) {
      if (entry.expiresAt < oldestExpiry) {
        oldestExpiry = entry.expiresAt
        oldestKey = k
      }
    }
    if (oldestKey) {
      store.delete(oldestKey)
      totalEvicted++
    }
  }

  store.set(key, {
    normalizedKey: key,
    expiresAt: now + TTL_MS,
    candidates,
  })
}

/** Reset the cache (useful for tests or deployment). */
export function clearCache(): void {
  store.clear()
  totalEvicted = 0
}

/** Return cache statistics. */
export function getCacheStats(): {
  size: number
  max: number
  ttlMs: number
  evicted: number
} {
  return {
    size: store.size,
    max: MAX_ENTRIES,
    ttlMs: TTL_MS,
    evicted: totalEvicted,
  }
}
