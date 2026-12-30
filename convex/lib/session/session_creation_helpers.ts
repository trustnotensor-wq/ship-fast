import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { getModelConfigurationFailure } from '../../generationConfig'
import {
  DAILY_WINDOW_MS,
  FREE_FAILED_GENERATIONS_PER_DAY,
  FREE_FAILED_GENERATIONS_PER_MONTH,
  MAX_ANON_PER_DAY,
  MAX_ANON_PER_DAY_WITH_BONUS,
  MAX_ANON_PER_MONTH,
  MAX_FREE_AUTH_PER_DAY,
  MAX_FREE_PER_MONTH,
  MAX_PAID_PER_MONTH,
  MONTHLY_WINDOW_MS,
  RATE_WINDOW_MS,
} from '../billing/billing_constants'
import { getActiveSubscriptionsForUser } from '../billing/billing_generation_quota'
import {
  countSessionsTowardQuota,
  countsTowardGenerationRateLimit,
} from '../billing/billing_quota_accounting'
import {
  getGenerationRoleCapabilities,
  getUserEmail,
  getUserId,
  getUserName,
  hashOwnerSecret,
} from './session_access_helpers'
import { cloneCachedGeneratedArtifacts } from './session_artifact_helpers'
import { reserveDefaultDeploymentSlug } from './session_deployment_helpers'
import { recordOperationalGenerationEvent } from './session_operational_notifications'

import { matchesServerSecret, verifyServerSecret } from '../server_secret'
import {
  assertPrompt,
  createFingerprint,
  normalizeOptionalHttpsUrl,
  promptCacheDigest,
  normalizeSpaces,
} from './session_prompt_helpers'
import { DRAFT_SESSION_TTL_MS } from './session_ttl_constants'
import { FLAG_KEYS, getBooleanFlag, getStringFlag } from '../feature_flags'

type SessionCreationCtx = Pick<MutationCtx, 'db'>
type ScheduledFunctionReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]

export const SHORT_WINDOW_LIMIT = 30
export const PROMPT_CACHE_LOOKBACK_LIMIT = 12
export { DRAFT_SESSION_TTL_MS }

export async function areGenerationLimitsDisabled(
  ctx: Pick<MutationCtx, 'db'>,
): Promise<boolean> {
  return getBooleanFlag(ctx, FLAG_KEYS.limitsDisabled, false)
}

/**
 * Master kill-switch. When off, all new generation requests are rejected
 * with a maintenance error. Existing sessions continue to run.
 */
export async function isGenerationEnabled(
  ctx: Pick<MutationCtx, 'db'>,
): Promise<boolean> {
  return getBooleanFlag(ctx, FLAG_KEYS.generationEnabled, true)
}

/**
 * Paywall bypass. When on, all users get pro features regardless of
 * subscription status. Use when Stripe is down or during outages.
 */
export async function isPaywallDisabled(
  ctx: Pick<MutationCtx, 'db'>,
): Promise<boolean> {
  return getBooleanFlag(ctx, FLAG_KEYS.paywallDisabled, false)
}

/**
 * Prompt-cache session reuse. When on, anonymous users with identical
 * prompts reuse a cached session instead of generating fresh.
 */
export async function isPromptCacheEnabled(
  ctx: Pick<MutationCtx, 'db'>,
): Promise<boolean> {
  return getBooleanFlag(ctx, FLAG_KEYS.promptCacheEnabled, false)
}

/**
 * Production system prompt. When non-empty, replaces the unified
 * art-director prompt for all generations. Empty string = use default.
 */
export async function getGenerationSystemPrompt(
  ctx: Pick<MutationCtx, 'db'>,
): Promise<string> {
  return getStringFlag(ctx, FLAG_KEYS.generationSystemPrompt, '')
}

export async function findReusablePromptCacheSession(
  ctx: SessionCreationCtx,
  promptCacheKey: string,
): Promise<Doc<'sessions'> | null> {
  const candidates = await ctx.db
    .query('sessions')
    .withIndex('by_promptCacheKey', (index) =>
      index.eq('promptCacheKey', promptCacheKey),
    )
    .order('desc')
    .take(PROMPT_CACHE_LOOKBACK_LIMIT)

  return (
    candidates.find(
      (session) =>
        session.deletedAt === undefined &&
        session.isPrivate === false &&
        session.isDraft !== true &&
        (session.previewVersion ?? 0) > 0,
    ) ?? null
  )
}

export type FindIdempotentWorkspaceSessionArgs = {
  workspace: string
  prompt: string
  preferredLanguage: string
  preferredExportTarget: string
  designReferenceFingerprint?: string
  cloneUrl?: string
  engineVersion?: string
  userId?: string
  anonymousClientIdHash?: string
  clientIpHash?: string
}

export async function findIdempotentWorkspaceSession(
  ctx: SessionCreationCtx,
  args: FindIdempotentWorkspaceSessionArgs,
): Promise<Doc<'sessions'> | null> {
  const existing = await ctx.db
    .query('sessions')
    .withIndex('by_workspace', (index) => index.eq('workspace', args.workspace))
    .unique()

  if (existing === null || existing.deletedAt !== undefined) return null

  const sameOwner =
    existing.userId === args.userId &&
    existing.anonymousClientIdHash === args.anonymousClientIdHash &&
    existing.clientIpHash === args.clientIpHash
  const sameRequest =
    existing.prompt === args.prompt &&
    existing.preferredLanguage === args.preferredLanguage &&
    existing.preferredExportTarget === args.preferredExportTarget &&
    existing.designReferenceFingerprint === args.designReferenceFingerprint &&
    existing.cloneUrl === args.cloneUrl &&
    existing.engineVersion === args.engineVersion

  if (sameOwner && sameRequest) return existing

  throw new ConvexError({
    code: 'DUPLICATE_WORKSPACE',
    message:
      'This generation request was already used for a different session.',
  })
}

export type GenerationAdmissionInput = {
  userId?: string
  clientIpHash?: string
  serverSecret?: string
  now: number
  disableLimits: boolean
  /**
   * True for `admin` and `pioneer` roles. Lifts every quota/rate gate below.
   * NOT a privilege flag — this function grants no ownership, visibility,
   * paywall, or commerce bypass. Resolve it from
   * `getGenerationRoleCapabilities(ctx).hasUnlimitedGeneration`.
   */
  hasUnlimitedGeneration?: boolean
  publicPreviewMode?: boolean
}

export type GenerationAdmission = {
  quotaLimit: number
  quotaCount: number
  remaining: number
}

export async function loadGenerationAdmission(
  ctx: SessionCreationCtx,
  args: GenerationAdmissionInput,
): Promise<GenerationAdmission> {
  // Validate server secret: if the caller is a direct Convex client (not the
  // API route), clientIpHash is client-supplied and forgeable. Ignore it so
  // quota can't be bypassed by rotating fake IP hashes.
  const isServerCaller = matchesServerSecret(
    'SHARE_BONUS_MUTATION_SECRET',
    args.serverSecret,
  )
  const trustedClientIpHash = isServerCaller ? args.clientIpHash : undefined

  if (
    !args.disableLimits &&
    args.userId === undefined &&
    trustedClientIpHash === undefined
  ) {
    throw new ConvexError({
      code: 'CLIENT_IP_REQUIRED',
      message: 'Anonymous generation requires a server IP bucket.',
    })
  }

  const recentCutoff = args.now - RATE_WINDOW_MS
  const dailyCutoff = args.now - DAILY_WINDOW_MS
  const monthlyCutoff = args.now - MONTHLY_WINDOW_MS
  const lookback = MAX_PAID_PER_MONTH + SHORT_WINDOW_LIMIT + 1
  const userId = args.userId
  const userActiveSubscriptionCount =
    userId === undefined
      ? 0
      : (await getActiveSubscriptionsForUser(ctx, userId)).length
  // Quota identity: signed-in requests are counted by their userId bucket
  // ONLY; anonymous requests by their (server-derived) IP bucket ONLY.
  //
  // Signed-in users are deliberately NOT bounded by the shared IP. Mobile
  // carriers (notably in India) put thousands of subscribers behind one CGNAT
  // IPv4 address, so an IP-scoped count for authenticated users blocked
  // brand-new accounts on their FIRST generation because strangers on the same
  // carrier IP had already generated this month. Multi-account abuse is instead
  // bounded by sign-in cost (an emailed verification code per account) plus the
  // per-account daily/monthly caps. There is no lifetime allowance (spec:
  // Conversion Journey "Free allowance"). Anonymous users have no account, so
  // the IP bucket stays their abuse boundary.
  const ipSessions =
    userId === undefined && trustedClientIpHash !== undefined
      ? await ctx.db
          .query('sessions')
          .withIndex('by_clientIpHash_createdAt', (index) =>
            index.eq('clientIpHash', trustedClientIpHash),
          )
          .order('desc')
          .take(lookback)
      : []
  const userSessions =
    userId !== undefined
      ? await ctx.db
          .query('sessions')
          .withIndex('by_userId_createdAt', (index) =>
            index.eq('userId', userId),
          )
          .order('desc')
          .take(lookback)
      : []
  const sameOwnerSessionsRaw: Doc<'sessions'>[] =
    userId !== undefined ? userSessions : ipSessions
  // Drafts consume no generation work, so they must not consume quota. Failed
  // generations are also free — but ONLY against the quota counts below, which
  // discount them via a bounded per-window allowance (see
  // `countSessionsTowardQuota`). The short-window rate limit keeps counting
  // every non-draft row, failures included, so a broken prompt cannot be
  // retried in a tight loop for free: a failure that costs no quota must still
  // spend rate-limit budget, otherwise the rate limit stops being a brake on
  // session creation at all.
  const sameOwnerSessions = sameOwnerSessionsRaw.filter(
    countsTowardGenerationRateLimit,
  )
  const recentCount = sameOwnerSessions.filter(
    (session) => session.createdAt >= recentCutoff,
  ).length

  recentCount < SHORT_WINDOW_LIMIT ||
    args.disableLimits ||
    args.hasUnlimitedGeneration ||
    (() => {
      throw new ConvexError({
        code: 'RATE_LIMITED',
        message:
          'Too many generation requests. Please wait a few minutes and try again.',
      })
    })()

  const isPaid =
    userActiveSubscriptionCount > 0 || (await isPaywallDisabled(ctx))

  const monthlyLimit =
    args.userId === undefined
      ? MAX_ANON_PER_MONTH
      : isPaid
        ? userActiveSubscriptionCount * MAX_PAID_PER_MONTH
        : MAX_FREE_PER_MONTH

  // Check whether the anonymous user has claimed the share bonus today.
  // This is the only way to get the 3rd daily generation.
  const today = new Date(args.now).toISOString().slice(0, 10)
  const shareBonus =
    args.userId === undefined && trustedClientIpHash !== undefined
      ? await ctx.db
          .query('shareBonuses')
          .withIndex('by_clientIpHash_date', (q) =>
            q.eq('clientIpHash', trustedClientIpHash!).eq('date', today),
          )
          .first()
      : null
  const hasShareBonus = shareBonus !== null

  const dailyLimit =
    args.userId === undefined
      ? hasShareBonus
        ? MAX_ANON_PER_DAY_WITH_BONUS
        : MAX_ANON_PER_DAY
      : isPaid
        ? undefined
        : MAX_FREE_AUTH_PER_DAY

  const monthlyCount = countSessionsTowardQuota(
    sameOwnerSessions.filter((session) => session.createdAt >= monthlyCutoff),
    FREE_FAILED_GENERATIONS_PER_MONTH,
  )

  monthlyCount < monthlyLimit ||
    args.disableLimits ||
    args.hasUnlimitedGeneration ||
    (() => {
      throw new ConvexError({
        code: 'QUOTA_EXCEEDED',
        message: 'Monthly quota exhausted',
      })
    })()

  if (dailyLimit !== undefined) {
    const dailyCount = countSessionsTowardQuota(
      sameOwnerSessions.filter((session) => session.createdAt >= dailyCutoff),
      FREE_FAILED_GENERATIONS_PER_DAY,
    )

    dailyCount < dailyLimit ||
      args.disableLimits ||
      args.hasUnlimitedGeneration ||
      (() => {
        if (args.userId === undefined) {
          throw new ConvexError({
            code: hasShareBonus
              ? 'ANON_DAILY_EXHAUSTED'
              : 'ANON_DAILY_LIMIT_REACHED',
            message: hasShareBonus
              ? 'Anonymous daily quota exhausted. Sign in to get 2 more free generations.'
              : 'Anonymous daily quota exhausted. Share on social media for +1 free generation.',
          })
        }
        throw new ConvexError({
          code: 'AUTH_DAILY_LIMIT_REACHED',
          message:
            'Daily limit reached. Come back tomorrow, or upgrade for unlimited daily generations.',
        })
      })()
  }

  return {
    quotaLimit: monthlyLimit,
    quotaCount: monthlyCount,
    remaining: Math.max(0, monthlyLimit - monthlyCount - 1),
  }
}

export type CreateGenerationSessionInput = {
  prompt: string
  preferredLanguage: string
  preferredExportTarget: string
  workspace: string
  anonymousOwnerSecret?: string
  anonymousClientId?: string
  clientIpHash?: string
  serverSecret?: string
  designReferenceUrls?: string[]
  designReferenceNotes?: string
  designReferenceUrl?: string
  moodboardExtractionStatus?: 'ready' | 'unavailable'
  moodboard?: {
    tone?: 'calm-minimal' | 'editorial' | 'playful' | 'bold' | 'premium'
    colorTreatment?: 'neutral' | 'warm' | 'cool' | 'muted' | 'high-contrast'
    typography?:
      | 'clean-sans'
      | 'editorial-serif'
      | 'expressive-display'
      | 'technical-mono'
      | 'mixed'
    density?: 'compact' | 'balanced' | 'airy'
    imagery?:
      | 'photographic'
      | 'illustrated'
      | 'abstract-textural'
      | 'product-interface'
      | 'none'
    direction?: string
  }
  cloneUrl?: string
  engineVersion?: string
  isDraft?: boolean
  /**
   * Optional visibility override (PRODUCT-SPEC.md item #5: Public/private
   * session toggle). When omitted, visibility is derived from subscription
   * status. When `true`, the session is private — rejected for non-pro,
   * non-admin callers. When `false`, the session is public regardless of plan.
   */
  makePrivate?: boolean
  acquisitionUtm?: { source: string; medium?: string; campaign?: string }
  /**
   * When true, skips idempotent workspace lookup and prompt-cache reuse so a
   * fresh session is always created. Used by admin-only regenerate.
   */
  forceFresh?: boolean
}

export type CreateGenerationSessionReferences = {
  sendOperationalNotification: ScheduledFunctionReference
  deleteDraftSessionIfStillDraft: ScheduledFunctionReference
}

export type CreateGenerationSessionResult = {
  sessionId: Id<'sessions'>
  cached: boolean
  remaining?: number
  idempotent?: boolean
  reused?: boolean
  cloned?: boolean
}

export async function createGenerationSession(
  ctx: MutationCtx,
  args: CreateGenerationSessionInput,
  references: CreateGenerationSessionReferences,
): Promise<CreateGenerationSessionResult> {
  // Server-only. The LLM content classifier runs in the HTTP route
  // (`/api/sessions/create`) — a Convex mutation cannot make an outbound
  // model call — so leaving this mutation public meant any signed-in user
  // could call it directly and get generation with nothing but the
  // deterministic regex between them and the model.
  verifyServerSecret(
    'SHARE_BONUS_MUTATION_SECRET',
    args.serverSecret,
    'Sessions must be created through the API route.',
  )

  const disableLimits = await areGenerationLimitsDisabled(ctx)

  // Master kill-switch — reject all new generations when off.
  const generationEnabled = await isGenerationEnabled(ctx)
  if (!generationEnabled) {
    throw new ConvexError({
      code: 'GENERATION_DISABLED',
      message:
        'Generation is temporarily disabled for maintenance. Please try again in a few minutes.',
    })
  }

  // Paywall bypass — when on, all users get pro features.
  const paywallDisabled = await isPaywallDisabled(ctx)

  const prompt = args.prompt.trim()
  const isDraft = args.isDraft === true
  const userId = await getUserId(ctx)
  const ownerEmail = userId === undefined ? undefined : await getUserEmail(ctx)
  const ownerName = userId === undefined ? undefined : await getUserName(ctx)
  // One identity read resolves both role capabilities. `isAdmin` stays admin
  // only (privilege); `hasUnlimitedGeneration` covers admin AND pioneer
  // (quota). Keeping them separate is what stops a pioneer account from
  // inheriting the private-visibility entitlement below.
  const roleCapabilities =
    userId === undefined
      ? { isAdmin: false, hasUnlimitedGeneration: false, isReelCapture: false }
      : await getGenerationRoleCapabilities(ctx)
  const isAdmin = roleCapabilities.isAdmin
  // Visibility defaults to a product entitlement: pro = private, free/anon =
  // public. The optional `makePrivate` override (PRODUCT-SPEC.md item #5)
  // lets a pro user publish or a pro user explicitly confirm private. Setting
  // private requires an active subscription or admin — a free caller sending
  // makePrivate=true is silently downgraded to public (the default).
  const hasActiveSubscription =
    userId !== undefined &&
    (await getActiveSubscriptionsForUser(ctx, userId)).length > 0
  const isPro = hasActiveSubscription || paywallDisabled
  const isPrivate =
    args.makePrivate === true
      ? isPro || isAdmin
      : args.makePrivate === false
        ? false
        : isPro

  const anonOwnerSecretHash =
    userId === undefined && args.anonymousOwnerSecret !== undefined
      ? await hashOwnerSecret(args.anonymousOwnerSecret)
      : undefined
  const anonymousClientIdHash =
    userId === undefined && args.anonymousClientId !== undefined
      ? await hashOwnerSecret(args.anonymousClientId)
      : undefined
  // Always record clientIpHash on every session (anon + auth). The HTTP route
  // derives it server-side from request headers, so it is unforgeable. Anon
  // quota is counted by this IP bucket in loadGenerationAdmission; on auth
  // sessions it is kept for abuse forensics only — signed-in quota is counted
  // per userId (shared CGNAT IPs must not block new accounts).
  // Only persist the IP hash when it came from the API route. An untrusted
  // caller could otherwise stamp a victim network's hash onto its own
  // sessions and burn that network's monthly quota.
  const clientIpHash = matchesServerSecret(
    'SHARE_BONUS_MUTATION_SECRET',
    args.serverSecret,
  )
    ? args.clientIpHash
    : undefined
  const now = Date.now()

  assertPrompt(prompt)

  const designReferenceUrls = (args.designReferenceUrls ?? [])
    .slice(0, 4)
    .map((url) => normalizeOptionalHttpsUrl(url, 'Design reference URL'))
    .filter((url): url is string => url !== undefined)
  const designReferenceNotes = normalizeSpaces(
    args.designReferenceNotes ?? '',
  ).slice(0, 800)
  const designReferenceUrl = normalizeOptionalHttpsUrl(
    args.designReferenceUrl,
    'Moodboard URL',
  )
  const moodboard = args.moodboard
  const cloneUrl = normalizeOptionalHttpsUrl(args.cloneUrl, 'cloneUrl')
  const designReferenceFingerprint = createFingerprint([
    ...designReferenceUrls,
    designReferenceUrl ?? '',
    cloneUrl ?? '',
    designReferenceNotes,
    JSON.stringify(moodboard ?? {}),
  ])
  // Digest, not the normalized prompt: the stored key must be non-reversible.
  const promptCacheKey = await promptCacheDigest(prompt, args.preferredLanguage)
  const idempotentSession = args.forceFresh
    ? null
    : await findIdempotentWorkspaceSession(ctx, {
        workspace: args.workspace,
        prompt,
        preferredLanguage: args.preferredLanguage,
        preferredExportTarget: args.preferredExportTarget,
        designReferenceFingerprint,
        cloneUrl,
        engineVersion: args.engineVersion,
        userId,
        anonymousClientIdHash,
        clientIpHash,
      })

  if (idempotentSession !== null) {
    if (idempotentSession.isDraft === true && !isDraft) {
      await ctx.db.patch(idempotentSession._id, {
        isDraft: false,
        updatedAt: now,
      })
    }

    return {
      sessionId: idempotentSession._id,
      cached: (idempotentSession.previewVersion ?? 0) > 0,
      idempotent: true,
    }
  }

  // Whole-session reuse (return/clone a finished public preview verbatim) is the
  // default for any public, non-reference, anonymous prompt: we always reuse a
  // ready public preview for the same prompt+language. The per-prompt content
  // cache still makes fresh generations cheap; the per-session seed re-randomizes
  // layout so unseen prompts still vary.
  const canUsePromptCache =
    !args.forceFresh &&
    designReferenceFingerprint === undefined &&
    isPrivate === false &&
    userId === undefined &&
    (await isPromptCacheEnabled(ctx))
  const cachedSession = canUsePromptCache
    ? await findReusablePromptCacheSession(ctx, promptCacheKey)
    : null

  // No-ownership replay: an anonymous viewer (no owner secret) reuses the ready
  // public preview as-is — no new session and no quota spend. A requester with an
  // owner secret instead gets their own clone below (so they can edit/deploy it).
  if (cachedSession !== null && args.anonymousOwnerSecret === undefined) {
    await recordOperationalGenerationEvent(
      ctx,
      {
        sessionId: cachedSession._id,
        eventType: 'cache_hit',
        message: 'Duplicate prompt reused existing generated session',
        cacheHit: true,
        provider: 'prompt-cache',
        userId,
        anonymousClientIdHash,
      },
      references.sendOperationalNotification,
    )
    return { sessionId: cachedSession._id, cached: true, reused: true }
  }

  const admission = await loadGenerationAdmission(ctx, {
    userId,
    clientIpHash,
    serverSecret: args.serverSecret,
    now,
    disableLimits,
    hasUnlimitedGeneration: roleCapabilities.hasUnlimitedGeneration,
  })

  const sessionId = await ctx.db.insert('sessions', {
    ...(roleCapabilities.isReelCapture ? { showcaseExcluded: true } : {}),
    userId,
    ownerEmail,
    ownerName,
    anonOwnerSecretHash,
    anonymousClientIdHash,
    clientIpHash,
    workspace: args.workspace,
    prompt,
    status: 'queued',
    preferredLanguage: args.preferredLanguage,
    preferredExportTarget: args.preferredExportTarget,
    designReferenceUrls,
    designReferenceNotes,
    designReferenceUrl,
    moodboardExtractionStatus: args.moodboardExtractionStatus,
    moodboard,
    cloneUrl,
    // A clone request is a verbatim scrape — mark it immediately so the AI
    // generation path (startGeneration) is skipped from the start; the clone
    // job owns the preview. (Without this, AI gen races the scrape.)
    cloneMode: cloneUrl !== undefined ? true : undefined,
    designReferenceFingerprint,
    promptCacheKey,
    engineVersion: args.engineVersion,
    acquisitionUtm: args.acquisitionUtm,
    isPrivate,
    isDraft,
    previewVersion: 0,
    createdAt: now,
    updatedAt: now,
  })

  // Draft sessions are speculative and never start generation. Schedule a
  // one-shot cleanup DRAFT_SESSION_TTL_MS later: if the session is still a
  // draft at that point (never promoted by a real submission), it is
  // hard-deleted along with its graph. If it was promoted, the scheduled job
  // is a no-op.
  if (isDraft) {
    await ctx.scheduler.runAfter(
      DRAFT_SESSION_TTL_MS,
      references.deleteDraftSessionIfStillDraft,
      { sessionId },
    )
  }

  const homepageTaskId = await ctx.db.insert('tasks', {
    sessionId,
    taskKey: 'homepage',
    title: 'Generate homepage',
    status: 'pending',
    order: 0,
    createdAt: now,
    updatedAt: now,
  })

  await ctx.db.insert('generationEvents', {
    sessionId,
    eventType: 'queued',
    message: 'Generation queued',
    createdAt: now,
  })

  await reserveDefaultDeploymentSlug(ctx, prompt, sessionId)

  if (cachedSession !== null && args.anonymousOwnerSecret !== undefined) {
    const cloned = await cloneCachedGeneratedArtifacts(ctx, {
      cachedSession,
      targetSessionId: sessionId,
      userId,
      anonymousClientIdHash,
      now,
      sendOperationalNotification: references.sendOperationalNotification,
    })

    if (cloned) {
      return {
        sessionId,
        cached: true,
        cloned: true,
        remaining: admission.remaining,
      }
    }
  }

  const modelConfigurationFailure = getModelConfigurationFailure()
  if (modelConfigurationFailure !== null) {
    await ctx.db.patch(sessionId, {
      status: 'failed',
      errorCode: 'GENERATION_CONFIG_MISSING',
      errorMessage: modelConfigurationFailure,
      updatedAt: now,
    })
    await ctx.db.patch(homepageTaskId, {
      status: 'failed',
      errorMessage: modelConfigurationFailure,
      updatedAt: now,
    })
    await ctx.db.insert('generationEvents', {
      sessionId,
      eventType: 'failed',
      message: modelConfigurationFailure,
      createdAt: now,
    })
    await ctx.db.insert('generationEvents', {
      sessionId,
      eventType: 'generation_failed',
      message: modelConfigurationFailure,
      createdAt: now,
      elapsedMs: 0,
      error: modelConfigurationFailure,
    })

    return {
      sessionId,
      cached: false,
      remaining: admission.remaining,
    }
  }

  // Generation is now kicked off by the VPS API route after session
  // admission — Convex no longer schedules a generation action.

  return {
    sessionId,
    cached: false,
    remaining: admission.remaining,
  }
}
