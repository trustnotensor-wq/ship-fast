import {
  shouldPreserveTranslationText,
  translationUsesExpectedScript,
} from '@/features/localization/native-script'
import { ownerSecretHeaders } from '@/shared/http/owner-secret'
import { translateOnDeviceBatch } from './chrome-translator'
import { getCachedTranslation, setCachedTranslation } from './translation-cache'

const MAX_BROWSER_TRANSLATION_BATCH_TEXTS = 20
const MAX_BROWSER_TRANSLATION_BATCH_CHARS = 1_800

const isUsableTranslation = (
  source: string,
  translation: string,
  locale: string,
): boolean =>
  Boolean(translation.trim()) &&
  translation !== source &&
  translationUsesExpectedScript(translation, locale)

export type PreviewTranslationContext = {
  sessionId?: string
  anonymousOwnerSecret?: string
  getAuthToken?: () => Promise<string | null>
}

const buildTranslateHeaders = async (
  context?: PreviewTranslationContext,
): Promise<Record<string, string>> => {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  const token = await context?.getAuthToken?.().catch(() => null)
  if (token) headers.authorization = `Bearer ${token}`
  Object.assign(headers, ownerSecretHeaders(context?.anonymousOwnerSecret))
  return headers
}

const buildTranslateBody = (
  payload: Record<string, unknown>,
  context?: PreviewTranslationContext,
): string =>
  JSON.stringify({
    ...payload,
    ...(context?.sessionId ? { sessionId: context.sessionId } : {}),
  })

const persistBrowserTranslations = async (
  locale: string,
  entries: Array<{ text: string; translation: string }>,
  context?: PreviewTranslationContext,
): Promise<void> => {
  const changedEntries = entries.filter(
    ({ text, translation }) =>
      text.trim() && translation.trim() && text !== translation,
  )
  if (changedEntries.length === 0) return

  await fetch('/api/translate', {
    method: 'POST',
    headers: await buildTranslateHeaders(context),
    body: buildTranslateBody({ entries: changedEntries, locale }, context),
  }).catch(() => undefined)
}

const readTranslations = async (response: Response): Promise<unknown[]> => {
  if (!response.ok) return []
  const data: unknown = await response.json().catch(() => null)
  if (
    data === null ||
    typeof data !== 'object' ||
    !('translations' in data) ||
    !Array.isArray(data.translations)
  ) {
    return []
  }
  return data.translations
}

export const translatePreviewBatch = async (
  texts: string[],
  locale: string,
  context?: PreviewTranslationContext,
): Promise<string[]> => {
  const translations = [...texts]
  const browserIndexes: number[] = []
  const browserTexts: string[] = []

  for (let index = 0; index < texts.length; index += 1) {
    const text = texts[index]
    if (shouldPreserveTranslationText(text, locale)) continue

    const cached = await getCachedTranslation(locale, text)
    if (cached !== null && isUsableTranslation(text, cached, locale)) {
      translations[index] = cached
      continue
    }

    browserIndexes.push(index)
    browserTexts.push(text)
  }

  const browserEntries: Array<{ text: string; translation: string }> = []
  if (browserTexts.length > 0) {
    const isBoundedBrowserBatch =
      browserTexts.length <= MAX_BROWSER_TRANSLATION_BATCH_TEXTS &&
      browserTexts.reduce((total, text) => total + text.length, 0) <=
        MAX_BROWSER_TRANSLATION_BATCH_CHARS
    const browserBatch = isBoundedBrowserBatch
      ? await translateOnDeviceBatch(browserTexts, locale)
      : null

    browserIndexes.forEach((originalIndex, offset) => {
      const translated = browserBatch?.[offset]
      const sourceText = texts[originalIndex]
      if (
        typeof translated !== 'string' ||
        !isUsableTranslation(sourceText, translated, locale)
      )
        return

      translations[originalIndex] = translated
      setCachedTranslation(locale, sourceText, translated)
      browserEntries.push({ text: sourceText, translation: translated })
    })
  }

  const networkIndexes = browserIndexes.filter(
    (index) => translations[index] === texts[index],
  )
  if (networkIndexes.length > 0) {
    const networkTexts = networkIndexes.map((index) => texts[index])
    const response = await fetch('/api/translate', {
      method: 'POST',
      headers: await buildTranslateHeaders(context),
      body: buildTranslateBody({ locale, texts: networkTexts }, context),
    })
    const networkTranslations = await readTranslations(response)

    networkIndexes.forEach((originalIndex, offset) => {
      const translated = networkTranslations[offset]
      const sourceText = texts[originalIndex]
      if (
        typeof translated !== 'string' ||
        !isUsableTranslation(sourceText, translated, locale)
      )
        return

      translations[originalIndex] = translated
      setCachedTranslation(locale, sourceText, translated)
    })
  }

  await persistBrowserTranslations(locale, browserEntries, context)
  return translations
}
