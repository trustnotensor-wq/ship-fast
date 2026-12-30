// Per-run usage accounting.
//
// This exists because the previous implementation kept a MODULE-level
// accumulator. Two concurrent generations shared it, and the second call reset
// it mid-flight — so the first session persisted a partial, frequently zero,
// cost. Every run now owns its own collector and threads it explicitly.
//
// The split that matters for accuracy:
//   providerCost  — summed verbatim from the provider's own `usage.cost`
//   estimatedCost — locally priced portion, for calls that return tokens but no
//                   cost (the Jev decision call does exactly this)
//   uncostedCalls — how many calls returned tokens but no cost. When this is
//                   zero the total is fully provider-sourced and exact.
import { calculateCost } from '@ship-fast/engine/llm/utils.ts'

export interface ProviderUsage {
  prompt_tokens?: number
  completion_tokens?: number
  cost?: number
  prompt_tokens_details?: { cached_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number }
}

export interface RunUsage {
  model: string
  promptTokens: number
  outputTokens: number
  cachedTokens: number
  reasoningTokens: number
  calls: number
  providerCost: number
  estimatedCost: number
  uncostedCalls: number
}

export const newUsage = (model: string): RunUsage => ({
  model,
  promptTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  reasoningTokens: 0,
  calls: 0,
  providerCost: 0,
  estimatedCost: 0,
  uncostedCalls: 0,
})

// Providers are not consistent about JSON number types; a string cost would
// otherwise silently concatenate through `+=` and then fail the Convex
// v.number() validator at persist time, long after the real cause.
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : v
  return typeof n === 'number' && isFinite(n) && n >= 0 ? n : 0
}

/** Fold one provider response into the run total. */
export const addUsage = (u: RunUsage, usage?: ProviderUsage | null): void => {
  if (!usage) return
  const pt = num(usage.prompt_tokens)
  const ot = num(usage.completion_tokens)
  if (!pt && !ot && !num(usage.cost)) return
  u.promptTokens += pt
  u.outputTokens += ot
  u.cachedTokens += num(usage.prompt_tokens_details?.cached_tokens)
  u.reasoningTokens += num(usage.completion_tokens_details?.reasoning_tokens)
  u.calls++
  const c = num(usage.cost)
  if (c > 0) u.providerCost += c
  else {
    // tokens but no provider cost: price it locally so it is not simply lost
    u.estimatedCost += calculateCost(u.model, pt, ot, 0)
    u.uncostedCalls++
  }
}

/** Fold a token-only call (no cost field at all) into the run total. */
export const addTokenUsage = (
  u: RunUsage,
  input: number | undefined,
  output: number | undefined,
): void => {
  const i = num(input)
  const o = num(output)
  if (!i && !o) return
  u.promptTokens += i
  u.outputTokens += o
  u.calls++
  u.estimatedCost += calculateCost(u.model, i, o, 0)
  u.uncostedCalls++
}

/** Best available total: provider-reported where available, priced elsewhere. */
export const usageTotal = (u: RunUsage): number =>
  +(u.providerCost + u.estimatedCost).toFixed(8)

/**
 * Exact only when every costed call came back with a provider cost. Callers use
 * this to decide whether the total may be reported as `providerCost` or must be
 * reported as `estimatedCost`, so the stored figure never overstates its own
 * precision.
 */
export const usageIsExact = (u: RunUsage): boolean =>
  u.calls === 0 || u.uncostedCalls === 0

export interface ReportedUsage {
  model: string
  inputTokens: number
  outputTokens: number
  cachedInputTokens?: number
  reasoningTokens?: number
  calls?: number
  providerCost?: number
  estimatedCost?: number
}

export const toReported = (u: RunUsage): ReportedUsage => {
  const total = usageTotal(u)
  const base = {
    model: u.model,
    inputTokens: u.promptTokens,
    outputTokens: u.outputTokens,
    ...(u.cachedTokens > 0 ? { cachedInputTokens: u.cachedTokens } : {}),
    ...(u.reasoningTokens > 0 ? { reasoningTokens: u.reasoningTokens } : {}),
    ...(u.calls > 0 ? { calls: u.calls } : {}),
  }
  if (total <= 0) return base
  // Exact totals are labelled providerCost; anything with a locally-priced
  // portion is labelled estimatedCost rather than claiming provider precision.
  return usageIsExact(u)
    ? { ...base, providerCost: total }
    : { ...base, estimatedCost: total }
}
