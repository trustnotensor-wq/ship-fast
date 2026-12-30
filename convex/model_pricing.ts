/**
 * LLM pricing catalog — per-1M-token rates used to cost LLM calls that are
 * not tracked by OpenRouter (the LLM vision judge calls Moonshot/Wafer
 * directly).
 *
 * The catalog is data, not code: it lives in the `modelPricing` table so
 * prices can be corrected from the Convex dashboard without a deploy, and
 * every `llmVisionJudges` row snapshots the rates that priced it. This module
 * only seeds rows that are missing — it never overwrites a dashboard edit.
 */

import { internalMutation } from './_generated/server'
import type { QueryCtx, MutationCtx } from './_generated/server'

/** Any Convex context that can read the database. */
type ReadCtx = Pick<QueryCtx | MutationCtx, 'db'>

type PricingSeedRow = {
  model: string
  inputPer1M: number
  outputPer1M: number
  cachePer1M: number
  contextTokens: number
}

const ONE_M = 1_000_000

/**
 * Price sheet provided by the team (per 1M tokens). `kimi-k3` is the
 * Moonshot-side id of the same model Wafer lists as `Kimi-K3`.
 */
const MODEL_PRICING_SEED: PricingSeedRow[] = [
  {
    model: 'GLM-5.2',
    inputPer1M: 1.4,
    outputPer1M: 4.4,
    cachePer1M: 0.26,
    contextTokens: ONE_M,
  },
  {
    model: 'GLM-5.3',
    inputPer1M: 1.4,
    outputPer1M: 4.4,
    cachePer1M: 0.26,
    contextTokens: ONE_M,
  },
  {
    model: 'Kimi-K3',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    cachePer1M: 0.3,
    contextTokens: ONE_M,
  },
  {
    model: 'kimi-k3',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    cachePer1M: 0.3,
    contextTokens: ONE_M,
  },
  {
    model: 'k3',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    cachePer1M: 0.3,
    contextTokens: ONE_M,
  },
  // Kimi platform ids (api.moonshot.ai — require a platform key, see spec).
  // Priced from https://platform.kimi.ai/docs/pricing/chat, retrieved 2026-10-08.
  {
    model: 'kimi-k3',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    cachePer1M: 0.3,
    contextTokens: 1_048_576,
  },
  {
    model: 'kimi-k2.7-code',
    inputPer1M: 0.95,
    outputPer1M: 4.0,
    cachePer1M: 0.19,
    contextTokens: 262_144,
  },
  {
    model: 'kimi-k2.7-code-highspeed',
    inputPer1M: 1.9,
    outputPer1M: 8.0,
    cachePer1M: 0.38,
    contextTokens: 262_144,
  },
  {
    model: 'Qwen3.8-27B',
    inputPer1M: 0.42,
    outputPer1M: 2.55,
    cachePer1M: 0.09,
    contextTokens: 262_144,
  },
  {
    model: 'GLM-5.3-Flash',
    inputPer1M: 0.15,
    outputPer1M: 0.5,
    cachePer1M: 0.03,
    contextTokens: ONE_M,
  },
  {
    model: 'DeepSeek-V4-Pro',
    inputPer1M: 1.32,
    outputPer1M: 3.96,
    cachePer1M: 0.04,
    contextTokens: ONE_M,
  },
  {
    model: 'DeepSeek-V4.1-Flash',
    inputPer1M: 0.3,
    outputPer1M: 1.2,
    cachePer1M: 0.006,
    contextTokens: ONE_M,
  },
  {
    model: 'DeepSeek-V4-Flash-0423',
    inputPer1M: 0.14,
    outputPer1M: 0.28,
    cachePer1M: 0.03,
    contextTokens: ONE_M,
  },
  {
    model: 'DeepSeek-V4-Flash-0731-Fast',
    inputPer1M: 0.14,
    outputPer1M: 0.28,
    cachePer1M: 0.03,
    contextTokens: ONE_M,
  },
]

export const seedModelPricing = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    let inserted = 0
    let skipped = 0
    for (const row of MODEL_PRICING_SEED) {
      const existing = await ctx.db
        .query('modelPricing')
        .withIndex('by_model', (q) => q.eq('model', row.model))
        .unique()
      if (existing) {
        skipped++
        continue
      }
      await ctx.db.insert('modelPricing', { ...row, updatedAt: now })
      inserted++
    }
    return { inserted, skipped }
  },
})

/**
 * Price an LLM call from the catalog. Returns null when the model has no
 * catalog row — callers must treat that as "unknown cost", never as free.
 */
export async function priceModelCall(
  ctx: ReadCtx,
  args: {
    model: string
    promptTokens: number
    completionTokens: number
  },
): Promise<{
  costUsd: number
  inputPer1M: number
  outputPer1M: number
} | null> {
  const row = await ctx.db
    .query('modelPricing')
    .withIndex('by_model', (q) => q.eq('model', args.model))
    .unique()
  if (!row) return null
  const costUsd =
    (args.promptTokens / ONE_M) * row.inputPer1M +
    (args.completionTokens / ONE_M) * row.outputPer1M
  return { costUsd, inputPer1M: row.inputPer1M, outputPer1M: row.outputPer1M }
}
