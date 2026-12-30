// Client-safe model catalog (NO provider SDK imports). Lists every model wired up
// in model.ts so all of them are selectable in the picker for testing — including
// the small/fast ones. Default is the strongest reliable model.

export type ModelProvider =
  | 'gemini'
  | 'talaas'
  | 'nvidia'
  | 'cerebras'
  | 'openrouter'
  | 'pollinations'

export interface ShipFastModel {
  id: string
  label: string
  provider: ModelProvider
}

export const SHIP_FAST_MODELS: readonly ShipFastModel[] = [
  {
    id: 'nvidia/openai/gpt-oss-20b',
    label: 'GPT-OSS 20B (NVIDIA NIM)',
    provider: 'nvidia',
  },
  {
    id: 'cerebras/gpt-oss-120b',
    label: 'GPT-OSS 120B (Cerebras)',
    provider: 'cerebras',
  },
  {
    id: 'openrouter/gpt-oss-120b',
    label: 'GPT-OSS 120B (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/gpt-oss-20b',
    label: 'GPT-OSS 20B (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/google/gemini-3.5-flash',
    label: 'Gemini 3.5 Flash (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/google/gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/google/gemini-3.6-flash',
    label: 'Gemini 3.6 Flash (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/google/gemini-3.7-flash',
    label: 'Gemini 3.7 Flash (OpenRouter)',
    provider: 'openrouter',
  },
  {
    id: 'openrouter/google/gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite (OpenRouter)',
    provider: 'openrouter',
  },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', provider: 'openrouter' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', provider: 'openrouter' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', provider: 'gemini' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', provider: 'gemini' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', provider: 'gemini' },
  { id: 'llama3.1-8B', label: 'Llama 3.1 8B (Talaas)', provider: 'talaas' },
]

// Default to OpenRouter when configured for prompt caching and speed, then
// Cerebras. NVIDIA is available but not defaulted due to observed latency
// issues. The direct-Groq rung was removed 2026-08-30 — OpenRouter reaches the
// same Groq-backed models. Benchmark: bun scripts/bench/bench-model-comparison.mjs
export const DEFAULT_MODEL = process.env.OPENROUTER_API_KEY?.trim()
  ? 'openrouter/gpt-oss-120b'
  : process.env.CEREBRAS_API_KEY?.trim()
    ? 'cerebras/gpt-oss-120b'
    : process.env.NVIDIA_API_KEY?.trim()
      ? 'nvidia/openai/gpt-oss-20b'
      : 'openai/gpt-oss-120b'

export function isKnownModel(id: string): boolean {
  return SHIP_FAST_MODELS.some((m) => m.id === id)
}

export function getProvider(id: string): ModelProvider | undefined {
  return SHIP_FAST_MODELS.find((m) => m.id === id)?.provider
}

// Only the gpt-oss reasoning models accept `reasoning_effort`; sending it to
// others (e.g. llama-3.1-8b-instant) returns a 400. Gate it so fast models are
// usable for latency-sensitive steps like classification.
export function supportsReasoningEffort(id: string): boolean {
  return /gpt-oss/i.test(id)
}
