import { describe, expect, it } from 'vite-plus/test'

import {
  filterLanguageOptionsByCandidates,
  LANGUAGE_OPTION_CANDIDATE_THRESHOLD,
  unverifiedLanguageForPrompt,
} from '@/features/home/hooks/usePromptLanguage'
import { mergeLanguageCatalog } from '@/features/localization/language-catalog'

const CATALOG: ReadonlyArray<readonly [string, string]> = [
  ['en', 'English'],
  ['hi', 'Hindi — हिंदी'],
  ['hinglish', 'Hinglish'],
  ['ta', 'Tamil — தமிழ்'],
  ['te', 'Telugu — తెలుగు'],
  ['kn', 'Kannada — ಕನ್ನಡ'],
  ['ml', 'Malayalam — മലയാളം'],
]

describe('filterLanguageOptionsByCandidates', () => {
  it('narrows the catalog to candidates at or above the threshold', () => {
    const candidates = [
      { code: 'en', probability: 0.82 },
      { code: 'hi', probability: 0.1 },
      { code: 'hinglish', probability: 0.05 },
      { code: 'ta', probability: 0.01 },
      { code: 'te', probability: 0.01 },
      { code: 'kn', probability: 0.005 },
      { code: 'ml', probability: 0.005 },
    ]

    const result = filterLanguageOptionsByCandidates(CATALOG, candidates, [
      'en',
    ])

    expect(result.map(([code]) => code)).toEqual(['en', 'hi'])
  })

  it('always keeps the given keepCodes even below the threshold', () => {
    const candidates = [
      { code: 'en', probability: 0.9 },
      { code: 'hi', probability: 0.01 },
      { code: 'hinglish', probability: 0.01 },
      { code: 'ta', probability: 0.01 },
      { code: 'te', probability: 0.01 },
      { code: 'kn', probability: 0.01 },
      { code: 'ml', probability: 0.02 },
    ]

    // Nothing but 'en' clears the floor, but the caller pins the detected
    // language and the currently selected one regardless.
    const result = filterLanguageOptionsByCandidates(CATALOG, candidates, [
      'ml',
      'ta',
    ])

    expect(result.map(([code]) => code).sort()).toEqual(['en', 'ml', 'ta'])
  })

  it('always keeps English available even when Jev rates it implausible', () => {
    const candidates = [
      { code: 'hi', probability: 0.95 },
      { code: 'en', probability: 0.01 },
      { code: 'hinglish', probability: 0.01 },
      { code: 'ta', probability: 0.01 },
      { code: 'te', probability: 0.01 },
      { code: 'kn', probability: 0.01 },
      { code: 'ml', probability: 0.01 },
    ]

    // Caller always pins 'en' alongside the detected language and the
    // current selection — a user writing in Hindi still needs one click
    // back to English.
    const result = filterLanguageOptionsByCandidates(CATALOG, candidates, [
      'hi',
      'en',
    ])

    expect(result.map(([code]) => code).sort()).toEqual(['en', 'hi'])
  })

  it('falls back to the full catalog when there is no distribution yet', () => {
    const result = filterLanguageOptionsByCandidates(CATALOG, undefined, ['en'])
    expect(result).toEqual(CATALOG)

    const emptyResult = filterLanguageOptionsByCandidates(CATALOG, [], ['en'])
    expect(emptyResult).toEqual(CATALOG)
  })

  it('falls back to the full catalog when filtering would leave one option or fewer', () => {
    const candidates = [{ code: 'en', probability: 0.99 }]

    const result = filterLanguageOptionsByCandidates(CATALOG, candidates, [])

    expect(result).toEqual(CATALOG)
  })

  it('treats the threshold boundary as inclusive', () => {
    const candidates = [
      { code: 'en', probability: 0.9 },
      { code: 'hi', probability: LANGUAGE_OPTION_CANDIDATE_THRESHOLD },
    ]

    const result = filterLanguageOptionsByCandidates(CATALOG, candidates, [])

    expect(result.map(([code]) => code)).toEqual(['en', 'hi'])
  })
})

describe('unverifiedLanguageForPrompt (picker before the verdict lands)', () => {
  const catalog = mergeLanguageCatalog([])
  const pick = (prompt: string, sticky?: string, stored?: string) =>
    unverifiedLanguageForPrompt(prompt, { sticky, stored }, catalog)

  it('lets the script settle it when only one language uses it', () => {
    // A stored Hindi pick must not label a Tamil prompt.
    expect(pick('சென்னையில் தோசை கடை', undefined, 'hi')).toBe('ta')
    // A stored Nepali pick must not label an English prompt.
    expect(pick('bakery in pokhara', undefined, 'ne')).toBe('en')
  })

  it('reports detecting (null) for a shared script, even with a same-script stored pick', () => {
    // The capture bug: a Nepali pick left over from an earlier prompt labelled
    // a Hindi prompt "Nepali" and a Marathi one "Hindi" until the verdict came.
    expect(pick('जयपुर में कुल्फी', undefined, 'ne')).toBeNull()
    expect(pick('पुण्यात मिसळ', undefined, 'hi')).toBeNull()
    expect(pick('पुण्यात मिसळ', undefined, 'en')).toBeNull()
  })

  it('keeps the verdict for this prompt while the next one is in flight', () => {
    expect(pick('पुण्यात मिसळ पाव', 'mr', 'hi')).toBe('mr')
    // …but not once the text switched script.
    expect(pick('bakery in pokhara', 'ne')).toBe('en')
  })

  it('keeps a Latin-script stored pick for Latin text', () => {
    expect(pick('boulangerie à Lyon', undefined, 'fr')).toBe('fr')
  })
})
