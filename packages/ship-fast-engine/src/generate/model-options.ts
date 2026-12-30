import { getProvider, supportsReasoningEffort } from '../model-list.ts'

/**
 * Build provider-appropriate model options. Not all providers support the same
 * parameters — e.g. Cerebras rejects `citation_options` with a 400. This helper
 * only includes options the provider accepts.
 */
export function buildModelOptions(
  modelId: string,
  maxTokens?: number,
  temperature?: number,
  useProviderSamplingDefaults = false,
): Record<string, unknown> {
  const provider = getProvider(modelId)
  const isReasoning = supportsReasoningEffort(modelId)
  const opts: Record<string, unknown> = useProviderSamplingDefaults
    ? {}
    : { top_p: 1 }
  if (maxTokens && maxTokens > 0) {
    opts.max_tokens = maxTokens
  }
  if (
    (provider === 'gemini' || /gemini/i.test(modelId)) &&
    typeof temperature === 'number' &&
    Number.isFinite(temperature) &&
    temperature >= 0 &&
    temperature <= 2
  ) {
    opts.temperature = temperature
  }
  // reasoning_effort is only for gpt-oss reasoning models. On OpenRouter the
  // adapter pins the OpenRouter-native `reasoning.effort` instead — sending
  // both forms makes OpenRouter reject the request with a 400 conflict.
  if (isReasoning && provider !== 'openrouter') {
    opts.reasoning_effort = 'low'
  }
  // include_reasoning is only valid for reasoning models; Cerebras rejects it
  // with 400. OpenRouter routes through Groq and accepts it, but rejects
  // citation_options, so that option is never sent. The direct-Groq branch was
  // removed 2026-08-30 when Groq became reachable only via OpenRouter.
  if (provider === 'openrouter') {
    if (isReasoning) opts.include_reasoning = false
    // Force routing to Groq for gpt-oss models — OpenRouter may otherwise route
    // to Cerebras, which doesn't support prompt caching. Groq caches gpt-oss
    // prompts automatically after the first call, giving ~42% cost reduction
    // and ~2x latency improvement on cache hits.
    // Do NOT force Groq for non-gpt-oss models (e.g. Gemini) — Groq can't serve
    // them. Gemini has its own implicit prompt caching on Google's backend.
    if (modelId.includes('gpt-oss')) {
      opts.provider = { order: ['groq'], allow_fallbacks: true }
    }
  }
  return opts
}

/**
 * Harmony prefill that forces the model to skip the analysis (reasoning)
 * channel and output directly into the final channel. gpt-oss models use
 * OpenAI's harmony response format where reasoning goes to an `analysis`
 * channel and the answer goes to a `final` channel. By prefilling the
 * assistant message with a completed (empty) analysis channel and the
 * start of the final channel, the model is forced to continue in the
 * final channel — producing ZERO reasoning tokens.
 *
 * This works on Groq because Groq passes the assistant prefill through to
 * the model's harmony renderer. Measured: 0 reasoning tokens vs 17 without.
 *
 * Only applies to gpt-oss models (the only ones using harmony format).
 */
const HARMONY_NO_THINK_PREFILL =
  '<|start|>assistant<|channel|>analysis<|message|><|end|><|start|>assistant<|channel|>final<|message|>'

export function buildMessages(
  modelId: string,
  user: string,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const msgs: Array<{ role: 'user' | 'assistant'; content: string }> = [
    { role: 'user', content: user },
  ]
  if (supportsReasoningEffort(modelId) && getProvider(modelId) !== 'nvidia') {
    msgs.push({ role: 'assistant', content: HARMONY_NO_THINK_PREFILL })
  }
  return msgs
}
