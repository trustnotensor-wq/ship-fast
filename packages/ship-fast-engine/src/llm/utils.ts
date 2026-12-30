export function trimInlineAiText(s: string | null | undefined): string {
  let t = String(s || '').trim()
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    t = t.slice(1, -1).trim()
  }
  if (t.startsWith('```')) {
    t = t
      .replace(/^```[a-z]*\n?/i, '')
      .replace(/```\s*$/i, '')
      .trim()
  }
  return t
}

export function trimInlineAiHtmlFragment(s: string) {
  let t = String(s || '').trim()
  if (t.startsWith('```')) {
    t = t
      .replace(/^```[a-z]*\n?/i, '')
      .replace(/```\s*$/i, '')
      .trim()
  }
  const first = t.indexOf('<')
  if (first > 0) t = t.slice(first)
  t = t.replace(/\n?```\s*$/i, '').trim()
  return t
}

export function compactStyleFragmentHtml(html: string) {
  return String(html || '').replace(
    /data:image\/[a-z0-9+.@-]+;base64,[A-Za-z0-9+/=\s]{800,}/gi,
    'data:image/png;base64,[embedded image omitted]',
  )
}

// Strip "thinking" / reasoning blocks that some Groq-hosted models leak into
// the response when reasoning isn't fully hidden:
//   <think>…</think>                   — Qwen 3 chat template default
//   <think>…</redacted_thinking>       — earlier Anthropic-style leak we hit
//   <thinking>…</thinking>              — alt format some models emit
//   <|thinking|>…<|/thinking|>          — provider-specific channel markers
// Each gets a separate regex so a missing closing tag in one format doesn't
// swallow the rest of the response.
export function stripGroqReasoningLeak(text: string) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*?<\/redacted_thinking>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\|thinking\|>[\s\S]*?<\|\/thinking\|>/gi, '')
    .trimStart()
}

export function stripFences(html: string) {
  let content = html
  const first = content.indexOf('<')
  if (first > 0) content = content.slice(first)
  return content.replace(/\n?```\s*$/, '').trim()
}

const PRICING: Record<string, { in: number; out: number; cacheRead?: number }> =
  {
    // OpenRouter list prices, USD / million tokens.
    // The two models this app actually generates with were re-verified live
    // against GET https://openrouter.ai/api/v1/models on 2026-10-05: they were
    // previously missing or wrong, so every locally-priced call silently used
    // the default rate below — which was ~12x too high for Mercury-2.5.
    // Cache read = 0.1x input for Gemini (OpenRouter docs).
    'openrouter/google/gemini-3.1-flash-lite': {
      in: 0.25,
      out: 1.5,
      cacheRead: 0.025,
    },
    'openrouter/google/gemini-3.5-flash-lite': {
      in: 0.3,
      out: 2.5,
      cacheRead: 0.03,
    },
    'openrouter/google/gemini-3.5-flash': {
      in: 1.5,
      out: 9,
      cacheRead: 0.15,
    },
    'openrouter/google/gemini-3.6-flash': {
      in: 0.75,
      out: 3.75,
      cacheRead: 0.075,
    },
    'openrouter/google/gemini-3.7-flash': {
      in: 0.375,
      out: 1.875,
      cacheRead: 0.0375,
    },
    // Vercel AI Gateway, Baseten endpoint (GET /v1/models/<id>/endpoints, 2026-11-09)
    'deepseek/deepseek-v4.1-flash-1017-fast': {
      in: 0.6,
      out: 2.4,
      cacheRead: 0.014,
    },
    // both the bare and `openrouter/`-prefixed ids reach this model in code
    'openrouter/gpt-oss-120b': { in: 0.037, out: 0.17 },
    'openai/gpt-oss-120b': { in: 0.037, out: 0.17 },
    'llama3-70b-8192': { in: 0.59, out: 0.79 },
    'llama3-8b-8192': { in: 0.05, out: 0.08 },
    'llama-3.1-70b-versatile': { in: 0.59, out: 0.79 },
    'llama-3.1-8b-instant': { in: 0.05, out: 0.08 },
    default: { in: 0.5, out: 1.0 },
  }

/** Returns a cost only where Ship Fast has an explicit model-rate record. */
export function calculateKnownModelCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
) {
  if (!PRICING[model]) return undefined
  return calculateCost(model, inputTokens, outputTokens, cachedInputTokens)
}

export function calculateCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
) {
  const p = PRICING[model] || PRICING.default
  const freshInputTokens = Math.max(0, inputTokens - cachedInputTokens)
  const cacheReadPrice = p.cacheRead ?? p.in * 0.1 // default 90% discount
  const cost =
    (freshInputTokens / 1_000_000) * p.in +
    (cachedInputTokens / 1_000_000) * cacheReadPrice +
    (outputTokens / 1_000_000) * p.out
  return cost
}

export function formatTps(result: {
  outputTokens?: number
  inputTokens?: number
  tps?: number
  model?: string
}) {
  const ot = result.outputTokens ?? 0
  const pt = result.inputTokens ?? 0
  const tps = result.tps ?? 0
  const model = result.model ?? ''

  let costStr = ''
  if (model && (ot > 0 || pt > 0)) {
    const cost = calculateCost(model, pt, ot)
    costStr = ` | $${cost.toFixed(4)}`
  }

  if (tps > 0 && ot > 0) {
    return `${tps} tps (${ot} out, ${pt} in)${costStr}`
  }
  if (ot > 0) {
    return `${ot} out, ${pt} in${costStr}`
  }
  return ''
}
