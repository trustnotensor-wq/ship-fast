import { geminiText } from '@tanstack/ai-gemini'
import { cerebrasText } from './llm/cerebras.ts'
import { nvidiaText } from './llm/nvidia.ts'
import { openrouterText } from './llm/openrouter.ts'
import { pollinationsText } from './llm/pollinations.ts'
import { DEFAULT_MODEL } from './model-list.ts'

// Map each model id to a factory that builds its typed adapter. Using literal ids
// keeps geminiText's model-union types satisfied without any casts.
// API keys are read from env by the adapters (GEMINI_API_KEY /
// CEREBRAS_API_KEY / OPENROUTER_API_KEY).
//
// The formerly Groq-backed gpt-oss ids now route through OpenRouter, which
// reaches the same models. Their keys are unchanged so stored model preferences
// and picker selections keep working; only the factory moved.
//
// Four other Groq-era ids (llama-3.3-70b-versatile, llama-4-scout,
// qwen/qwen3-32b, llama-3.1-8b-instant) were REMOVED rather than remapped: the
// OpenRouter workspace guardrail runs in Restriction Mode "Only Allow" and none
// of them are allowlisted, so every call 404s. Direct Groq bypassed that
// guardrail, which is why they worked before. Verified live 2026-08-30.
const ADAPTERS: Record<
  string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  () => any
> = {
  'nvidia/openai/gpt-oss-20b': () => nvidiaText('openai/gpt-oss-20b'),
  'cerebras/gpt-oss-120b': () => cerebrasText('gpt-oss-120b'),
  'openrouter/gpt-oss-120b': () => openrouterText('openai/gpt-oss-120b'),
  'openrouter/gpt-oss-20b': () => openrouterText('openai/gpt-oss-20b'),
  'openrouter/google/gemini-3.5-flash': () =>
    openrouterText('google/gemini-3.5-flash'),
  'openrouter/google/gemini-3.5-flash-lite': () =>
    openrouterText('google/gemini-3.5-flash-lite'),
  'openrouter/google/gemini-3.6-flash': () =>
    openrouterText('google/gemini-3.6-flash'),
  'openrouter/google/gemini-3.7-flash': () =>
    openrouterText('google/gemini-3.7-flash'),
  'openrouter/google/gemini-3.1-flash-lite': () =>
    openrouterText('google/gemini-3.1-flash-lite'),
  'pollinations/openai': () => pollinationsText('openai'),
  'openai/gpt-oss-120b': () => openrouterText('openai/gpt-oss-120b'),
  'openai/gpt-oss-20b': () => openrouterText('openai/gpt-oss-20b'),
  'gemini-3.5-flash': () => geminiText('gemini-3.5-flash'),
  'gemini-2.5-flash': () => geminiText('gemini-2.5-flash'),
}

// Adapter fallback used when the requested id (or the configured DEFAULT_MODEL)
// is not backed by an openrouter/gemini/cerebras SDK adapter — e.g. talaas ids
// that are selectable in the picker but routed through a different backend.
// Falling back to a known-good OpenRouter adapter keeps getAdapter total and
// always returns a valid provider.
const FALLBACK_ADAPTER = ADAPTERS['openai/gpt-oss-20b']

export function getAdapter(modelId: string) {
  const make = ADAPTERS[modelId] ?? ADAPTERS[DEFAULT_MODEL] ?? FALLBACK_ADAPTER
  return make()
}
