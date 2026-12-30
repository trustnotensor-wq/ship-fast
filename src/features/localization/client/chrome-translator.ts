// Browser-native translation via the Chrome / Edge Translator API.
// Every failure degrades to `null` so callers can use the server translator.

type TranslatorAvailability =
  | 'unavailable'
  | 'downloadable'
  | 'downloading'
  | 'available'

interface ChromeTranslator {
  translate(input: string): Promise<string>
}

interface ChromeTranslatorFactory {
  availability(options: {
    sourceLanguage: string
    targetLanguage: string
  }): Promise<TranslatorAvailability>
  create(options: {
    sourceLanguage: string
    targetLanguage: string
  }): Promise<ChromeTranslator>
}

const SOURCE_LANGUAGE = 'en'
const BATCH_SEPARATOR = '\n\uE000SHIP_FAST_TRANSLATION_BOUNDARY\uE000\n'

const getFactory = (): ChromeTranslatorFactory | null => {
  if (typeof globalThis === 'undefined') return null
  const browserGlobal = globalThis as unknown as {
    Translator?: ChromeTranslatorFactory
    translation?: ChromeTranslatorFactory
    ai?: { translator?: ChromeTranslatorFactory }
  }
  const factory =
    browserGlobal.Translator ??
    browserGlobal.translation ??
    browserGlobal.ai?.translator
  return factory &&
    typeof factory.availability === 'function' &&
    typeof factory.create === 'function'
    ? factory
    : null
}

const availabilityCache = new Map<string, Promise<TranslatorAvailability>>()
const translatorCache = new Map<string, Promise<ChromeTranslator | null>>()

const normalizeNativeLocaleForBrowser = (locale: string): string => {
  const candidate = String(locale || '').trim()
  if (!candidate) return ''
  try {
    return Intl.getCanonicalLocales(candidate)[0] ?? candidate
  } catch {
    return candidate.toLowerCase()
  }
}

export const canUseChromeTranslator = (locale: string): boolean => {
  if (!getFactory()) return false
  const canonicalLocale = normalizeNativeLocaleForBrowser(locale)
  const lowerLocale = canonicalLocale.toLowerCase()
  return (
    /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(canonicalLocale) &&
    lowerLocale !== 'en' &&
    !lowerLocale.endsWith('-en') &&
    !lowerLocale.endsWith('-latn') &&
    lowerLocale !== 'hinglish'
  )
}

export const getChromeTranslatorAvailability = async (
  locale: string,
): Promise<TranslatorAvailability | null> => {
  if (!canUseChromeTranslator(locale)) return null
  const targetLanguage = normalizeNativeLocaleForBrowser(locale)
  const factory = getFactory()
  if (!factory) return null
  const key = `${SOURCE_LANGUAGE}>${targetLanguage}`
  let availability = availabilityCache.get(key)
  if (!availability) {
    availability = factory.availability({
      sourceLanguage: SOURCE_LANGUAGE,
      targetLanguage,
    })
    availabilityCache.set(key, availability)
  }
  try {
    return await availability
  } catch {
    return null
  }
}

export const isChromeTranslatorLocaleAvailable = async (
  locale: string,
): Promise<boolean> =>
  (await getChromeTranslatorAvailability(locale)) === 'available'

const getTranslator = async (
  targetLanguage: string,
): Promise<ChromeTranslator | null> => {
  const factory = getFactory()
  if (!factory) return null
  const key = `${SOURCE_LANGUAGE}>${targetLanguage}`
  const existing = translatorCache.get(key)
  if (existing) return existing

  const created = (async () => {
    try {
      const availability = await getChromeTranslatorAvailability(targetLanguage)
      if (availability !== 'available') return null
      return await factory.create({
        sourceLanguage: SOURCE_LANGUAGE,
        targetLanguage,
      })
    } catch {
      return null
    }
  })()

  translatorCache.set(key, created)
  return created
}

export const translateOnDevice = async (
  text: string,
  locale: string,
): Promise<string | null> => {
  if (!canUseChromeTranslator(locale)) return null
  try {
    const translator = await getTranslator(
      normalizeNativeLocaleForBrowser(locale),
    )
    if (!translator) return null
    const translated = (await translator.translate(text))?.trim()
    return translated || null
  } catch {
    return null
  }
}

export const translateOnDeviceBatch = async (
  texts: string[],
  locale: string,
): Promise<Array<string | null> | null> => {
  if (texts.length === 0) return []
  if (texts.length === 1) return [await translateOnDevice(texts[0], locale)]
  if (!canUseChromeTranslator(locale)) return null
  try {
    const translator = await getTranslator(
      normalizeNativeLocaleForBrowser(locale),
    )
    if (!translator) return null
    const translated = (
      await translator.translate(texts.join(BATCH_SEPARATOR))
    )?.trim()
    if (!translated) return null
    const parts = translated.split(BATCH_SEPARATOR).map((part) => part.trim())
    if (parts.length !== texts.length) return null
    return parts.map((part) => part || null)
  } catch {
    return null
  }
}
