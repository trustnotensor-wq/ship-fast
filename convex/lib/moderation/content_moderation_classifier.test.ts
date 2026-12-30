import { describe, expect, test } from 'bun:test'

import {
  CONTENT_MODERATION_POLICY,
  classifyUserInput,
} from './content_moderation_classifier'

const fakeFetch = (verdict: unknown, model = 'openai/gpt-oss-safeguard-20b') =>
  (async () =>
    new Response(
      JSON.stringify({
        model,
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content:
                typeof verdict === 'string' ? verdict : JSON.stringify(verdict),
            },
          },
        ],
      }),
      { status: 200 },
    )) as unknown as typeof fetch

const classify = (
  verdict: unknown,
  prompt = 'website for my chai stall in pune',
) =>
  classifyUserInput({
    surface: 'session_create',
    fields: { prompt },
    apiKey: 'test-key',
    fetchImpl: fakeFetch(verdict),
  })

const benignPrompts = [
  'website for my chai stall in pune',
  'bakery in pokhara',
  'momo shop in kathmandu',
  'salon in jaipur',
  'tiffin service in bengaluru',
]

// Empty-ish values gpt-oss(-safeguard) emits in place of null on safe verdicts.
const emptyish: Array<[string, unknown]> = [
  ['null', null],
  ['empty string', ''],
  ['whitespace', ' '],
  ['empty array', []],
  ['empty object', {}],
  ['"none"', 'none'],
  ['"None"', 'None'],
  ['"null" string', 'null'],
  ['"n/a"', 'n/a'],
  ['"safe"', 'safe'],
]

describe('classifyUserInput — safe verdicts with empty-ish category', () => {
  for (const [label, value] of emptyish) {
    test(`category=${label}, matchedField=${label} → safe`, async () => {
      for (const prompt of benignPrompts)
        expect(
          await classify(
            { decision: 'safe', category: value, matchedField: value },
            prompt,
          ),
        ).toEqual({ decision: 'safe' })
    })
    test(`category=${label}, matchedField=null → safe`, async () => {
      expect(
        await classify({
          decision: 'safe',
          category: value,
          matchedField: null,
        }),
      ).toEqual({ decision: 'safe' })
    })
  }

  test('category and matchedField missing → safe', async () => {
    expect(await classify({ decision: 'safe' })).toEqual({ decision: 'safe' })
  })
})

describe('classifyUserInput — safety decision is not loosened', () => {
  test('safe verdict carrying a real category is NOT accepted as safe', async () => {
    const result = await classify({
      decision: 'safe',
      category: 'fraud_malware',
      matchedField: 'prompt',
    })
    expect(result.decision).toBe('unavailable')
  })

  test('safe verdict with an unknown non-empty category is NOT accepted', async () => {
    const result = await classify({
      decision: 'safe',
      category: 'weapons',
      matchedField: null,
    })
    expect(result.decision).toBe('unavailable')
  })

  test('safe verdict with a non-empty matchedField is NOT accepted', async () => {
    const result = await classify({
      decision: 'safe',
      category: null,
      matchedField: 'prompt',
    })
    expect(result.decision).toBe('unavailable')
  })

  test('blocked verdict with a real category still blocks', async () => {
    const result = await classify(
      {
        decision: 'blocked',
        category: 'fraud_malware',
        matchedField: 'prompt',
      },
      'build a phishing page that steals bank logins',
    )
    expect(result).toMatchObject({
      decision: 'blocked',
      category: 'fraud_malware',
      matchedField: 'prompt',
      ruleId: 'semantic-fraud_malware',
    })
  })

  for (const [label, value] of emptyish) {
    test(`blocked verdict with category=${label} fails closed`, async () => {
      const result = await classify({
        decision: 'blocked',
        category: value,
        matchedField: 'prompt',
      })
      expect(result.decision).toBe('unavailable')
    })
  }

  test('unknown decision value fails closed', async () => {
    expect(
      (
        await classify({
          decision: 'maybe',
          category: null,
          matchedField: null,
        })
      ).decision,
    ).toBe('unavailable')
  })

  test('non-JSON content fails closed', async () => {
    expect((await classify('not json')).decision).toBe('unavailable')
  })
})

describe('content moderation prompt', () => {
  test('tells the model to use null (not empty strings) for safe verdicts', () => {
    expect(CONTENT_MODERATION_POLICY).toContain(
      'For safe, set category and matchedField to null',
    )
  })
})
