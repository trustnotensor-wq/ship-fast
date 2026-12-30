import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import {
  matchSourceTerminalPunctuation,
  packSarvamInputs,
  translateWithSarvam,
} from './sarvam-translation'

type SarvamBody = {
  input: string
  source_language_code: string
  target_language_code: string
  model: string
  mode: string
  output_script?: string
}

const realFetch = globalThis.fetch
const originalKey = process.env.SARVAM_API_KEY
let requests: SarvamBody[] = []

const mockSarvam = (
  respond: (body: SarvamBody, call: number) => Response | string,
) => {
  requests = []
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as SarvamBody
    requests.push(body)
    const result = respond(body, requests.length)
    return typeof result === 'string'
      ? Response.json({ translated_text: result })
      : result
  }) as typeof fetch
}

// Deterministic fake translator: one Devanagari word per input line.
const devanagariLines = (input: string) =>
  input
    .split('\n')
    .map((_line, index) => `अनुवाद${index}`)
    .join('\n')

beforeEach(() => {
  process.env.SARVAM_API_KEY = 'test-key'
})

afterEach(() => {
  globalThis.fetch = realFetch
  process.env.SARVAM_API_KEY = originalKey
})

describe('translateWithSarvam request shape', () => {
  test('Nepali uses sarvam-translate with an explicit source (auto is rejected)', async () => {
    mockSarvam((body) => devanagariLines(body.input))
    const result = await translateWithSarvam(
      ['Your Selection'],
      'ne',
      new AbortController().signal,
    )
    expect(result.failedIndexes).toEqual([])
    expect(requests[0]).toMatchObject({
      model: 'sarvam-translate:v1',
      source_language_code: 'en-IN',
      target_language_code: 'ne-IN',
      mode: 'formal',
    })
  })

  test('native Hindi translates (sarvam-translate) instead of colloquial transliteration', async () => {
    mockSarvam((body) => devanagariLines(body.input))
    await translateWithSarvam(
      ['Explore Collection'],
      'hi',
      new AbortController().signal,
    )
    expect(requests[0].model).toBe('sarvam-translate:v1')
    expect(requests[0].mode).toBe('formal')
    expect(requests[0].output_script).toBeUndefined()
  })

  test('Hinglish keeps Mayura code-mixed roman output', async () => {
    mockSarvam(() => 'aapka selection')
    await translateWithSarvam(
      ['Your Selection'],
      'hinglish',
      new AbortController().signal,
    )
    expect(requests[0]).toMatchObject({
      model: 'mayura:v1',
      source_language_code: 'auto',
      mode: 'code-mixed',
      output_script: 'roman',
    })
  })
})

describe('translateWithSarvam batching', () => {
  test('packs many strings into few newline-joined requests', async () => {
    mockSarvam((body) => devanagariLines(body.input))
    const texts = Array.from({ length: 20 }, (_, index) => `Item ${index}`)
    const result = await translateWithSarvam(
      texts,
      'hi',
      new AbortController().signal,
    )
    expect(result.failedIndexes).toEqual([])
    expect(requests.length).toBe(3)
    expect(requests[0].input.split('\n')).toEqual(texts.slice(0, 8))
    expect(result.translations[9]).toBe('अनुवाद1')
  })

  test('a pack whose line count drifts is bisected, never misaligned', async () => {
    mockSarvam((body) =>
      body.input.includes('\n')
        ? 'अनुवाद-जुड़ा' // merged everything into one line
        : `अनुवाद(${body.input})`,
    )
    const texts = ['The', 'Floury', 'Bakery']
    const result = await translateWithSarvam(
      texts,
      'hi',
      new AbortController().signal,
    )
    expect(result.translations).toEqual([
      'अनुवाद(The)',
      'अनुवाद(Floury)',
      'अनुवाद(Bakery)',
    ])
  })

  test('retries a rate-limited request', async () => {
    mockSarvam((body, call) =>
      call === 1
        ? Response.json(
            { error: { code: 'rate_limit_exceeded_error' } },
            { status: 429 },
          )
        : devanagariLines(body.input),
    )
    const result = await translateWithSarvam(
      ['Menu'],
      'hi',
      new AbortController().signal,
    )
    expect(result.failedIndexes).toEqual([])
    expect(requests.length).toBe(2)
  })

  test('unchanged or wrong-script lines fail individually for the fallback model', async () => {
    mockSarvam(() => 'Pexels\nफोटो')
    const result = await translateWithSarvam(
      ['Pexels', 'Photo'],
      'hi',
      new AbortController().signal,
    )
    expect(result.failedIndexes).toEqual([0])
    expect(result.translations).toEqual(['Pexels', 'फोटो'])
  })
})

describe('packSarvamInputs', () => {
  test('keeps multi-line and oversized strings out of shared packs', () => {
    const { packs, oversized } = packSarvamInputs(
      ['a', 'b\nc', 'd', 'x'.repeat(30)],
      20,
    )
    expect(oversized).toEqual([3])
    expect(packs.map((pack) => pack.indexes)).toEqual([[0], [1], [2]])
  })
})

describe('matchSourceTerminalPunctuation', () => {
  test('drops a danda / full stop Sarvam adds to unpunctuated labels', () => {
    expect(
      matchSourceTerminalPunctuation('Book a Table', 'टेबल बुक गर्नुहोस्।'),
    ).toBe('टेबल बुक गर्नुहोस्')
    expect(matchSourceTerminalPunctuation('Souvenirs', 'স্মারক.')).toBe('স্মারক')
  })

  test('keeps punctuation when the source sentence had it', () => {
    expect(matchSourceTerminalPunctuation('Visit us.', 'हमसे मिलें।')).toBe(
      'हमसे मिलें।',
    )
    expect(matchSourceTerminalPunctuation('Search items...', 'खोजें...')).toBe(
      'खोजें...',
    )
  })
})
