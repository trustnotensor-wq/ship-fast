import { afterEach, expect, test } from 'bun:test'

import { createLocaleTranslateModel } from './translate-response'

const realFetch = globalThis.fetch
const originalKey = process.env.SARVAM_API_KEY

afterEach(() => {
  globalThis.fetch = realFetch
  process.env.SARVAM_API_KEY = originalKey
})

test('a request timeout keeps the Sarvam translations already received', async () => {
  process.env.SARVAM_API_KEY = 'test-key'
  const controller = new AbortController()
  // 8 strings fill the first pack and translate; "Slow" travels alone and
  // never answers before the request deadline fires.
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { input } = JSON.parse(String(init?.body)) as { input: string }
    if (input === 'Slow') {
      return await new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      )
    }
    setTimeout(() => controller.abort(), 0)
    return Response.json({
      translated_text: input
        .split('\n')
        .map(() => 'मेनू')
        .join('\n'),
    })
  }) as typeof fetch

  let fallbackCalls = 0
  const model = createLocaleTranslateModel('hi', async () => {
    fallbackCalls += 1
    return '[]'
  })
  const texts = [
    'Menu',
    ...Array.from({ length: 7 }, (_, i) => `Item ${i}`),
    'Slow',
  ]
  const raw = await model(
    'system',
    `Translate this JSON array of UI strings:\n${JSON.stringify(texts)}`,
    controller.signal,
  )
  const translations = JSON.parse(raw) as string[]
  expect(translations.slice(0, 8)).toEqual(Array(8).fill('मेनू'))
  expect(translations[8]).toBe('Slow')
  expect(fallbackCalls).toBe(0)
})

test('a failing fallback model keeps the Sarvam translations', async () => {
  process.env.SARVAM_API_KEY = 'test-key'
  // "Pexels" comes back unchanged, so it is routed to the fallback model.
  globalThis.fetch = (async () =>
    Response.json({ translated_text: 'फोटो\nPexels' })) as typeof fetch
  const model = createLocaleTranslateModel('hi', async () => {
    throw new Error('fallback timed out')
  })
  const raw = await model(
    'system',
    `Translate this JSON array of UI strings:\n${JSON.stringify(['Photo', 'Pexels'])}`,
    new AbortController().signal,
  )
  expect(JSON.parse(raw)).toEqual(['फोटो', 'Pexels'])
})
