import { describe, expect, mock, test } from 'bun:test'

import { mergeLanguageCatalog } from '../language-catalog'

// Stub the Jev judge with a fixed language distribution per test.
let distribution: Record<string, number> = {}
void mock.module('@ship-fast/engine/sitegen/tsafe.ts', () => {
  const top = () =>
    Object.entries(distribution).sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  return {
    judge: async () => ({
      answers: { language: {}, coherent: {}, complete: {} },
    }),
    choice: () => ({}),
    noul: () => ({}),
    pick: () => top()[0],
    conf: () => top()[1],
    prob: () => 1,
    probs: () => distribution,
  }
})

const { classifyPromptLanguage } = await import('./prompt-language-classifier')
const catalog = mergeLanguageCatalog([])

describe('classifyPromptLanguage — script evidence', () => {
  test('Devanagari prompt: mass on Latin variants no longer pushes Hindi under the resolution threshold', async () => {
    distribution = { hi: 0.65, hinglish: 0.21, 'hi-latn': 0.14 }
    const result = await classifyPromptLanguage({
      prompt: 'लखनऊ में चाय की टपरी, मेनू और व्हाट्सएप',
      catalog,
    })
    expect(result?.code).toBe('hi')
    expect(result?.confidence).toBeGreaterThanOrEqual(0.75)
    expect(result?.candidates.map((c) => c.code)).not.toContain('hinglish')
  })

  test('Nepali vs Hindi is still the classifier’s call', async () => {
    distribution = { ne: 0.68, hi: 0.15, 'ne-latn': 0.12, en: 0.05 }
    const result = await classifyPromptLanguage({
      prompt: 'पोखरामा बेकरी',
      catalog,
    })
    expect(result?.code).toBe('ne')
  })

  test('a confident explicit English directive in Devanagari is kept', async () => {
    distribution = { en: 0.9, hi: 0.1 }
    const result = await classifyPromptLanguage({
      prompt: 'जयपुर की मिठाई की दुकान, वेबसाइट अंग्रेज़ी में बनाओ',
      catalog,
    })
    expect(result?.code).toBe('en')
  })

  test('Latin prompts are untouched', async () => {
    distribution = { en: 0.32, 'ne-latn': 0.31, ne: 0.18 }
    const result = await classifyPromptLanguage({
      prompt: 'chiya and momo shop in thamel kathmandu',
      catalog,
    })
    expect(result?.code).toBe('en')
    expect(result?.confidence).toBeCloseTo(0.32)
  })
})
