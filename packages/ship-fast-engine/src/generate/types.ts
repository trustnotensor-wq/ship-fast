import type { TokenUsage } from '@tanstack/ai'
import type { AttemptBudget } from '../llm/retry.ts'
import type { ErrorClassification } from '../llm/retry-policy.ts'

export type GeneratedToolCall = {
  id: string
  tool: string
  input: unknown
}

export type GenerateWithToolsResult = {
  text: string
  toolCalls: GeneratedToolCall[]
}

export type GenerationAttemptOptions = {
  /** One hard provider-call budget that may span multiple generation calls. */
  attemptBudget?: AttemptBudget
  /** Streamed usage callback fired as each provider call completes. */
  onUsage?: (usage: TokenUsage, modelId: string) => void
  /** Max output tokens. When set, passed to modelOptions as max_tokens. */
  maxTokens?: number
  /** Gemini sampling temperature for a deliberately scoped generation call. */
  temperature?: number
  /** Preserve the provider's sampling defaults instead of forcing top_p. */
  useProviderSamplingDefaults?: boolean
  /** Called once for each failed provider attempt that will trigger another call. */
  onAttemptFailed?: (failure: GenerationAttemptFailure) => void | Promise<void>
}

export type GenerationAttemptFailure = {
  attempt: number
  attemptLimit: number
  remainingAttempts: number
  classification: ErrorClassification
  error: string
  modelId: string
  provider?: string
  retryDelayMs: number
}

export type ToolCallState = {
  id: string
  tool: string
  arguments: string
}
