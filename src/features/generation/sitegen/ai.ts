import type { ProviderUsage } from './usage.ts'

export interface AiResult {
  text: string
  sec: number
  usage?: ProviderUsage
  /** provider finish reason — 'length' means the token cap cut the output */
  finishReason?: string
}

export const MODEL = 'deepseek/deepseek-v4.1-flash-1017-fast'
// Vercel AI Gateway, Baseten endpoint: 636–662 tok/s (llm-tps-benchmark, 2026-11-08),
// the speed of the Ultrafast variant at a quarter of its price.
// Last-resort writer when a call fails for good (a delisted model killed 100%
// of generation on 2026-11-09, PR #534): plain 1017, any provider. The team's
// gateway allowlist (2026-11-10) admits only the 1017 family, so a fallback to
// another model would itself answer 403. One rung, then a friendly throw.
export const FALLBACK_MODEL = 'deepseek/deepseek-v4.1-flash-1017'
// fastest measured endpoint per model; other models keep the gateway's routing
const PROVIDER_ORDER: Record<string, string[]> = {
  [MODEL]: ['baseten'],
}
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions'
// read per call: a module-load snapshot misses keys set after import
const gatewayKey = () => process.env.AI_GATEWAY_API_KEY

interface CallOpts {
  maxTokens?: number
  schema?: object
  reasoning?: { enabled?: boolean; effort?: 'low' | 'medium' | 'high' }
  /**
   * Called with EVERY response's usage — including the regeneration and
   * repair call sites that previously discarded it. Any LLM call in the
   * generation must go through here, or its tokens never reach cost reporting.
   */
  onUsage?: (usage: ProviderUsage | undefined) => void
  /** aborts the in-flight request and any pending retry */
  signal?: AbortSignal
  /** Gateway model id; defaults to MODEL */
  model?: string
}

// Retryable upstream errors: 5xx, and 429 ("temporarily rate-limited
// upstream" — it killed 99 of 552 loop generations on 2026-10-16). Bounded:
// the old 5xx retry recursed with no limit.
const RETRY_DELAYS_MS = [2_000, 6_000, 15_000]
const retryable = (code: string) => code === '429' || code.startsWith('5')
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

export class AI {
  async call(
    system: string,
    user: string,
    {
      maxTokens = 8000,
      schema,
      reasoning,
      onUsage,
      signal,
      model = MODEL,
    }: CallOpts = {},
  ): Promise<AiResult> {
    const t0 = Date.now()
    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      // reasoning off by default: thinking tokens cost seconds on a 20 s budget
      reasoning: reasoning ?? { enabled: false },
    }
    const route = (m: string) => {
      body.model = m
      if (PROVIDER_ORDER[m])
        body.providerOptions = { gateway: { order: PROVIDER_ORDER[m] } }
      else delete body.providerOptions
    }
    route(model)
    let fellBack = false
    if (schema)
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'spec', strict: true, schema },
      }
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(GATEWAY_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${gatewayKey()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal,
      })
      const j = (await res.json()) as {
        choices?: { message: { content: string }; finish_reason?: string }[]
        error?: unknown
        usage?: AiResult['usage']
      }
      if (j.error) {
        const code = String(
          (j.error as { code?: number }).code ?? res.status ?? '',
        )
        if (retryable(code) && attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt], signal)
          continue
        }
        console.warn(
          `    [ai] ${model} ${code} ${JSON.stringify(j.error).slice(0, 200)}`,
        )
        if (!fellBack && model !== FALLBACK_MODEL) {
          model = FALLBACK_MODEL
          route(model)
          fellBack = true
          attempt = -1
          continue
        }
        // reaches the user verbatim (failure card, Slack, dead letters):
        // never model ids, provider URLs or status codes
        throw new Error(
          code === '401' || code === '402' || code === '403'
            ? 'We could not reach the model that writes your site. Please try again later.'
            : 'Something went wrong while building your site. Please try again.',
        )
      }
      // usage is reported before the caller inspects the text, so a caller
      // that throws on malformed output still has its spend accounted for
      onUsage?.(j.usage)
      return {
        text: j.choices![0].message.content,
        sec: +((Date.now() - t0) / 1000).toFixed(1),
        usage: j.usage,
        finishReason: j.choices![0].finish_reason,
      }
    }
  }
}
