import { afterEach, describe, expect, mock, test } from 'bun:test'

process.env.AI_GATEWAY_API_KEY = 'test-gateway'
const { AI, MODEL, FALLBACK_MODEL } = await import('./ai.ts')

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const ok = (content: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 2 },
    }),
  )
const limited = () =>
  new Response(
    JSON.stringify({ error: { message: 'rate limited', code: 429 } }),
    {
      status: 429,
    },
  )

const stub = (...responses: (() => Response)[]) => {
  const calls: {
    url: string
    headers: Record<string, string>
    body: Record<string, unknown>
  }[] = []
  globalThis.fetch = mock(async (url: string, init: RequestInit) => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    })
    return responses[calls.length - 1]()
  }) as unknown as typeof fetch
  return calls
}

describe('gateway routing', () => {
  test('default model goes to the gateway, Baseten first, reasoning off', async () => {
    const calls = stub(() => ok('<html>'))
    const r = await new AI().call('s', 'u')
    expect(r.text).toBe('<html>')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(
      'https://ai-gateway.vercel.sh/v1/chat/completions',
    )
    expect(calls[0].headers.Authorization).toBe('Bearer test-gateway')
    expect(calls[0].body.model).toBe(MODEL)
    expect(MODEL).toBe('deepseek/deepseek-v4.1-flash-1017-fast')
    expect(calls[0].body.providerOptions).toEqual({
      gateway: { order: ['baseten'] },
    })
    expect(calls[0].body.reasoning).toEqual({ enabled: false })
  })

  test('a caller-supplied reasoning setting is passed through', async () => {
    const calls = stub(() => ok('x'))
    await new AI().call('s', 'u', { reasoning: { effort: 'low' } })
    expect(calls[0].body.reasoning).toEqual({ effort: 'low' })
  })

  test('a rate-limited call retries on the gateway', async () => {
    const calls = stub(limited, () => ok('second try'))
    const r = await new AI().call('s', 'u')
    expect(r.text).toBe('second try')
    expect(calls.map((c) => c.url.includes('ai-gateway'))).toEqual([true, true])
  }, 10_000)

  test('a dead model falls back once to plain 1017 on any provider, then fails friendly', async () => {
    const gone = () =>
      new Response(
        JSON.stringify({ error: { message: 'model not found', code: 404 } }),
        { status: 404 },
      )
    const calls = stub(gone, () => ok('fallback'))
    const r = await new AI().call('s', 'u')
    expect(r.text).toBe('fallback')
    expect(calls[1].body.model).toBe(FALLBACK_MODEL)
    expect(FALLBACK_MODEL).toBe('deepseek/deepseek-v4.1-flash-1017')
    expect(calls[1].body.providerOptions).toBeUndefined()
    stub(gone, gone)
    const err = await new AI().call('s', 'u').catch((e: Error) => e.message)
    expect(err).toBe(
      'Something went wrong while building your site. Please try again.',
    )
  })

  test('other models use the same gateway endpoint', async () => {
    const calls = stub(() => ok('gemini'))
    await new AI().call('s', 'u', { model: 'google/gemini-3.1-flash-lite' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain('ai-gateway.vercel.sh')
    expect(calls[0].body.model).toBe('google/gemini-3.1-flash-lite')
  })
})
