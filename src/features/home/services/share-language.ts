import { normalizeLanguageCode } from '@/lib/home/prompt-language-labels'

const SHARE_LANGUAGE_HISTORY_KEY = 'ship-fast:share-language-history'
const MAX_SHARE_LANGUAGE_HISTORY = 2

const INDIAN_LANGUAGE_CODES = new Set([
  'hinglish',
  'hi',
  'ta',
  'te',
  'kn',
  'ml',
  'bn',
  'mr',
  'gu',
  'pa',
  'or',
  'as',
  'ur',
  'mai',
  'kok',
  'mni',
  'sat',
  'ks',
  'doi',
  'brx',
  'sd',
  'sa',
  'ne',
])

const getLanguageRank = (language: string) => {
  if (INDIAN_LANGUAGE_CODES.has(language)) return 3
  if (language !== 'en') return 2
  return 1
}

const readShareLanguageHistory = (): string[] => {
  if (typeof window === 'undefined') return []

  try {
    const raw = window.localStorage.getItem(SHARE_LANGUAGE_HISTORY_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter((value): value is string => typeof value === 'string')
      .map(normalizeLanguageCode)
      .filter(Boolean)
      .slice(-MAX_SHARE_LANGUAGE_HISTORY)
  } catch {
    return []
  }
}

export const rememberShareLanguage = (language: string): void => {
  if (typeof window === 'undefined') return
  const normalized = normalizeLanguageCode(language) || 'en'
  const history = [...readShareLanguageHistory(), normalized].slice(
    -MAX_SHARE_LANGUAGE_HISTORY,
  )

  try {
    window.localStorage.setItem(
      SHARE_LANGUAGE_HISTORY_KEY,
      JSON.stringify(history),
    )
  } catch {
    // Storage may be blocked; the share action falls back to its supplied locale.
  }
}

export const resolveShareLanguage = (
  fallbackLanguage?: string | null,
): string => {
  const candidates = readShareLanguageHistory()
  if (candidates.length === 0) {
    return normalizeLanguageCode(fallbackLanguage ?? '') || 'en'
  }
  if (candidates.length === 1 || candidates[0] === candidates[1]) {
    return candidates.at(-1) ?? 'en'
  }

  return candidates.reduce((chosen, candidate) =>
    getLanguageRank(candidate) > getLanguageRank(chosen) ? candidate : chosen,
  )
}
