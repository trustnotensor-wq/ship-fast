import { getProvider } from '../model-list.ts'
import {
  providerFallbackModelIds,
  recordProviderFailure,
  recordProviderSuccess,
} from '../provider-fallback.ts'
import {
  createAttemptBudget,
  LLMAttemptBudgetExceededError,
  type AttemptBudget,
} from '../llm/retry.ts'
import { classifyProviderError, isRetryable } from '../llm/retry-policy.ts'
import type {
  GenerationAttemptFailure,
  GenerationAttemptOptions,
} from './types.ts'

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(new DOMException('aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

export async function withProviderFallback<T>(
  modelId: string,
  signal: AbortSignal,
  retries: number,
  onRetry: ((attempt: number) => void) | undefined,
  operation: (candidateModelId: string) => Promise<T>,
  hasResult: (value: T) => boolean,
  attemptBudget: AttemptBudget = createAttemptBudget(),
  onAttemptFailed?: GenerationAttemptOptions['onAttemptFailed'],
): Promise<T> {
  let last: unknown = new Error('generation failed')
  // Rungs skipped for the rest of this call: quota errors are account state
  // that will not clear mid-request, and permanent errors (404/410 retired
  // model, auth failure, bad request shape) cannot succeed on retry — but a
  // different provider can still answer, so the chain must move on rather
  // than abort.
  const exhaustedModelIds = new Set<string>()
  if (attemptBudget.remaining === 0) {
    throw new LLMAttemptBudgetExceededError(attemptBudget)
  }

  const notifyAttemptFailed = async (
    failure: GenerationAttemptFailure,
  ): Promise<void> => {
    try {
      await onAttemptFailed?.(failure)
    } catch {
      console.error('Failed to report provider retry attempt')
    }
  }

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal.aborted) throw new DOMException('aborted', 'AbortError')

    const candidateModelIds = providerFallbackModelIds(modelId)
    let deferredFailure: Omit<GenerationAttemptFailure, 'retryDelayMs'> | null =
      null

    for (const [
      candidateIndex,
      candidateModelId,
    ] of candidateModelIds.entries()) {
      if (exhaustedModelIds.has(candidateModelId)) continue
      if (attemptBudget.remaining === 0) break
      const attemptNumber = attemptBudget.consume()
      try {
        const result = await operation(candidateModelId)
        if (!hasResult(result)) {
          throw new Error('invalid response: empty model output')
        }
        recordProviderSuccess(candidateModelId)
        return result
      } catch (error) {
        if ((error as { name?: string })?.name === 'AbortError') throw error
        last = error
        const classification = classifyProviderError(error)
        if (classification === 'transient') {
          recordProviderFailure(candidateModelId)
        }
        if (classification === 'quota' || classification === 'permanent') {
          exhaustedModelIds.add(candidateModelId)
        }
        if (
          classification !== 'quota' &&
          classification !== 'permanent' &&
          !isRetryable(classification)
        ) {
          throw error
        }

        const failure = {
          attempt: attemptNumber,
          attemptLimit: attemptBudget.limit,
          remainingAttempts: attemptBudget.remaining,
          classification,
          error: error instanceof Error ? error.message : String(error),
          modelId: candidateModelId,
          provider: getProvider(candidateModelId),
        }
        const hasImmediateFallback =
          attemptBudget.remaining > 0 &&
          candidateModelIds
            .slice(candidateIndex + 1)
            .some((fallbackModelId) => !exhaustedModelIds.has(fallbackModelId))

        if (hasImmediateFallback) {
          await notifyAttemptFailed({ ...failure, retryDelayMs: 0 })
        } else {
          deferredFailure = failure
        }
      }
    }

    if (attemptBudget.remaining === 0) break
    if (
      !providerFallbackModelIds(modelId).some(
        (candidateModelId) => !exhaustedModelIds.has(candidateModelId),
      )
    ) {
      break
    }
    if (attempt < retries) {
      const retryDelayMs =
        Math.min(8000, 600 * 2 ** attempt) + Math.floor(Math.random() * 300)
      if (deferredFailure !== null) {
        await notifyAttemptFailed({ ...deferredFailure, retryDelayMs })
      }
      onRetry?.(attempt + 1)
      await sleep(retryDelayMs, signal)
    }
  }

  throw last instanceof Error ? last : new Error('generation failed')
}
