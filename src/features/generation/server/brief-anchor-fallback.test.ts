import { afterEach, expect, test } from 'bun:test'

import {
  BRIEF_ANCHOR_MODEL,
  LATIN_BRIEF_ANCHOR_MODEL,
  resolveBriefAnchor,
} from './brief-anchor'

process.env.AI_GATEWAY_API_KEY = 'test-gateway'
const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

test('a stalled fast anchor is hedged by the reliable model', async () => {
  const models: string[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    models.push(body.model)
    if (body.model === LATIN_BRIEF_ANCHOR_MODEL)
      // stall until the leash aborts the call
      return new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        ),
      )
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                subject: 'momo restaurant',
                offerings: ['momo'],
                placeAsWritten: ['thamel'],
                place: 'Thamel, Kathmandu',
                countryCode: 'NP',
                currencyCode: 'NPR',
                photoQuery: 'momo dumplings',
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
    )
  }) as unknown as typeof fetch
  const started = performance.now()
  const anchor = await resolveBriefAnchor('fallback momo shop in thamel', {
    mercuryModel: 'deepseek/deepseek-v4.1-flash-1017-fast',
  })
  const ms = performance.now() - started
  expect(anchor?.currencyCode).toBe('NPR')
  expect(models).toEqual([LATIN_BRIEF_ANCHOR_MODEL, BRIEF_ANCHOR_MODEL])
  expect(ms).toBeLessThan(1_500)
}, 10_000)

test('a fast answer never starts the reliable model', async () => {
  const models: string[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    models.push(JSON.parse(String(init.body)).model)
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                subject: 'bakery',
                offerings: ['bread'],
                placeAsWritten: [],
                place: null,
                countryCode: null,
                currencyCode: null,
                photoQuery: 'bakery bread',
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
    )
  }) as unknown as typeof fetch
  const anchor = await resolveBriefAnchor('quick hedge bakery brief', {
    mercuryModel: 'deepseek/deepseek-v4.1-flash-1017-fast',
  })
  await new Promise((r) => setTimeout(r, 1_000))
  expect(anchor?.subject).toBe('bakery')
  expect(models).toEqual([LATIN_BRIEF_ANCHOR_MODEL])
})
