// Persistent translation cache backed by IndexedDB with an in-memory L1.
// Reads promote persistent hits into memory; persistence failures never block
// preview translation.

import { clear, createStore, del, get, set } from 'idb-keyval'

const translationStore = createStore('sf-translation', 'cache')
const memoryTranslationCache = new Map<string, string>()

export const translationCacheKey = (locale: string, text: string): string =>
  `${locale.trim().toLowerCase()}\n${text.trim()}`

export const getCachedTranslation = async (
  locale: string,
  text: string,
): Promise<string | null> => {
  const key = translationCacheKey(locale, text)
  const memoryValue = memoryTranslationCache.get(key)
  if (memoryValue !== undefined) {
    if (memoryValue.trim()) return memoryValue
    memoryTranslationCache.delete(key)
  }
  if (typeof window === 'undefined') return null
  try {
    const stored = (await get<string>(key, translationStore)) ?? null
    if (typeof stored === 'string' && stored.trim()) {
      memoryTranslationCache.set(key, stored)
      return stored
    }
    if (stored !== null && stored !== undefined) {
      await del(key, translationStore).catch(() => undefined)
    }
  } catch {
    return null
  }
  return null
}

export const setCachedTranslation = (
  locale: string,
  text: string,
  translation: string,
): void => {
  const key = translationCacheKey(locale, text)
  memoryTranslationCache.set(key, translation)
  if (typeof window === 'undefined') return
  try {
    void set(key, translation, translationStore).catch(() => undefined)
  } catch {
    // IndexedDB unavailable; memory cache remains usable.
  }
}

export const clearTranslationCache = async (): Promise<void> => {
  memoryTranslationCache.clear()
  if (typeof window === 'undefined') return
  try {
    await clear(translationStore).catch(() => undefined)
  } catch {
    // IndexedDB unavailable; memory cache is already clear.
  }
}
