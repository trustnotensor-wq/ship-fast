/** NVIDIA NIM adapter for the hosted OpenAI-compatible API. */
import OpenAI from 'openai'
import { OpenAIBaseChatCompletionsTextAdapter } from '@tanstack/openai-base'
import type { Modality } from '@tanstack/ai'
import {
  NVIDIA_API_KEY,
  NVIDIA_HOST,
  NVIDIA_REQUEST_TIMEOUT_MS,
} from '../config.ts'

const NVIDIA_BASE_URL = `${NVIDIA_HOST}/v1`

const getNvidiaApiKeyFromEnv = (): string => {
  const apiKey = NVIDIA_API_KEY?.trim()
  if (!apiKey) {
    throw new Error(
      'NVIDIA_API_KEY is not set. Get one at https://build.nvidia.com and set it in your .env.local',
    )
  }
  return apiKey
}

export class NvidiaTextAdapter<
  TModel extends string,
  TProviderOptions extends Record<string, unknown> = Record<string, unknown>,
  TInputModalities extends ReadonlyArray<Modality> = ReadonlyArray<Modality>,
> extends OpenAIBaseChatCompletionsTextAdapter<
  TModel,
  TProviderOptions,
  TInputModalities
> {
  override readonly kind = 'text' as const
  override readonly name = 'nvidia' as const

  constructor(apiKey: string, model: TModel) {
    super(
      model,
      'nvidia',
      new OpenAI({
        apiKey,
        baseURL: NVIDIA_BASE_URL,
        maxRetries: 0,
        timeout: NVIDIA_REQUEST_TIMEOUT_MS,
      }),
    )
  }

  protected override extractReasoning(
    chunk: OpenAI.Chat.Completions.ChatCompletionChunk,
  ): { text: string } | undefined {
    const delta = chunk.choices[0]?.delta as
      | { reasoning?: unknown; reasoning_content?: unknown }
      | undefined
    const raw = delta?.reasoning ?? delta?.reasoning_content
    return typeof raw === 'string' && raw.length > 0 ? { text: raw } : undefined
  }
}

export const nvidiaText = <TModel extends string>(
  model: TModel,
): NvidiaTextAdapter<TModel> =>
  new NvidiaTextAdapter(getNvidiaApiKeyFromEnv(), model)
