import { defineTable } from 'convex/server'
import { v } from 'convex/values'

export const translationTables = {
  // AI-generated custom languages created from the dashboard language picker.
  // When a user types a language not in the static KNOWN_LANGUAGES list, the
  // AI generates a native-script name + font family and stores it here so all
  // future users can find it via full-text search (Roman + native script).
  customLanguages: defineTable({
    // Stable slug used as the preferredLanguage code on sessions, e.g. "klingon".
    code: v.string(),
    // English / Roman display name, e.g. "Klingon".
    name: v.string(),
    // Native-script transcript shown beneath the name, e.g. "tlhIngan Hol".
    nativeName: v.string(),
    // Font stack for the script (AI picks from Noto families or Latin fallback).
    fontFamily: v.string(),
    // Extra search aliases (Roman variants, alternate spellings).
    keywords: v.array(v.string()),
    // Concatenation of name + nativeName + keywords — the search index field.
    searchText: v.string(),
    createdAt: v.number(),
  })
    .index('by_code', ['code'])
    .searchIndex('search_all', { searchField: 'searchText' }),

  translationCache: defineTable({
    cacheKey: v.string(),
    locale: v.string(),
    sourceText: v.string(),
    translation: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_cacheKey', ['cacheKey'])
    .index('by_locale', ['locale'])
    .index('by_sourceText', ['sourceText'])
    // Range-scan support for the TTL cleanup cron.
    .index('by_updatedAt', ['updatedAt']),

  translationCacheClaims: defineTable({
    cacheKey: v.string(),
    locale: v.string(),
    sourceText: v.string(),
    owner: v.string(),
    expiresAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_cacheKey', ['cacheKey']),

  sessionTranslationOverrides: defineTable({
    sessionId: v.id('sessions'),
    locale: v.string(),
    sourceText: v.string(),
    translation: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId_locale_sourceText', [
      'sessionId',
      'locale',
      'sourceText',
    ])
    .index('by_sessionId_locale', ['sessionId', 'locale'])
    .index('by_sessionId', ['sessionId']),
}
