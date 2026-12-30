/**
 * prewarm.ts — Prompt-cache prewarm utility.
 *
 * Fires a minimal completion call (max_tokens=1, user="ack") with the
 * composition system prompt to warm the provider's KV cache before the
 * real generation runs. This gives ~2.5x speedup on OpenRouter (1117ms
 * vs 2862ms baseline) and ~100% cache hit rate vs 67% without prewarm.
 *
 * Uses a fixed OpenRouter session_id for sticky routing so the prewarm
 * and all subsequent real calls land on the same provider endpoint.
 * Without session_id, OpenRouter's sticky routing only kicks in after
 * a cache hit is detected — but the prewarm and real call have different
 * user messages, so without explicit session_id they may land on
 * different providers and the cache never hits.
 *
 * Benchmark: bun scripts/bench/bench-openrouter-prewarm.mjs
 */
import { createHash } from 'node:crypto'
import { OPENROUTER_API_KEY, OPENROUTER_HOST } from '../config.ts'
import { OPENROUTER_SESSION_ID } from './openrouter.ts'

const PREWARM_TIMEOUT_MS = 10_000

/**
 * Track prewarmed system prompts to avoid duplicate prewarm calls.
 * Keyed by SHA-256 of the system prompt + model.
 */
const prewarmedKeys = new Set<string>()

function prewarmKey(systemPrompt: string, model: string): string {
  return createHash('sha256').update(`${model}:${systemPrompt}`).digest('hex')
}

/**
 * Returns true if the system prompt has already been prewarmed for the
 * given model. Exposed for testing.
 */
export function isPrewarmed(systemPrompt: string, model: string): boolean {
  return prewarmedKeys.has(prewarmKey(systemPrompt, model))
}

/**
 * Reset prewarm tracking. Exposed for testing.
 */
export function resetPrewarmCache(): void {
  prewarmedKeys.clear()
}

/**
 * Prewarm the prompt cache by firing a minimal completion call with the
 * system prompt. Uses max_tokens=1 and a trivial user message ("ack")
 * so the cost is negligible (~1 output token).
 *
 * Fire-and-forget: returns a promise that resolves when the prewarm call
 * completes. The caller can either await it (to ensure cache is warm
 * before the real call) or ignore it (the real call races and either
 * hits the warm cache or runs normally).
 *
 * Idempotent: if the same system prompt + model has already been
 * prewarmed in this process, returns immediately without making a call.
 */
export function prewarmSystemPrompt(
  systemPrompt: string,
  model: string,
  options: {
    apiKey?: string
    host?: string
    signal?: AbortSignal
  } = {},
): Promise<void> {
  const key = prewarmKey(systemPrompt, model)
  if (prewarmedKeys.has(key)) return Promise.resolve()

  const apiKey = options.apiKey ?? OPENROUTER_API_KEY
  if (!apiKey) return Promise.resolve()

  const host = options.host ?? OPENROUTER_HOST
  const url = `${host}/v1/chat/completions`

  prewarmedKeys.add(key)

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), PREWARM_TIMEOUT_MS)

  // Link external abort signal
  if (options.signal) {
    if (options.signal.aborted) ctrl.abort(options.signal.reason)
    else
      options.signal.addEventListener(
        'abort',
        () => ctrl.abort(options.signal!.reason),
        { once: true },
      )
  }

  return fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'x-session-id': OPENROUTER_SESSION_ID,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'ack' },
      ],
      temperature: 0,
      max_tokens: 1,
      stream: false,
      session_id: OPENROUTER_SESSION_ID,
      // Force Groq only for gpt-oss models (Groq has prompt caching for those).
      // Gemini and other non-Groq models have their own caching on their
      // respective backends — forcing Groq would fail (Groq can't serve them).
      ...(model.includes('gpt-oss')
        ? { provider: { order: ['groq'], allow_fallbacks: true } }
        : {}),
    }),
    signal: ctrl.signal,
  })
    .then(() => undefined)
    .catch(() => {
      // Prewarm failure is non-fatal — the real call will still work,
      // just without the cache hit. Remove from tracked set so a retry
      // can attempt prewarm again.
      prewarmedKeys.delete(key)
    })
    .finally(() => {
      clearTimeout(timer)
    })
}
