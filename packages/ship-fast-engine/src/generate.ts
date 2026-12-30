import type { InferSchemaType, SchemaInput, Tool } from '@tanstack/ai'
import { withProviderFallback } from './generate/retry-loop.ts'
import {
  once,
  onceStream,
  onceStructuredWithTools,
  onceWithTools,
} from './generate/once.ts'
import type {
  GenerationAttemptOptions,
  GenerateWithToolsResult,
} from './generate/types.ts'

export type {
  GeneratedToolCall,
  GenerateWithToolsResult,
  GenerationAttemptOptions,
  GenerationAttemptFailure,
} from './generate/types.ts'
export { buildModelOptions, buildMessages } from './generate/model-options.ts'
export { isHardLlmFailure, formatLlmFailureMessage } from './generate/errors.ts'

export async function generateText(
  modelId: string,
  system: string,
  user: string,
  signal: AbortSignal,
  retries = 4,
  onRetry?: (attempt: number) => void,
  options: GenerationAttemptOptions = {},
): Promise<string> {
  return withProviderFallback(
    modelId,
    signal,
    retries,
    onRetry,
    (candidateModelId) =>
      once(
        candidateModelId,
        system,
        user,
        signal,
        options.maxTokens,
        options.onUsage,
        options.temperature,
        options.useProviderSamplingDefaults,
      ),
    (text) => text.trim().length > 0,
    options.attemptBudget,
    options.onAttemptFailed,
  )
}

/**
 * Streaming variant of generateText. Calls onLine for each complete line
 * (newline-delimited) as it arrives from the provider stream, enabling
 * incremental parsing/compilation. Returns the full accumulated text for
 * backward compatibility.
 *
 * Same retry/backoff logic as generateText. onLine is only called for the
 * successful attempt (retries restart accumulation).
 */
export async function generateTextStream(
  modelId: string,
  system: string,
  user: string,
  signal: AbortSignal,
  onLine: (line: string) => void,
  retries = 4,
  onRetry?: (attempt: number) => void,
  options: GenerationAttemptOptions = {},
): Promise<string> {
  return withProviderFallback(
    modelId,
    signal,
    retries,
    onRetry,
    (candidateModelId) =>
      onceStream(candidateModelId, system, user, signal, onLine),
    (text) => text.trim().length > 0,
    options.attemptBudget,
    options.onAttemptFailed,
  )
}

export async function generateWithTools(
  modelId: string,
  system: string,
  user: string,
  tools: Tool[],
  signal: AbortSignal,
  retries = 4,
  onRetry?: (attempt: number) => void,
  options: GenerationAttemptOptions = {},
): Promise<GenerateWithToolsResult> {
  return withProviderFallback(
    modelId,
    signal,
    retries,
    onRetry,
    (candidateModelId) =>
      onceWithTools(
        candidateModelId,
        system,
        user,
        tools,
        signal,
        options.onUsage,
      ),
    (result) => result.text.trim().length > 0 || result.toolCalls.length > 0,
    options.attemptBudget,
    options.onAttemptFailed,
  )
}

export async function generateStructuredWithTools<TSchema extends SchemaInput>(
  modelId: string,
  system: string,
  user: string,
  tools: Tool[],
  outputSchema: TSchema,
  signal: AbortSignal,
  retries = 4,
  onRetry?: (attempt: number) => void,
  options: GenerationAttemptOptions = {},
): Promise<InferSchemaType<TSchema>> {
  return withProviderFallback(
    modelId,
    signal,
    retries,
    onRetry,
    (candidateModelId) =>
      onceStructuredWithTools(
        candidateModelId,
        system,
        user,
        tools,
        outputSchema,
        signal,
        options.maxTokens,
      ),
    () => true,
    options.attemptBudget,
    options.onAttemptFailed,
  )
}
