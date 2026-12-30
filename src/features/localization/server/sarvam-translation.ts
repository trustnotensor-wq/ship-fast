import { createLogger } from '@/lib/logger'
import { translationUsesExpectedScript } from '@/features/localization/native-script'

const SARVAM_URL = 'https://api.sarvam.ai/translate'
const SARVAM_CONCURRENCY = 4

// Sarvam Translate + Mayura pricing: ₹20 per 10K characters.
const SARVAM_COST_PER_CHAR = 20 / 10_000

export type SarvamConsumption = {
  charsProcessed: number
  requestCount: number
  costInr: number // Cost in Indian Rupees
}

export type SarvamTranslationResult = {
  translations: string[]
  failedIndexes: number[]
  consumption: SarvamConsumption
}

const MAYURA_LANGUAGES = new Set([
  'bn',
  'en',
  'gu',
  'hi',
  'kn',
  'ml',
  'mr',
  'od',
  'pa',
  'ta',
  'te',
])

const SARVAM_TRANSLATE_LANGUAGES = new Set([
  ...MAYURA_LANGUAGES,
  'as',
  'brx',
  'doi',
  'kok',
  'ks',
  'mai',
  'mni',
  'ne',
  'sa',
  'sat',
  'sd',
  'ur',
])

const localeBase = (locale: string): string => {
  const base =
    locale === 'hinglish'
      ? 'hi'
      : locale.replace(/-(latn|en)$/i, '').split(/[-_]/)[0] || locale
  return base === 'or' ? 'od' : base
}

const targetLanguageCode = (locale: string): string =>
  `${localeBase(locale)}-IN`

const requestsMayuraFeatures = (locale: string): boolean =>
  locale === 'hinglish' || /-(latn|en)$/i.test(locale)

// Native-script targets use sarvam-translate:v1 (formal). Mayura is kept only
// for romanized / code-mixed output, which sarvam-translate cannot produce:
// Mayura's `modern-colloquial` mode transliterates English instead of
// translating it ("Explore Collection" -> "कलेक्शन एक्सप्लोर कीजिए").
const modelForLocale = (locale: string): 'mayura:v1' | 'sarvam-translate:v1' =>
  requestsMayuraFeatures(locale) && MAYURA_LANGUAGES.has(localeBase(locale))
    ? 'mayura:v1'
    : 'sarvam-translate:v1'

// Only Mayura accepts `auto`; sarvam-translate:v1 rejects it with HTTP 400
// ("Invalid language code 'auto'"), which failed every Nepali string.
const sourceLanguageCode = (model: string): string =>
  model === 'mayura:v1' ? 'auto' : 'en-IN'

const TERMINAL_PUNCTUATION = /[.!?:;\u0964\u0965\u2026]$/u
const TRAILING_SENTENCE_MARK = /\s*[.\u0964\u0965]$/u

/**
 * Sarvam appends a full stop / danda to fragments that had none
 * ("Book a Table" -> "टेबल बुक गर्नुहोस्।"), which reads as a typo in
 * headings, buttons and labels. Keep the source's terminal punctuation shape.
 */
export const matchSourceTerminalPunctuation = (
  source: string,
  translation: string,
): string =>
  TERMINAL_PUNCTUATION.test(source.trim())
    ? translation
    : translation.replace(TRAILING_SENTENCE_MARK, '')

const modeForLocale = (
  locale: string,
): 'modern-colloquial' | 'code-mixed' | 'formal' => {
  if (modelForLocale(locale) === 'sarvam-translate:v1') return 'formal'
  return locale === 'hinglish' || /-en$/i.test(locale)
    ? 'code-mixed'
    : 'modern-colloquial'
}

const outputScriptForLocale = (
  locale: string,
): 'roman' | 'fully-native' | undefined => {
  if (modelForLocale(locale) === 'sarvam-translate:v1') return undefined
  if (locale === 'hinglish' || /-latn$/i.test(locale)) return 'roman'
  if (/-en$/i.test(locale)) return undefined
  return 'fully-native'
}

export const supportsSarvamLocale = (locale: string): boolean =>
  Boolean(process.env.SARVAM_API_KEY?.trim()) &&
  SARVAM_TRANSLATE_LANGUAGES.has(localeBase(locale)) &&
  (!requestsMayuraFeatures(locale) || MAYURA_LANGUAGES.has(localeBase(locale)))

// Strings are packed one-per-line into a single Sarvam request. Translating
// each string with its own request blew through Sarvam's rate limit (measured
// on staging: a ~100-request burst, then ~1 request/s, HTTP 429
// "rate_limit_exceeded_error") within two or three pages, and every 429'd
// string fell back to the general model or stayed English.
const MAX_STRINGS_PER_REQUEST = 8
const RATE_LIMIT_RETRIES = 2
const RATE_LIMIT_BACKOFF_MS = 700

type SarvamPack = { indexes: number[]; input: string }

export const packSarvamInputs = (
  texts: string[],
  maxInputChars: number,
): { packs: SarvamPack[]; oversized: number[] } => {
  const packs: SarvamPack[] = []
  const oversized: number[] = []
  let open: SarvamPack | null = null
  texts.forEach((text, index) => {
    if (text.length > maxInputChars) {
      oversized.push(index)
      return
    }
    // Multi-line strings travel alone: their newlines are not separators.
    const multiline = text.includes('\n')
    if (
      !multiline &&
      open &&
      open.indexes.length < MAX_STRINGS_PER_REQUEST &&
      open.input.length + 1 + text.length <= maxInputChars
    ) {
      open.indexes.push(index)
      open.input += `\n${text}`
      return
    }
    const pack = { indexes: [index], input: text }
    packs.push(pack)
    open = multiline ? null : pack
  })
  return { packs, oversized }
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

export const translateWithSarvam = async (
  texts: string[],
  locale: string,
  signal: AbortSignal,
): Promise<SarvamTranslationResult> => {
  const apiKey = process.env.SARVAM_API_KEY?.trim()
  if (!apiKey) throw new Error('SARVAM_API_KEY is not configured')

  const model = modelForLocale(locale)
  const maxInputChars = model === 'mayura:v1' ? 1_000 : 2_000
  const outputScript = outputScriptForLocale(locale)
  const translated = [...texts]
  const failedIndexes = new Set<number>()
  let charsProcessed = 0
  let requestCount = 0

  const requestTranslation = async (input: string): Promise<string> => {
    for (let attempt = 0; ; attempt += 1) {
      requestCount += 1
      const response = await fetch(SARVAM_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': apiKey,
        },
        body: JSON.stringify({
          input,
          source_language_code: sourceLanguageCode(model),
          target_language_code: targetLanguageCode(locale),
          model,
          mode: modeForLocale(locale),
          ...(outputScript ? { output_script: outputScript } : {}),
          numerals_format: 'international',
        }),
        signal,
      })
      if (response.status === 429 && attempt < RATE_LIMIT_RETRIES) {
        await sleep(RATE_LIMIT_BACKOFF_MS * (attempt + 1), signal)
        continue
      }
      if (!response.ok) throw new Error(`Sarvam HTTP ${response.status}`)
      charsProcessed += input.length
      const body = (await response.json()) as { translated_text?: unknown }
      if (typeof body.translated_text !== 'string') {
        throw new Error('Sarvam returned no translated_text')
      }
      return body.translated_text
    }
  }

  const accept = (index: number, raw: string | undefined): boolean => {
    const source = texts[index]
    const translation = matchSourceTerminalPunctuation(
      source,
      raw?.trim() ?? '',
    )
    if (
      !translation ||
      translation === source ||
      !translationUsesExpectedScript(translation, locale)
    ) {
      return false
    }
    translated[index] = translation
    return true
  }

  const translateSingle = async (index: number): Promise<void> => {
    try {
      if (!accept(index, await requestTranslation(texts[index]))) {
        failedIndexes.add(index)
      }
    } catch {
      failedIndexes.add(index)
    }
  }

  const translatePack = async (indexes: number[]): Promise<void> => {
    if (indexes.length === 1) return await translateSingle(indexes[0])
    let lines: string[] | null = null
    try {
      const output = (
        await requestTranslation(
          indexes.map((index) => texts[index]).join('\n'),
        )
      )
        .trim()
        .split('\n')
      lines = output.length === indexes.length ? output : null
    } catch {
      if (signal.aborted) {
        indexes.forEach((index) => failedIndexes.add(index))
        return
      }
    }
    if (lines) {
      indexes.forEach((index, line) => {
        if (!accept(index, lines[line])) failedIndexes.add(index)
      })
      return
    }
    // Line count drifted (merged/split lines) or the request failed: bisect
    // so a translation can never land on the wrong element, without paying
    // one sequential request per string.
    const middle = Math.ceil(indexes.length / 2)
    await Promise.all([
      translatePack(indexes.slice(0, middle)),
      translatePack(indexes.slice(middle)),
    ])
  }

  const { packs, oversized } = packSarvamInputs(texts, maxInputChars)
  oversized.forEach((index) => failedIndexes.add(index))
  let nextPack = 0
  const worker = async (): Promise<void> => {
    while (nextPack < packs.length) {
      const pack = packs[nextPack]
      nextPack += 1
      await translatePack(pack.indexes)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(SARVAM_CONCURRENCY, packs.length) }, () =>
      worker(),
    ),
  )
  failedIndexes.forEach((index) => {
    translated[index] = texts[index]
  })
  return {
    translations: translated,
    failedIndexes: [...failedIndexes].sort((left, right) => left - right),
    consumption: {
      charsProcessed,
      requestCount,
      costInr: charsProcessed * SARVAM_COST_PER_CHAR,
    },
  }
}

// Log Sarvam consumption for monitoring
export function logSarvamConsumption(
  consumption: SarvamConsumption,
  locale: string,
): void {
  createLogger('sarvam').info('consumption', {
    locale,
    charsProcessed: consumption.charsProcessed,
    requestCount: consumption.requestCount,
    costInr: consumption.costInr,
  })
}
