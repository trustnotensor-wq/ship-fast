/**
 * Writing-system facts about a prompt and about catalog languages.
 *
 * The prompt-language classifier is a semantic judgment, but one part of the
 * answer is not a judgment at all: a prompt written entirely in Devanagari
 * cannot be asking for romanized Hindi or for English by default. Jev spreads
 * probability over script-incompatible variants (hi-latn, hinglish, ne-latn)
 * anyway, which pushed the top answer below the 0.75 resolution threshold and
 * resolved half of the Hindi/Nepali prompts measured on 2026-10-20 to English.
 * These helpers let callers renormalize the distribution over the languages
 * that are actually written in the prompt's script.
 */
import { SCRIPT_FONT_MAP } from '@/config/languages'

import type { LanguageCatalogEntry } from './language-catalog'

/** Unicode script names we can recognise (SCRIPT_FONT_MAP's key set). */
const KNOWN_SCRIPTS = Object.keys(SCRIPT_FONT_MAP)

const SCRIPT_PATTERNS: ReadonlyArray<[string, RegExp]> = KNOWN_SCRIPTS.flatMap(
  (script): Array<[string, RegExp]> => {
    try {
      return [
        [script, new RegExp(`\\p{Script=${script.replace(/ /g, '_')}}`, 'u')],
      ]
    } catch {
      return []
    }
  },
)

/** Unicode script of one character, or null for marks/digits/punctuation. */
export const scriptOfChar = (char: string): string | null => {
  if (!/\p{L}/u.test(char)) return null
  for (const [script, pattern] of SCRIPT_PATTERNS)
    if (pattern.test(char)) return script
  return 'Other'
}

/** Letter counts per Unicode script. */
export const scriptHistogram = (text: string): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const char of text) {
    const script = scriptOfChar(char)
    if (script) counts.set(script, (counts.get(script) ?? 0) + 1)
  }
  return counts
}

/**
 * The script carrying at least `share` of the text's letters, or null when no
 * single script dominates (code-mixed text) or the text has no letters.
 */
export const dominantScript = (text: string, share = 0.6): string | null => {
  const counts = scriptHistogram(text)
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
  if (total === 0) return null
  let best: [string, number] | null = null
  for (const entry of counts) if (!best || entry[1] > best[1]) best = entry
  return best && best[1] / total >= share ? best[0] : null
}

const isRomanizedCode = (code: string): boolean =>
  /^[a-z]{2,8}-latn$/i.test(code) || code.toLowerCase() === 'hinglish'
const isEnglishMixedCode = (code: string): boolean =>
  /^[a-z]{2,8}-en$/i.test(code)

/**
 * Scripts a catalog language is written in. Romanized variants and Hinglish
 * are Latin by definition (their native names quote the native script, so the
 * code decides); `xx-en` code-mixes use the base script plus Latin; every
 * other language is written in the dominant script of its native name.
 */
export const languageScripts = (entry: LanguageCatalogEntry): string[] => {
  if (isRomanizedCode(entry.code)) return ['Latin']
  if (isEnglishMixedCode(entry.code)) {
    // "नेपाली + English": the base script is whichever non-Latin script the
    // native name carries; the English half is Latin.
    const base = [...scriptHistogram(entry.nativeName)]
      .filter(([script]) => script !== 'Latin')
      .sort((a, b) => b[1] - a[1])[0]?.[0]
    return base ? [base, 'Latin'] : ['Latin']
  }
  return [dominantScript(entry.nativeName, 0.5) ?? 'Latin']
}

export type ScriptConstrainedPick = {
  code: string
  /** Probability renormalized over the script-compatible languages. */
  confidence: number
  candidates: Array<{ code: string; probability: number }>
}

/**
 * Renormalize a language distribution over the catalog languages that can be
 * written in the prompt's dominant script. Returns null when the prompt is
 * Latin-dominant or code-mixed (no constraint applies) or when no catalog
 * language uses the script.
 *
 * An English answer is only kept when it is itself the classifier's top
 * answer — that is the explicit "make it in English" directive case; script
 * evidence never invents English for a non-Latin prompt.
 */
export const constrainToPromptScript = (
  prompt: string,
  catalog: ReadonlyArray<LanguageCatalogEntry>,
  candidates: ReadonlyArray<{ code: string; probability: number }>,
): ScriptConstrainedPick | null => {
  const script = dominantScript(prompt)
  if (!script || script === 'Latin') return null
  const compatible = new Set(
    catalog
      .filter((entry) => languageScripts(entry).includes(script))
      .map((entry) => entry.code.toLowerCase()),
  )
  if (compatible.size === 0) return null
  const kept = candidates.filter((c) => compatible.has(c.code.toLowerCase()))
  const mass = kept.reduce((sum, c) => sum + c.probability, 0)
  if (mass <= 0) {
    // Jev gave the script-compatible languages nothing. When exactly one
    // pure language uses this script the answer is still certain.
    const pure = catalog.filter(
      (entry) =>
        !isEnglishMixedCode(entry.code) &&
        languageScripts(entry).includes(script),
    )
    return pure.length === 1
      ? {
          code: pure[0].code,
          confidence: 1,
          candidates: [{ code: pure[0].code, probability: 1 }],
        }
      : null
  }
  const renormalized = kept
    .map((c) => ({ code: c.code, probability: c.probability / mass }))
    .sort((a, b) => b.probability - a.probability)
  return {
    code: renormalized[0].code,
    confidence: renormalized[0].probability,
    candidates: renormalized,
  }
}
