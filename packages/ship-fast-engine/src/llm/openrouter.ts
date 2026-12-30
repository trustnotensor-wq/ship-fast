/**
 * openrouter.ts — OpenRouter adapter for @tanstack/ai.
 *
 * OpenRouter exposes an OpenAI-compatible Chat Completions endpoint at
 * https://openrouter.ai/api/v1. We drive it with the OpenAI SDK via a
 * baseURL override — the same pattern as @tanstack/ai-groq and cerebras.ts.
 *
 * OpenRouter routes gpt-oss-120b through Groq's backend, providing the same
 * 50% cache-read discount ($0.075/M vs $0.15/M) while consistently hitting
 * the prompt cache. Benchmark: bun scripts/bench/bench-openrouter-prewarm.mjs
 *
 * A fixed session_id is sent via the x-session-id header on every request
 * so OpenRouter's sticky routing pins all calls (prewarm + real) to the
 * same provider endpoint, ensuring prompt cache hits.
 */
import OpenAI from 'openai'
import { OpenAIBaseChatCompletionsTextAdapter } from '@tanstack/openai-base'
import type { Modality, TextOptions } from '@tanstack/ai'
import { OPENROUTER_API_KEYS, OPENROUTER_HOST } from '../config.ts'

/**
 * OpenRouter accepts a `reasoning` request field on top of the OpenAI chat
 * schema. Ship Fast pins effort to `minimal` on every call: the proven
 * 2026-06-18 playground ran Gemini with `thinkingBudget: 0`, and a reasoning
 * burst (120s+, 30k thinking tokens observed on gemini-3.7-flash) breaks the
 * ≤10s generation contract. `minimal` is a no-op on non-reasoning models and
 * models whose endpoint mandates reasoning keep a minimal budget.
 */
type OpenRouterChatParams =
  OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming & {
    reasoning?: { effort: 'minimal' | 'low' | 'medium' | 'high' }
  }

const OPENROUTER_BASE_URL = `${OPENROUTER_HOST}/v1`

/**
 * Fixed session_id for OpenRouter sticky routing. Ensures the prewarm call
 * and all real generation calls land on the same provider endpoint, so the
 * prompt cache written by prewarm is read by every subsequent call.
 * Keep under 256 chars (OpenRouter limit).
 */
export const OPENROUTER_SESSION_ID = 'ship-fast-engine-v1'

let nextKeyIndex = 0

export const resetOpenRouterKeyRotationForTest = (): void => {
  nextKeyIndex = 0
}

function getOpenRouterApiKeyFromEnv(): string {
  const keys = OPENROUTER_API_KEYS
  const key = keys[nextKeyIndex % keys.length]
  nextKeyIndex += 1
  if (!key) {
    throw new Error(
      'OPENROUTER_API_KEY is not set. Get one at https://openrouter.ai and set it in your .env.local',
    )
  }
  return key
}

export class OpenRouterTextAdapter<
  TModel extends string,
  TProviderOptions extends Record<string, unknown> = Record<string, unknown>,
  TInputModalities extends ReadonlyArray<Modality> = ReadonlyArray<Modality>,
> extends OpenAIBaseChatCompletionsTextAdapter<
  TModel,
  TProviderOptions,
  TInputModalities
> {
  override readonly kind = 'text' as const
  override readonly name = 'openrouter' as const

  constructor(apiKey: string, model: TModel) {
    super(
      model,
      'openrouter',
      new OpenAI({
        apiKey,
        baseURL: OPENROUTER_BASE_URL,
        defaultHeaders: { 'x-session-id': OPENROUTER_SESSION_ID },
      }),
    )
  }

  /** Pin reasoning effort to minimal on every request (see module header). */
  protected override mapOptionsToRequest(
    options: TextOptions,
  ): OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming {
    const params: OpenRouterChatParams = super.mapOptionsToRequest(options)
    params.reasoning = { effort: 'minimal' }
    return params
  }

  /**
   * OpenRouter emits `delta.reasoning_content` on reasoning models. Surface
   * it so the base routes reasoning through its standard hook.
   */
  protected override extractReasoning(
    chunk: OpenAI.Chat.Completions.ChatCompletionChunk,
  ): { text: string } | undefined {
    const delta = chunk.choices[0]?.delta as
      | { reasoning?: unknown; reasoning_content?: unknown }
      | undefined
    const raw = delta?.reasoning ?? delta?.reasoning_content
    if (typeof raw === 'string' && raw.length > 0) {
      return { text: raw }
    }
    return undefined
  }
}

/**
 * Creates an OpenRouter text adapter with API key from OPENROUTER_API_KEY env var.
 *
 * @example
 * ```typescript
 * const adapter = openrouterText('openai/gpt-oss-120b');
 * ```
 */
export function openrouterText<TModel extends string>(
  model: TModel,
): OpenRouterTextAdapter<TModel> {
  const apiKey = getOpenRouterApiKeyFromEnv()
  return new OpenRouterTextAdapter(apiKey, model)
}
