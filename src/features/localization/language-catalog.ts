import { KNOWN_LANGUAGES, type LanguageEntry } from '@/config/languages'

export type LanguageCatalogEntry = LanguageEntry

export const normalizeLanguageCatalogCode = (code: string): string =>
  code.trim().toLowerCase()

const languageIdentityKeys = (entry: LanguageCatalogEntry): string[] =>
  [
    `code:${normalizeLanguageCatalogCode(entry.code)}`,
    `name:${entry.name.trim().toLowerCase()}`,
    `native:${entry.nativeName.trim().toLowerCase()}`,
  ].filter((key) => !key.endsWith(':'))

const languageDisplayScore = (entry: LanguageCatalogEntry): number => {
  const nativeName = entry.nativeName.trim().toLowerCase()
  const name = entry.name.trim().toLowerCase()
  let score = 0
  if (entry.code.length <= 3) score += 1
  if (entry.fontFamily && !/inter,\s*system-ui/i.test(entry.fontFamily)) {
    score += 1
  }
  if (nativeName && nativeName !== name) score += 2
  if ([...entry.nativeName].some((char) => char.charCodeAt(0) > 127)) {
    score += 2
  }
  return score
}

export const mergeLanguageCatalog = (
  customLanguages: ReadonlyArray<LanguageCatalogEntry>,
  knownLanguages: ReadonlyArray<LanguageCatalogEntry> = KNOWN_LANGUAGES,
): LanguageCatalogEntry[] => {
  const knownCodes = new Set(
    knownLanguages.map(({ code }) => normalizeLanguageCatalogCode(code)),
  )
  const byIdentity = new Map<string, LanguageCatalogEntry>()
  const order: string[] = []

  for (const entry of [...knownLanguages, ...customLanguages]) {
    if (!normalizeLanguageCatalogCode(entry.code)) continue
    const keys = languageIdentityKeys(entry)
    const primaryKey = keys[0]
    if (!primaryKey) continue
    const existingKey = keys.find((key) => byIdentity.has(key))
    if (!existingKey) {
      order.push(primaryKey)
      for (const key of keys) byIdentity.set(key, entry)
      continue
    }

    const current = byIdentity.get(existingKey)
    if (!current) continue
    const currentIsKnown = knownCodes.has(
      normalizeLanguageCatalogCode(current.code),
    )
    const candidateIsKnown = knownCodes.has(
      normalizeLanguageCatalogCode(entry.code),
    )
    const winner = currentIsKnown
      ? current
      : candidateIsKnown ||
          languageDisplayScore(entry) > languageDisplayScore(current)
        ? entry
        : current

    for (const key of keys) byIdentity.set(key, winner)
    for (const [key, value] of byIdentity) {
      if (value === current) byIdentity.set(key, winner)
    }
  }

  return order
    .map((key) => byIdentity.get(key))
    .filter((entry, index, entries): entry is LanguageCatalogEntry =>
      Boolean(
        entry &&
        entries.findIndex(
          (candidate) =>
            candidate &&
            normalizeLanguageCatalogCode(candidate.code) ===
              normalizeLanguageCatalogCode(entry.code),
        ) === index,
      ),
    )
}

export const findLanguageCatalogEntry = (
  catalog: ReadonlyArray<LanguageCatalogEntry>,
  code: string,
): LanguageCatalogEntry | null => {
  const key = normalizeLanguageCatalogCode(code)
  if (!key) return null
  return (
    catalog.find((entry) => normalizeLanguageCatalogCode(entry.code) === key) ??
    null
  )
}
