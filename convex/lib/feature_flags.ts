/**
 * Runtime feature-flag reads for Convex functions.
 *
 * Replaces env-var gating for behavior toggles. A flag lives in the
 * `featureFlags` table, so it can be flipped from the Convex dashboard (or the
 * Convex MCP server) and take effect on the next call — no redeploy, no
 * restart, and no network call, which matters because queries and mutations are
 * forbidden from making them.
 *
 * Three rules hold for every reader here:
 *
 * 1. FAIL TO THE DEFAULT. A missing row, a wrong-typed value, or a malformed
 *    value returns the caller's default. Introducing this table must never
 *    change behavior until someone deliberately writes a row.
 * 2. COERCE, DON'T TRUST. `value` is `v.any()` at the schema level, so a value
 *    written by hand in the dashboard can be any shape. Each reader validates
 *    the type it needs and ignores anything else.
 * 3. NO ENV FALLBACK. Readers do not consult `process.env`. A flag has exactly
 *    one source of truth. Migrations move a flag wholesale rather than leaving
 *    two places to look.
 */
import type { QueryCtx, MutationCtx } from '../_generated/server'

/** Any Convex context that can read the database. */
type ReadCtx = Pick<QueryCtx | MutationCtx, 'db'>

/**
 * Flag keys, centralized so a typo is a type error rather than a silently
 * missing row that reads as the default forever.
 */
export const FLAG_KEYS = {
  limitsDisabled: 'limits.disabled',
  paywallDisabled: 'paywall.disabled',
  generationEnabled: 'generation.enabled',
  generationSystemPrompt: 'generation.systemPrompt',
  promptCacheEnabled: 'promptCache.enabled',
  maintenanceMessage: 'maintenance.message',
  productHuntBadge: 'productHunt.badge',
  newsletterDialog: 'newsletter.dialog',
  videoFlywheelEnabled: 'videoFlywheel.enabled',
  videoSiteLinkCtaEnabled: 'videoSiteLinkCta.enabled',
  videoFlywheelWindowHours: 'videoFlywheel.windowHours',
  videoFlywheelPublicationDelayHours: 'videoFlywheel.publicationDelayHours',
  videoFlywheelMinCandidates: 'videoFlywheel.minCandidates',
  videoFlywheelRealtimeMaxSeconds: 'videoFlywheel.realtimeMaxSeconds',
  videoReconcilerEnabled: 'videoReconciler.enabled',
  videoReconcilerIntervalMinutes: 'videoReconciler.intervalMinutes',
  llmVisionJudgeProvider: 'llmVisionJudge.provider',
  llmVisionJudgeModel: 'llmVisionJudge.model',
  generationDeterministic: 'generation.deterministic',
  mercuryModel: 'generation.mercuryModel',
} as const

export type FlagKey = (typeof FLAG_KEYS)[keyof typeof FLAG_KEYS]

export const isPositiveIntegerHours = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export const parsePositiveIntegerHours = (
  raw: unknown,
  fallback = 24,
): number => {
  const candidate =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^[1-9]\d*$/u.test(raw.trim())
        ? Number(raw.trim())
        : Number.NaN
  return isPositiveIntegerHours(candidate) ? candidate : fallback
}

// ─── LLM vision judge config ────────────────────────────────────────────────
//
// The vision model that judges each generated preview screenshot against the
// user's brief lives behind these two flags so it can be switched from the
// admin panel without a redeploy. Model ids are validated against the selected
// provider's catalog — a model from the wrong provider is rejected rather than
// sent to an API that doesn't serve it.

export const LLM_VISION_JUDGE_PROVIDERS = ['moonshot', 'wafer'] as const
export type LlmVisionJudgeProvider = (typeof LLM_VISION_JUDGE_PROVIDERS)[number]

/**
 * Provider flag value that disables the judge entirely. Kept out of
 * `LLM_VISION_JUDGE_PROVIDERS` so `LLM_VISION_JUDGE_MODELS` and provider auth
 * stay keyed by real providers only.
 */
export const LLM_VISION_JUDGE_OFF_VALUE = 'off'

// Moonshot ids are what the Kimi coding endpoint actually serves (verified
// via GET /v1/models against the team key): "k3" and "k3-256k". The names
// "kimi-k3" / "kimi-k2.7-code-*" are not offered by that key's endpoint.
export const LLM_VISION_JUDGE_MODELS: Record<
  LlmVisionJudgeProvider,
  readonly string[]
> = {
  moonshot: ['k3', 'k3-256k'],
  wafer: ['GLM-5.3-Flash', 'Kimi-K3', 'DeepSeek-V4.1-Flash'],
}

export const LLM_VISION_JUDGE_DEFAULT_PROVIDER: LlmVisionJudgeProvider =
  'moonshot'

export type LlmVisionJudgeConfig = {
  /** False when the provider flag is `off` — the judge must not run. */
  enabled: boolean
  provider: LlmVisionJudgeProvider
  model: string
}

function isLlmVisionJudgeProvider(
  value: string,
): value is LlmVisionJudgeProvider {
  return (LLM_VISION_JUDGE_PROVIDERS as readonly string[]).includes(value)
}

/**
 * Read the vision judge provider/model pair. The provider is validated
 * against the known catalog; the model must belong to the selected provider,
 * otherwise the provider's first model is used. A missing or malformed row
 * falls back to the default (moonshot / k3). A provider value of `off`
 * disables the judge (`enabled: false`) — the provider/model pair still
 * resolves to the default so callers never handle a provider-less config.
 */
export async function getLlmVisionJudgeConfig(
  ctx: ReadCtx,
): Promise<LlmVisionJudgeConfig> {
  const providerRaw = await getStringFlag(
    ctx,
    FLAG_KEYS.llmVisionJudgeProvider,
    LLM_VISION_JUDGE_DEFAULT_PROVIDER,
  )
  const enabled = providerRaw !== LLM_VISION_JUDGE_OFF_VALUE
  const provider: LlmVisionJudgeProvider = isLlmVisionJudgeProvider(providerRaw)
    ? providerRaw
    : LLM_VISION_JUDGE_DEFAULT_PROVIDER
  const allowedModels = LLM_VISION_JUDGE_MODELS[provider]
  const model = await getStringFlag(
    ctx,
    FLAG_KEYS.llmVisionJudgeModel,
    allowedModels[0],
  )
  return {
    enabled,
    provider,
    model: allowedModels.includes(model) ? model : allowedModels[0],
  }
}

async function readRawFlag(ctx: ReadCtx, key: FlagKey): Promise<unknown> {
  const row = await ctx.db
    .query('featureFlags')
    .withIndex('by_key', (q) => q.eq('key', key))
    .unique()
  return row?.value
}

/**
 * Read a boolean flag. Accepts a real boolean, or the strings "true"/"false"
 * so a value typed by hand in the dashboard behaves as expected. Anything else
 * — missing row, number, object, "yes" — returns `fallback`.
 */
export async function getBooleanFlag(
  ctx: ReadCtx,
  key: FlagKey,
  fallback: boolean,
): Promise<boolean> {
  const raw = await readRawFlag(ctx, key)
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase()
    if (normalized === 'true') return true
    if (normalized === 'false') return false
  }
  return fallback
}

/**
 * Read a positive-integer flag (call caps, limits). A non-numeric, negative,
 * zero, fractional, or unsafe value returns `fallback` — a cap that silently
 * became 0 or NaN would be worse than no cap at all.
 */
export async function getPositiveIntFlag(
  ctx: ReadCtx,
  key: FlagKey,
  fallback: number,
): Promise<number> {
  const raw = await readRawFlag(ctx, key)
  const candidate =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
        ? Number.parseInt(raw.trim(), 10)
        : Number.NaN
  return Number.isSafeInteger(candidate) && candidate > 0 ? candidate : fallback
}

/** Read the publication delay strictly; missing or malformed legacy values use 24 hours. */
export async function getVideoFlywheelPublicationDelayHours(
  ctx: ReadCtx,
): Promise<number> {
  const raw = await readRawFlag(
    ctx,
    FLAG_KEYS.videoFlywheelPublicationDelayHours,
  )
  return parsePositiveIntegerHours(raw)
}

/**
 * Read a non-empty string flag (model ids). Blank or non-string returns
 * `fallback`, so an accidentally-cleared row cannot send an empty model id to a
 * provider.
 */
export async function getStringFlag(
  ctx: ReadCtx,
  key: FlagKey,
  fallback: string,
): Promise<string> {
  const raw = await readRawFlag(ctx, key)
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

// ─── Mercury writer model ────────────────────────────────────────────────────
//
// The Mercury diffusion model used by the cinematic writer and the Latin-script
// brief anchor. Flippable from the admin flags page so staging can run the
// cheaper tier and prod the better one (or vice versa) without a redeploy.
// Stored as a full model id; a value outside the known set falls back to the
// default rather than being sent to a provider that does not serve it.

// 2026-11-10: Mercury is gone (Inception free tier exhausted, OpenRouter
// delisted it), so the flag keeps its key but now picks the gateway writer:
// 1017 Fast (Baseten, ~1,480 tok/s, ~$0.07/site) or 0731 (Runware, ~280 tok/s,
// ~$0.0025/site). A stored mercury id is outside the set and falls back.
export const MERCURY_MODELS = [
  'deepseek/deepseek-v4.1-flash-1017-fast',
  'deepseek/deepseek-v4-flash-0731',
] as const
export type MercuryModel = (typeof MERCURY_MODELS)[number]
export const MERCURY_DEFAULT_MODEL: MercuryModel =
  'deepseek/deepseek-v4.1-flash-1017-fast'

function isMercuryModel(value: string): value is MercuryModel {
  return (MERCURY_MODELS as readonly string[]).includes(value)
}

export async function getMercuryModel(ctx: ReadCtx): Promise<string> {
  const raw = await getStringFlag(
    ctx,
    FLAG_KEYS.mercuryModel,
    MERCURY_DEFAULT_MODEL,
  )
  return isMercuryModel(raw) ? raw : MERCURY_DEFAULT_MODEL
}
