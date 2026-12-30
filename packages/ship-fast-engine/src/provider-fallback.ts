/**
 * Cross-provider fallback chain. `openai/gpt-oss-120b` was the direct-Groq rung
 * until 2026-08-30; it now resolves to OpenRouter, making it a duplicate of the
 * first entry — falling back from OpenRouter to OpenRouter cannot help — so it
 * was dropped. NVIDIA retired `openai/gpt-oss-120b` on 2026-09-03 (HTTP 410);
 * the NVIDIA rung now uses `gpt-oss-20b`, the only gpt-oss still live there.
 * The former Cerebras rung was replaced by `openrouter/gpt-oss-20b` on
 * 2026-10-08 — the Cerebras account went 402 payment_required, and a distinct
 * *model* on the same provider still covers single-model failures even though
 * it cannot cover a whole-provider outage.
 */
export const PROVIDER_FALLBACK_MODELS = [
  'openrouter/gpt-oss-120b',
  'openrouter/gpt-oss-20b',
  'nvidia/openai/gpt-oss-20b',
] as const

type ProviderName = 'nvidia' | 'cerebras' | 'openrouter' | 'pollinations'

type CircuitState = {
  consecutiveFailures: number
  openUntil: number
}

export const CIRCUIT_BREAKER_FAILURE_THRESHOLD = 5
export const CIRCUIT_BREAKER_OPEN_MS = 60_000

const circuits = new Map<ProviderName, CircuitState>()

const providerForModel = (modelId: string): ProviderName | undefined => {
  if (modelId.startsWith('nvidia/')) return 'nvidia'
  if (modelId.startsWith('cerebras/')) return 'cerebras'
  if (modelId.startsWith('openrouter/')) return 'openrouter'
  if (modelId.startsWith('pollinations/')) return 'pollinations'
  // Bare `openai/*` ids were Groq-routed before 2026-08-30; they now go through
  // OpenRouter, which reaches the same models.
  if (modelId.startsWith('openai/')) return 'openrouter'
  return undefined
}

const isProviderConfigured: (provider: ProviderName | undefined) => boolean = (
  provider,
) => {
  if (provider === 'nvidia') return Boolean(process.env.NVIDIA_API_KEY?.trim())
  if (provider === 'cerebras')
    return Boolean(process.env.CEREBRAS_API_KEY?.trim())
  if (provider === 'openrouter')
    return Boolean(process.env.OPENROUTER_API_KEY?.trim())
  return true
}

export const isProviderCircuitOpen = (modelId: string, now = Date.now()) => {
  const provider = providerForModel(modelId)
  if (!provider) return false
  return (circuits.get(provider)?.openUntil ?? 0) > now
}

export const recordProviderSuccess = (modelId: string) => {
  const provider = providerForModel(modelId)
  if (provider) circuits.delete(provider)
}

export const recordProviderFailure = (modelId: string, now = Date.now()) => {
  const provider = providerForModel(modelId)
  if (!provider) return

  const previous = circuits.get(provider)
  const consecutiveFailures = (previous?.consecutiveFailures ?? 0) + 1
  circuits.set(provider, {
    consecutiveFailures,
    openUntil:
      consecutiveFailures >= CIRCUIT_BREAKER_FAILURE_THRESHOLD
        ? now + CIRCUIT_BREAKER_OPEN_MS
        : 0,
  })
}

export const providerFallbackModelIds = (
  preferredModelId?: string,
  now = Date.now(),
) => {
  const preferredProvider = preferredModelId
    ? providerForModel(preferredModelId)
    : undefined
  const orderedModelIds = !preferredModelId
    ? PROVIDER_FALLBACK_MODELS
    : preferredProvider
      ? [
          preferredModelId,
          ...PROVIDER_FALLBACK_MODELS.filter(
            (modelId) => providerForModel(modelId) !== preferredProvider,
          ),
        ]
      : [preferredModelId]

  return orderedModelIds.filter(
    (modelId) =>
      (modelId === preferredModelId ||
        isProviderConfigured(providerForModel(modelId))) &&
      !isProviderCircuitOpen(modelId, now),
  )
}

export const resetProviderCircuitsForTest = () => circuits.clear()
