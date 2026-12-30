import { ConvexError, v } from 'convex/values'

import { internal } from './_generated/api'
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import { timingSafeEqual } from './lib/timingSafeEqual'
import {
  getOrBackfillAcquisitionAttribution,
  insertAcquisitionAttribution,
} from './lib/acquisition_attribution'
import { activeSubscriptionStatuses } from './lib/billing/billing_generation_quota'
import {
  generateReferralCode,
  normalizeReferralCode,
  REFERRAL_DISCOUNT_PERCENT,
  REFERRAL_THRESHOLD,
  referralsRemaining,
} from './lib/referral/referral_helpers'
import {
  refreshReferralReward,
  startReferralHold,
} from './lib/referral/referral_qualification'
import { REFERRAL_HOLD_MS } from './lib/billing/pro_price_book'
import { verifyServerSecret as verifySharedServerSecret } from './lib/server_secret'
import {
  sendSharedNotification,
  inviteSentEvent,
} from './lib/slack_notifications_shared'

async function requireUserId(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity()
  const userId = identity?.tokenIdentifier
  if (userId === undefined) {
    throw new ConvexError({
      code: 'UNAUTHENTICATED',
      message: 'Sign in to access referrals.',
    })
  }
  return userId
}

function requireServerSecret(secret: string) {
  const expected = process.env.BILLING_WEBHOOK_MUTATION_SECRET
  if (!expected || !timingSafeEqual(secret, expected)) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Referral server operation is not authorized.',
    })
  }
}

async function getActiveSubscriptionForUser(
  ctx: QueryCtx | MutationCtx,
  userId: string,
) {
  const subscriptions = await ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .take(20)
  return (
    subscriptions.find((subscription) =>
      activeSubscriptionStatuses.has(subscription.status),
    ) ?? null
  )
}

async function findCodeOwner(ctx: QueryCtx | MutationCtx, code: string) {
  if (!code) return null
  return await ctx.db
    .query('referralCodes')
    .withIndex('by_code', (index) => index.eq('code', code))
    .first()
}

async function ensureReferralCode(
  ctx: MutationCtx,
  userId: string,
): Promise<string> {
  const existing = await ctx.db
    .query('referralCodes')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .first()
  if (existing !== null) return existing.code

  // Generate a unique code, retrying on the unlikely collision.
  let code = generateReferralCode()
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const clash = await findCodeOwner(ctx, code)
    if (clash === null) break
    code = generateReferralCode()
  }

  await ctx.db.insert('referralCodes', {
    userId,
    code,
    createdAt: Date.now(),
  })

  // Best-effort: provision a LinkForty short link (links.ship-fast.ai/CODE)
  // for this referral code. Fire-and-forget — the referral code itself is
  // usable via ?ref=CODE even if LinkForty is down or not configured.
  if (
    process.env.LINKFORTY_ENABLED?.trim().toLowerCase() === 'true' &&
    process.env.LINKFORTY_API_URL &&
    process.env.LINKFORTY_SERVICE_USER_ID
  ) {
    void ctx.scheduler
      .runAfter(0, internal.linkforty.provisionShortLink, {
        code,
        userId,
      })
      .catch(() => {})
  }

  // Best-effort Slack notification — new referral code created.
  const identity = await ctx.auth.getUserIdentity()
  void sendSharedNotification(
    inviteSentEvent({
      referrerUserId: userId,
      referrerUserName: identity?.name ?? undefined,
      referrerUserEmail: identity?.email ?? undefined,
      code,
    }),
  ).catch(() => {})

  return code
}

/** Prefix used for synthetic userIds that represent anonymous users. */
const ANON_USER_ID_PREFIX = 'anon:'

/** Build the synthetic userId for an anonymous client. */
function anonymousUserId(anonymousClientId: string): string {
  return `${ANON_USER_ID_PREFIX}${anonymousClientId}`
}

/** Whether a userId is a synthetic anonymous one. */
function isAnonymousUserId(userId: string): boolean {
  return userId.startsWith(ANON_USER_ID_PREFIX)
}

/**
 * Server-gated: ensure an anonymous user has a referral code and return it.
 * Uses a synthetic userId (`anon:<anonymousClientId>`) so the code is stored
 * in the same `referralCodes` table. When the anonymous user later signs up,
 * `migrateAnonymousReferralCode` re-parents the code (and any referrals) to
 * their real userId.
 */
export const getOrCreateAnonymousReferralCode = mutation({
  args: {
    anonymousClientId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySharedServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)
    const clientId = args.anonymousClientId.trim()
    if (!clientId) return { code: null }
    const userId = anonymousUserId(clientId)
    const code = await ensureReferralCode(ctx, userId)
    return { code }
  },
})

/**
 * Authenticated: migrate an anonymous referral code (and any referrals) from
 * `anon:<anonymousClientId>` to the caller's real userId. Called after sign-in
 * so that referrals attributed while anonymous are visible in the dashboard.
 *
 * - If no real code exists yet, the anonymous code is re-parented (its userId
 *   is updated to the real userId). Old share links keep working.
 * - If a real code already exists, referrals pointing to the anon userId are
 *   re-pointed to the real userId, and the anonymous code row is deleted.
 * - `referralRewards` rows for the anon userId (if any) are re-parented too.
 */
export const migrateAnonymousReferralCode = mutation({
  args: {
    anonymousClientId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Same gate as its sibling `getOrCreateAnonymousReferralCode`, and for the
    // same reason: `anonymousClientId` is a browser-local value with no proof
    // attached. Being signed in was not enough — any signed-in caller could
    // guess or learn someone else's anonymousClientId and re-parent that
    // person's referral code, referrals and rewards onto their own account.
    verifySharedServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const realUserId = await requireUserId(ctx)
    const clientId = args.anonymousClientId.trim()
    if (!clientId) return { migrated: false }
    const anonUserId = anonymousUserId(clientId)
    if (!isAnonymousUserId(anonUserId)) return { migrated: false }

    const anonCode = await ctx.db
      .query('referralCodes')
      .withIndex('by_userId', (index) => index.eq('userId', anonUserId))
      .first()
    if (anonCode === null) return { migrated: false }

    const realCode = await ctx.db
      .query('referralCodes')
      .withIndex('by_userId', (index) => index.eq('userId', realUserId))
      .first()

    // Re-point all referrals from the anon userId to the real userId.
    // This runs in both branches — whether we re-parent the code or delete
    // it, the referrals must always follow the user.
    const anonReferrals = await ctx.db
      .query('referrals')
      .withIndex('by_referrer', (index) =>
        index.eq('referrerUserId', anonUserId),
      )
      .collect()
    for (const referral of anonReferrals) {
      // Close the self-referral bypass. `recordReferralSignup` compares
      // `owner.userId === referredUserId`, but an anonymous code's owner is
      // the synthetic `anon:<clientId>` id, which can never equal a Clerk
      // tokenIdentifier — so a user could grab their own anonymous referral
      // link, sign up through it, and the guard would not fire. The migration
      // is where the two identities are finally known to be the same person:
      // a referral whose referred user IS the account we are re-parenting to
      // is a self-referral and must be dropped, not re-pointed (re-pointing
      // would produce a row with referrer === referred).
      if (referral.referredUserId === realUserId) {
        await ctx.db.delete(referral._id)
        continue
      }
      await ctx.db.patch(referral._id, { referrerUserId: realUserId })
    }

    if (realCode === null) {
      // No real code yet — re-parent the anonymous code.
      await ctx.db.patch(anonCode._id, { userId: realUserId })
    } else {
      // Real code already exists — delete the anon code (referrals already
      // re-pointed above).
      await ctx.db.delete(anonCode._id)
    }

    // Re-parent any referral rewards row.
    const anonReward = await ctx.db
      .query('referralRewards')
      .withIndex('by_userId', (index) => index.eq('userId', anonUserId))
      .first()
    if (anonReward !== null) {
      const realReward = await ctx.db
        .query('referralRewards')
        .withIndex('by_userId', (index) => index.eq('userId', realUserId))
        .first()
      if (realReward === null) {
        await ctx.db.patch(anonReward._id, { userId: realUserId })
      } else {
        await ctx.db.delete(anonReward._id)
      }
    }

    return { migrated: true }
  },
})

/** Ensure the current user has a referral code and return it. */
export const getOrCreateMyReferralCode = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx)
    const code = await ensureReferralCode(ctx, userId)
    return { code }
  },
})

/** Full referral dashboard state for the current user. */
export const getMyReferralStatus = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx)

    const codeRow = await ctx.db
      .query('referralCodes')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()

    const referrals = await ctx.db
      .query('referrals')
      .withIndex('by_referrer', (index) => index.eq('referrerUserId', userId))
      .collect()

    const reward = await ctx.db
      .query('referralRewards')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()

    const qualifiedCount = referrals.filter(
      (referral) => referral.status === 'qualified',
    ).length
    const pendingCount = referrals.filter(
      (referral) => referral.status === 'pending',
    ).length
    const unlocked = reward?.unlocked ?? qualifiedCount >= REFERRAL_THRESHOLD

    const subscription = await getActiveSubscriptionForUser(ctx, userId)

    return {
      code: codeRow?.code ?? null,
      shortUrl: codeRow?.linkfortyShortUrl ?? null,
      threshold: REFERRAL_THRESHOLD,
      discountPercent: REFERRAL_DISCOUNT_PERCENT,
      qualifiedCount,
      pendingCount,
      remaining: referralsRemaining(qualifiedCount),
      unlocked,
      unlockedAt: reward?.unlockedAt ?? null,
      discountApplied:
        reward?.discountAppliedAt != null &&
        subscription !== null &&
        reward.discountSubscriptionId === subscription.providerSubscriptionId,
      discountActive: unlocked && subscription !== null,
      hasActiveSubscription: subscription !== null,
      // Sanitized list (no other user's identifiers leak — only masked emails).
      referrals: referrals
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((referral) => ({
          status: referral.status,
          email: maskEmail(referral.referredEmail),
          createdAt: referral.createdAt,
          paidAt: referral.paidAt ?? null,
          // A paid, still-pending referral counts once its hold ends.
          countsAt:
            referral.status === 'pending' && referral.paidAt !== undefined
              ? referral.paidAt + REFERRAL_HOLD_MS
              : null,
        })),
    }
  },
})

function maskEmail(email: string | undefined): string | null {
  if (!email) return null
  const [local, domain] = email.split('@')
  if (!domain) return null
  const head = local.slice(0, 2)
  return `${head}${'*'.repeat(Math.max(1, local.length - 2))}@${domain}`
}

/**
 * Record that the current (authenticated) user signed up via `code`.
 * Called by the frontend right after sign-in when a captured ?ref= code exists.
 * Trusts the authenticated tokenIdentifier; prefers the verified identity email
 * and falls back to a client-provided email only when the JWT omits it.
 */
export const recordReferralSignup = mutation({
  args: {
    code: v.string(),
    email: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const referredUserId = await requireUserId(ctx)
    const identity = await ctx.auth.getUserIdentity()
    const code = normalizeReferralCode(args.code)

    if (!code) return { recorded: false, reason: 'invalid_code' as const }

    const owner = await findCodeOwner(ctx, code)
    if (owner === null)
      return { recorded: false, reason: 'invalid_code' as const }
    if (owner.userId === referredUserId)
      return { recorded: false, reason: 'self_referral' as const }

    const existingAttribution = await getOrBackfillAcquisitionAttribution(
      ctx,
      referredUserId,
    )
    if (existingAttribution !== null)
      return { recorded: false, reason: 'already_referred' as const }

    const identityEmail =
      typeof identity?.email === 'string' ? identity.email : ''
    const emailSource = identityEmail
      ? 'identity'
      : args.email
        ? 'client'
        : 'none'
    const referredEmail =
      (identityEmail || args.email || '').trim().toLowerCase() || undefined

    const now = Date.now()
    await insertAcquisitionAttribution(ctx, {
      claimedAt: now,
      source: 'native_referral',
      sourceKey: code,
      userId: referredUserId,
    })
    await ctx.db.insert('referrals', {
      referrerUserId: owner.userId,
      referredUserId,
      code,
      referredEmail,
      emailSource,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    })

    // Edge case: the referred user already pays (e.g. ref captured after
    // checkout). Start the referral hold now so the referral is not lost; it
    // counts once the hold confirms they are still subscribed.
    const referrerJustUnlocked: string | null = null
    {
      const subscription = await getActiveSubscriptionForUser(
        ctx,
        referredUserId,
      )
      if (subscription !== null) {
        const referral = await ctx.db
          .query('referrals')
          .withIndex('by_referred', (index) =>
            index.eq('referredUserId', referredUserId),
          )
          .first()
        if (referral !== null) await startReferralHold(ctx, referral, now)
      }
    }

    return {
      recorded: true,
      reason: 'ok' as const,
      referrerJustUnlocked,
      // Always returned so the "Referral Joined" alert can name the referrer
      // (it read "unknown" unless the reward had just unlocked).
      referrerUserId: owner.userId,
    }
  },
})

/**
 * Server-gated: context needed to apply the provider discount for `userId`.
 * Returns the reward state and the user's currently active subscription.
 */
export const getDiscountApplicationContext = query({
  args: {
    secret: v.string(),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    requireServerSecret(args.secret)

    const reward = await ctx.db
      .query('referralRewards')
      .withIndex('by_userId', (index) => index.eq('userId', args.userId))
      .first()
    const subscription = await getActiveSubscriptionForUser(ctx, args.userId)

    return {
      unlocked: reward?.unlocked ?? false,
      discountPercent: reward?.discountPercent ?? REFERRAL_DISCOUNT_PERCENT,
      // Applied to THIS subscription: a referrer who cancels and
      // re-subscribes gets the discount again on the new one.
      discountApplied:
        reward?.discountAppliedAt != null &&
        subscription !== null &&
        reward.discountSubscriptionId === subscription.providerSubscriptionId,
      subscription:
        subscription === null
          ? null
          : {
              provider: subscription.provider,
              providerSubscriptionId:
                subscription.providerSubscriptionId ?? null,
              planId: subscription.planId ?? null,
            },
    }
  },
})

/** Server-gated: is `userId` eligible for the referral discount at checkout? */
export const isDiscountUnlockedForUser = query({
  args: {
    secret: v.string(),
    userId: v.string(),
  },
  handler: async (ctx, args) => {
    requireServerSecret(args.secret)
    const reward = await ctx.db
      .query('referralRewards')
      .withIndex('by_userId', (index) => index.eq('userId', args.userId))
      .first()
    return {
      unlocked: reward?.unlocked ?? false,
      discountPercent: reward?.discountPercent ?? REFERRAL_DISCOUNT_PERCENT,
    }
  },
})

/** Server-gated: record that the provider discount has been applied. */
/**
 * Atomically claim one Razorpay payment for the per-cycle referral refund
 * (UPI / e-mandate referrers). Razorpay delivers `subscription.activated` and
 * `subscription.charged` almost together and retries webhooks, so two callers
 * can reach the refund at once; the claim makes exactly one of them refund.
 * Stored in `webhookEvents` (provider razorpay, key `referral_rebate:<id>`).
 */
export const claimReferralRebate = mutation({
  args: { secret: v.string(), paymentId: v.string() },
  handler: async (ctx, { secret, paymentId }) => {
    requireServerSecret(secret)
    const id = paymentId.trim()
    if (!id) return { claimed: false }
    const idempotencyKey = `referral_rebate:${id}`
    const existing = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index.eq('provider', 'razorpay').eq('idempotencyKey', idempotencyKey),
      )
      .first()
    if (existing !== null) return { claimed: false }
    await ctx.db.insert('webhookEvents', {
      provider: 'razorpay',
      idempotencyKey,
      processedAt: Date.now(),
    })
    return { claimed: true }
  },
})

/** Undo a claim whose refund Razorpay rejected, so a later event retries it. */
export const releaseReferralRebate = mutation({
  args: { secret: v.string(), paymentId: v.string() },
  handler: async (ctx, { secret, paymentId }) => {
    requireServerSecret(secret)
    const existing = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index
          .eq('provider', 'razorpay')
          .eq('idempotencyKey', `referral_rebate:${paymentId.trim()}`),
      )
      .first()
    if (existing !== null) await ctx.db.delete(existing._id)
    return null
  },
})

export const markReferralDiscountApplied = mutation({
  args: {
    secret: v.string(),
    userId: v.string(),
    provider: v.union(
      v.literal('stripe'),
      v.literal('razorpay'),
      v.literal('whop'),
    ),
    providerDiscountId: v.string(),
    subscriptionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireServerSecret(args.secret)
    const providerDiscountId = args.providerDiscountId.trim()
    const providerSubscriptionId = args.subscriptionId?.trim()
    if (!providerDiscountId || !providerSubscriptionId) {
      throw new ConvexError({
        code: 'INVALID_REFERRAL_DISCOUNT',
        message: 'Discount and subscription identifiers are required.',
      })
    }

    const reward = await ctx.db
      .query('referralRewards')
      .withIndex('by_userId', (index) => index.eq('userId', args.userId))
      .first()
    if (reward === null || !reward.unlocked) {
      throw new ConvexError({
        code: 'REFERRAL_REWARD_LOCKED',
        message: 'Referral reward is not unlocked.',
      })
    }

    const subscriptionCandidates = await ctx.db
      .query('subscriptions')
      .withIndex('by_providerSubscriptionId', (index) =>
        index.eq('providerSubscriptionId', providerSubscriptionId),
      )
      .take(10)
    const subscription =
      subscriptionCandidates.find(
        (candidate) => candidate.provider === args.provider,
      ) ?? null
    if (
      subscription === null ||
      subscription.userId !== args.userId ||
      !activeSubscriptionStatuses.has(subscription.status)
    ) {
      throw new ConvexError({
        code: 'INVALID_REFERRAL_SUBSCRIPTION',
        message: 'Referral discount requires an active owned subscription.',
      })
    }

    if (
      reward.discountAppliedAt !== undefined &&
      reward.discountProvider === args.provider &&
      reward.discountProviderId === providerDiscountId &&
      reward.discountSubscriptionId === providerSubscriptionId
    ) {
      return { ok: true }
    }

    const now = Date.now()
    await ctx.db.patch(reward._id, {
      discountAppliedAt: now,
      discountProvider: args.provider,
      discountProviderId: providerDiscountId,
      discountSubscriptionId: providerSubscriptionId,
      updatedAt: now,
    })
    await ctx.db.patch(subscription._id, {
      referralDiscountPercent:
        reward.discountPercent ?? REFERRAL_DISCOUNT_PERCENT,
      referralDiscountAppliedAt: now,
      referralDiscountProviderId: providerDiscountId,
    })

    return { ok: true }
  },
})

/**
 * End of a referral's hold (scheduled by `startReferralHold`). The referral
 * counts only if the referred user still has an active Pro subscription; a
 * refund or cancellation inside the hold leaves it pending, and its next
 * payment starts a new hold. On the unlock transition the referrer's reward
 * is applied at their provider via `applyReferralReward`.
 */
export const confirmReferralQualification = internalMutation({
  args: { referralId: v.id('referrals') },
  handler: async (ctx, { referralId }) => {
    const referral = await ctx.db.get(referralId)
    if (
      referral === null ||
      referral.status !== 'pending' ||
      referral.paidAt === undefined
    )
      return { qualified: false, justUnlocked: false }

    const now = Date.now()
    const subscription = await getActiveSubscriptionForUser(
      ctx,
      referral.referredUserId,
    )
    if (subscription === null) {
      await ctx.db.patch(referral._id, { paidAt: undefined, updatedAt: now })
      return { qualified: false, justUnlocked: false }
    }

    await ctx.db.patch(referral._id, { status: 'qualified', updatedAt: now })
    const result = await refreshReferralReward(ctx, referral.referrerUserId)
    if (result.justUnlocked) {
      await ctx.scheduler.runAfter(0, internal.referrals.applyReferralReward, {
        userId: referral.referrerUserId,
        attempt: 0,
      })
    }
    return { qualified: true, justUnlocked: result.justUnlocked }
  },
})

/** Outcomes that a retry cannot change (the reward applies later on its own). */
const FINAL_REWARD_REASONS = new Set([
  'not_unlocked',
  'no_active_subscription',
  'already_applied',
  'whop_membership_has_promo',
  'razorpay_already_refunded',
])
const MAX_REWARD_ATTEMPTS = 5

/**
 * Apply an unlocked referrer's discount at their payment provider. The
 * provider keys live in the web server, so this calls its
 * `/api/referrals/apply-reward` route (same pattern as the flywheel screen
 * call). Retries transient failures with backoff; a referrer without a
 * subscription gets the discount when they subscribe (checkout picks the
 * referral plan) or on their next billing event.
 */
export const applyReferralReward = internalAction({
  args: { userId: v.string(), attempt: v.number() },
  handler: async (ctx, { userId, attempt }) => {
    const baseUrl = process.env.APP_BASE_URL?.replace(/\/+$/, '')
    const secret = process.env.BILLING_WEBHOOK_MUTATION_SECRET
    if (!baseUrl || !secret) {
      console.error('applyReferralReward: APP_BASE_URL or secret missing')
      return
    }
    let result: { applied?: boolean; reason?: string } = {}
    try {
      const response = await fetch(`${baseUrl}/api/referrals/apply-reward`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-billing-webhook-mutation-secret': secret,
        },
        // On the last attempt the web route alerts Slack if it still fails,
        // so an unapplied reward is never only a log line.
        body: JSON.stringify({
          userId,
          finalAttempt: attempt + 1 >= MAX_REWARD_ATTEMPTS,
        }),
        signal: AbortSignal.timeout(60_000),
      })
      result = response.ok
        ? ((await response.json()) as typeof result)
        : { applied: false, reason: `http_${response.status}` }
    } catch {
      result = { applied: false, reason: 'network_error' }
    }
    console.log('applyReferralReward', { userId, attempt, ...result })
    if (!result.applied && attempt + 1 >= MAX_REWARD_ATTEMPTS)
      console.error('applyReferralReward: retries exhausted', {
        userId,
        reason: result.reason,
      })
    if (
      !result.applied &&
      !FINAL_REWARD_REASONS.has(result.reason ?? '') &&
      attempt + 1 < MAX_REWARD_ATTEMPTS
    ) {
      await ctx.scheduler.runAfter(
        60_000 * 2 ** attempt,
        internal.referrals.applyReferralReward,
        { userId, attempt: attempt + 1 },
      )
    }
  },
})
