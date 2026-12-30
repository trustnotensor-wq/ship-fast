/**
 * First-touch UTM attribution for social "comment SITE" links (/go/$platform).
 *
 * The landing URL's utm_* params are persisted once in localStorage (first
 * touch wins) and attached to the session-create request, which stores them on
 * the session row. Storage access is always guarded: it can throw or be empty
 * in private windows.
 */

export const UTM_STORAGE_KEY = 'shipfast_utm_first_touch'

export type UtmAttribution = {
  source: string
  medium?: string
  campaign?: string
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const MAX_LEN = 40

/** Lowercase, `[a-z0-9_-]` only, bounded. Empty result means "absent". */
export const sanitizeUtmValue = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, MAX_LEN)
    : ''

/** Validates untrusted input (URL, storage, request body). Source is required. */
export const sanitizeUtm = (raw: unknown): UtmAttribution | null => {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const source = sanitizeUtmValue(r.source)
  if (!source) return null
  const medium = sanitizeUtmValue(r.medium)
  const campaign = sanitizeUtmValue(r.campaign)
  return {
    source,
    ...(medium ? { medium } : {}),
    ...(campaign ? { campaign } : {}),
  }
}

export const parseUtmFromSearch = (search: string): UtmAttribution | null => {
  const params = new URLSearchParams(search)
  return sanitizeUtm({
    source: params.get('utm_source'),
    medium: params.get('utm_medium'),
    campaign: params.get('utm_campaign'),
  })
}

const defaultStorage = (): StorageLike | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export const readFirstTouchUtm = (
  storage: StorageLike | null = defaultStorage(),
): UtmAttribution | null => {
  try {
    const raw = storage?.getItem(UTM_STORAGE_KEY)
    return raw ? sanitizeUtm(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/** Persists the landing URL's UTM params unless a first touch already exists. */
export const captureFirstTouchUtm = (
  search: string,
  storage: StorageLike | null = defaultStorage(),
): UtmAttribution | null => {
  const existing = readFirstTouchUtm(storage)
  if (existing) return existing
  const utm = parseUtmFromSearch(search)
  if (!utm) return null
  try {
    storage?.setItem(UTM_STORAGE_KEY, JSON.stringify(utm))
  } catch {
    return null
  }
  return utm
}
