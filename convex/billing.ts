import { ConvexError, v } from 'convex/values'

import type { Doc } from './_generated/dataModel'
import { internalMutation, mutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import { emitFunnelEvent } from './conversionFunnel'
import {
  activeSubscriptionStatuses,
  getActiveSubscriptionsForUser,
  getGenerationQuotaForUser,
} from './lib/billing/billing_generation_quota'
import { createConvexLogger } from './lib/logger'
import { qualifyReferralOnPayment } from './lib/referral/referral_qualification'
import {
  sendSharedNotification,
  subscriptionCancelledEvent,
} from './lib/slack_notifications_shared'
import { matchesServerSecret, verifyServerSecret } from './lib/server_secret'

const logger = createConvexLogger('billing')

/**
 * Normalize a userId to include the Clerk issuer prefix.
 * `tokenIdentifier` format is `https://<issuer>|<subject>`. Some legacy
 * subscription/credits records were created with bare `<subject>` userIds
 * (e.g., `user_3G04...`) without the issuer prefix, causing them to not
 * match `identity.tokenIdentifier` lookups. This function auto-prefixes
 * bare userIds so both old and new records are consistently keyed.
 */
function normalizeUserId(userId: string): string {
  if (userId.includes('|')) return userId // already prefixed
  const issuerDomain = process.env.CLERK_JWT_ISSUER_DOMAIN
  if (!issuerDomain) return userId // can't prefix without issuer domain
  const issuer = issuerDomain.startsWith('http')
    ? issuerDomain.replace(/\/$/, '')
    : `https://${issuerDomain}`
  return `${issuer}|${userId}`
}

async function getUserId(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity()
  const userId = identity?.tokenIdentifier

  if (userId === undefined) {
    throw new ConvexError({
      code: 'UNAUTHENTICATED',
      message: 'Sign in to view billing details.',
    })
  }

  return userId
}

async function getActiveSubscription(
  ctx: QueryCtx | MutationCtx,
  userId: string,
) {
  const subscriptions = await getActiveSubscriptionsForUser(ctx, userId)
  return subscriptions[0] ?? null
}

async function getCredits(ctx: QueryCtx | MutationCtx, userId: string) {
  const credits = await ctx.db
    .query('customerCredits')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .first()

  return credits?.remaining ?? 0
}

async function requireBillingReadAccess(
  ctx: QueryCtx,
  requestedUserId: string,
  serverSecret?: string,
): Promise<void> {
  // Server-side callers pass the BILLING_WEBHOOK_MUTATION_SECRET. This allows
  // the Node.js server (which uses ConvexHttpClient without Clerk auth) to
  // query billing info for any userId, including opaque non-Clerk ids.
  // matchesServerSecret requires both sides to be non-empty — an empty
  // configured secret would otherwise compare equal to an empty argument and
  // make every user's billing world-readable.
  if (matchesServerSecret('BILLING_WEBHOOK_MUTATION_SECRET', serverSecret)) {
    return
  }

  // Clerk user ids include the issuer separator (|). The caller MUST be that
  // user — no bypasses for non-Clerk ids without a server secret.
  const identity = await ctx.auth.getUserIdentity()
  if (identity?.tokenIdentifier === requestedUserId) return

  // Admin users can query any billing info.
  if (identity !== null) {
    const isAdmin =
      identity.system_role === 'admin' || identity.systemRole === 'admin'
    if (isAdmin) return
  }

  throw new ConvexError({
    code: identity === null ? 'UNAUTHENTICATED' : 'FORBIDDEN',
    message: 'Billing details are available only to their owner.',
  })
}

// Omit absent period fields on patches: Convex treats undefined as an unset.
/**
 * Providers do not guarantee delivery order. A renewal (`active`, period ending
 * next month) and a cancellation (`cancelled`, period ending *last* month) can
 * arrive reversed, and applying them in arrival order would revoke a customer
 * who has already paid for the next cycle.
 *
 * An event is stale when it describes a billing period that ends strictly
 * before the one we have already recorded for that subscription. That is the
 * only ordering signal both providers give us, so the test is deliberately
 * narrow: if either side omits `currentPeriodEnd` the events are not comparable
 * and the incoming one is applied, exactly as before. This can therefore only
 * ever reject an event that is *provably* older.
 */
export function isStaleSubscriptionEvent(
  stored: { currentPeriodEnd?: number } | null,
  incoming: { currentPeriodEnd?: number },
): boolean {
  if (stored === null) return false
  if (stored.currentPeriodEnd === undefined) return false
  if (incoming.currentPeriodEnd === undefined) return false
  return incoming.currentPeriodEnd < stored.currentPeriodEnd
}

/**
 * Whop only. A redelivered `membership.activated` (status `active`) can land
 * after `membership.deactivated` for the same billing period. Both carry the
 * same period end, so `isStaleSubscriptionEvent` lets it through and Pro would
 * be granted again until that period ends.
 *
 * Whop never reopens a deactivated membership for a period it has already
 * closed: a renewal carries a strictly later period end, and a new purchase is
 * a new membership id. So a granting Whop event whose period end is the same
 * as, or earlier than, that of a stored cancelled membership is stale. Like
 * `isStaleSubscriptionEvent`, it rejects only events that are provably older:
 * without both period ends the event is applied.
 */
export function isStaleWhopReactivation(
  provider: Doc<'subscriptions'>['provider'],
  stored: Pick<Doc<'subscriptions'>, 'status' | 'currentPeriodEnd'> | null,
  incoming: { status: string; currentPeriodEnd?: number },
): boolean {
  if (provider !== 'whop') return false
  if (stored === null || stored.status !== 'cancelled') return false
  if (!activeSubscriptionStatuses.has(incoming.status)) return false
  if (stored.currentPeriodEnd === undefined) return false
  if (incoming.currentPeriodEnd === undefined) return false
  return incoming.currentPeriodEnd <= stored.currentPeriodEnd
}

function periodEndPatchFields(source: {
  currentPeriodEnd?: number
  cancelAtPeriodEnd?: boolean
}): Partial<
  Pick<Doc<'subscriptions'>, 'currentPeriodEnd' | 'cancelAtPeriodEnd'>
> {
  const fields: Partial<
    Pick<Doc<'subscriptions'>, 'currentPeriodEnd' | 'cancelAtPeriodEnd'>
  > = {}
  if (source.currentPeriodEnd !== undefined) {
    fields.currentPeriodEnd = source.currentPeriodEnd
  }
  if (source.cancelAtPeriodEnd !== undefined) {
    fields.cancelAtPeriodEnd = source.cancelAtPeriodEnd
  }
  return fields
}

async function findProviderSubscription(
  ctx: QueryCtx | MutationCtx,
  provider: Doc<'subscriptions'>['provider'],
  providerSubscriptionId: string | undefined,
): Promise<Doc<'subscriptions'> | null> {
  if (providerSubscriptionId === undefined) return null

  const candidates = await ctx.db
    .query('subscriptions')
    .withIndex('by_providerSubscriptionId', (index) =>
      index.eq('providerSubscriptionId', providerSubscriptionId),
    )
    .take(10)
  return (
    candidates.find((subscription) => subscription.provider === provider) ??
    null
  )
}

export const getSubscriptionStatus = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx)
    const subscription = await getActiveSubscription(ctx, userId)

    return {
      active: subscription !== null,
      status: subscription?.status ?? null,
      provider: subscription?.provider ?? null,
      planId: subscription?.planId ?? null,
      updatedAt: subscription?.updatedAt ?? null,
    }
  },
})

export const getCreditBalance = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getUserId(ctx)

    return {
      remaining: await getCredits(ctx, userId),
    }
  },
})

export const getBillingOverview = query({
  args: {},
  handler: async (ctx) => {
    // Return null for unauthenticated callers instead of throwing. This
    // query is subscribed live from the client via useQuery in useProStatus,
    // which gates on window.Clerk's isSignedIn — but the Convex auth token
    // (issued via Clerk's useAuth → ConvexProviderWithClerk) can lag behind
    // window.Clerk during the initial auth propagation window. Throwing
    // UNAUTHENTICATED there caused Convex to retry in a tight loop (~363
    // console errors per page load) before the token arrived. Returning null
    // matches getQuotaStatusLive's pattern: the query succeeds, useProStatus
    // sees hasPro=false, and Convex re-runs it automatically once the token
    // arrives — no error, no loop.
    const identity = await ctx.auth.getUserIdentity()
    const userId = identity?.tokenIdentifier
    if (userId === undefined) return null

    const [subscription, credits, generationQuota] = await Promise.all([
      getActiveSubscription(ctx, userId),
      getCredits(ctx, userId),
      getGenerationQuotaForUser(ctx, userId),
    ])

    return {
      userId,
      subscription: {
        active: subscription !== null,
        status: subscription?.status ?? null,
        provider: subscription?.provider ?? null,
        planId: subscription?.planId ?? null,
      },
      credits: {
        remaining: credits,
      },
      generationQuota,
      exportAccess: {
        unlocked: subscription !== null || credits > 0,
        viaSubscription: subscription !== null,
        viaCredits: subscription === null && credits > 0,
      },
      // Launch-deferred: credit packs stay hidden unless the operator opens
      // the gate explicitly (see credit-packs-gate.ts). Surfaced here so the
      // client can hide the UI without a separate round-trip.
      creditPacksEnabled:
        (process.env.BILLING_CREDIT_PACKS_ENABLED ?? '').trim() === 'true',
    }
  },
})

export const hasActiveSubscription = query({
  args: {
    userId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    await requireBillingReadAccess(ctx, userId, args.secret)
    return (await getActiveSubscription(ctx, userId)) !== null
  },
})

export const getUserCredits = query({
  args: {
    userId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    await requireBillingReadAccess(ctx, userId, args.secret)
    return await getCredits(ctx, userId)
  },
})

export const addCreditsForUser = internalMutation({
  args: {
    userId: v.string(),
    amount: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    if (args.amount <= 0) return { remaining: await getCredits(ctx, userId) }

    const now = Date.now()
    const existing = await ctx.db
      .query('customerCredits')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()

    if (existing === null) {
      const creditsId = await ctx.db.insert('customerCredits', {
        userId,
        remaining: args.amount,
        updatedAt: now,
      })
      return { creditsId, remaining: args.amount }
    }

    const remaining = existing.remaining + args.amount
    await ctx.db.patch(existing._id, { remaining, updatedAt: now })

    return { creditsId: existing._id, remaining }
  },
})

export const upsertSubscriptionForUser = internalMutation({
  args: {
    userId: v.string(),
    provider: v.union(v.literal('stripe'), v.literal('razorpay')),
    status: v.union(
      v.literal('active'),
      v.literal('trialing'),
      v.literal('authenticated'),
      v.literal('past_due'),
      v.literal('cancelled'),
      v.literal('pending'),
    ),
    planId: v.string(),
    providerSubscriptionId: v.optional(v.string()),
    providerCheckoutId: v.optional(v.string()),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    const now = Date.now()
    const existing = await findProviderSubscription(
      ctx,
      args.provider,
      args.providerSubscriptionId,
    )

    if (existing !== null) {
      await ctx.db.patch(existing._id, {
        userId,
        provider: args.provider,
        status: args.status,
        planId: args.planId,
        providerCheckoutId: args.providerCheckoutId,
        updatedAt: now,
        canceledAt: args.status === 'cancelled' ? now : undefined,
        ...periodEndPatchFields(args),
      })
      return { subscriptionId: existing._id }
    }

    const subscriptionId = await ctx.db.insert('subscriptions', {
      userId,
      provider: args.provider,
      status: args.status,
      planId: args.planId,
      providerSubscriptionId: args.providerSubscriptionId,
      providerCheckoutId: args.providerCheckoutId,
      createdAt: now,
      updatedAt: now,
      canceledAt: args.status === 'cancelled' ? now : undefined,
      currentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
    })

    return { subscriptionId }
  },
})

/**
 * Shared argument shape for checkout confirmation.
 *
 * Confirmation must NOT be callable from a browser (the insert branch would
 * let any signed-in user mint an active Pro subscription out of thin air), so
 * it is exposed two ways:
 *   - `confirmCheckoutSubscription` (internal) for Convex-side callers, and
 *   - `confirmCheckoutSubscriptionFromServer`, gated on the server secret,
 *     for the HTTP route.
 *
 * The route needs the second one: `ConvexHttpClient` can only call PUBLIC
 * functions, so pointing it at the internal reference type-errors and would
 * fail at runtime — Razorpay confirmations would silently never land.
 */
const confirmCheckoutSubscriptionArgs = {
  userId: v.string(),
  provider: v.union(v.literal('stripe'), v.literal('razorpay')),
  status: v.union(
    v.literal('active'),
    v.literal('trialing'),
    v.literal('authenticated'),
    v.literal('past_due'),
    v.literal('cancelled'),
    v.literal('pending'),
  ),
  planId: v.string(),
  providerSubscriptionId: v.string(),
  providerCheckoutId: v.optional(v.string()),
  currentPeriodEnd: v.optional(v.number()),
  cancelAtPeriodEnd: v.optional(v.boolean()),
}

type ConfirmCheckoutSubscriptionArgs = {
  userId: string
  provider: 'stripe' | 'razorpay'
  status:
    | 'active'
    | 'trialing'
    | 'authenticated'
    | 'past_due'
    | 'cancelled'
    | 'pending'
  planId: string
  providerSubscriptionId: string
  providerCheckoutId?: string
  currentPeriodEnd?: number
  cancelAtPeriodEnd?: boolean
}

async function applyCheckoutSubscription(
  ctx: MutationCtx,
  args: ConfirmCheckoutSubscriptionArgs,
) {
  {
    const userId = normalizeUserId(args.userId)
    const now = Date.now()
    const existing = await ctx.db
      .query('subscriptions')
      .withIndex('by_providerSubscriptionId', (index) =>
        index.eq('providerSubscriptionId', args.providerSubscriptionId),
      )
      .first()

    if (existing !== null) {
      // Prevent IDOR: only the original owner can update their subscription
      // record. Without this check, an authenticated attacker could call this
      // mutation with a known providerSubscriptionId and steal another user's
      // subscription by patching the userId to their own.
      if (existing.userId !== userId && existing.userId !== args.userId) {
        throw new ConvexError({
          code: 'FORBIDDEN',
          message: 'Subscription does not belong to this user.',
        })
      }
      await ctx.db.patch(existing._id, {
        provider: args.provider,
        status: args.status,
        planId: args.planId,
        providerCheckoutId: args.providerCheckoutId,
        updatedAt: now,
        canceledAt: args.status === 'cancelled' ? now : undefined,
        ...periodEndPatchFields(args),
      })
      return { subscriptionId: existing._id }
    }

    const subscriptionId = await ctx.db.insert('subscriptions', {
      userId,
      provider: args.provider,
      status: args.status,
      planId: args.planId,
      providerSubscriptionId: args.providerSubscriptionId,
      providerCheckoutId: args.providerCheckoutId,
      createdAt: now,
      updatedAt: now,
      canceledAt: args.status === 'cancelled' ? now : undefined,
      currentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
    })

    return { subscriptionId }
  }
}

export const confirmCheckoutSubscription = internalMutation({
  args: confirmCheckoutSubscriptionArgs,
  handler: (ctx, args) => applyCheckoutSubscription(ctx, args),
})

export const confirmCheckoutSubscriptionFromServer = mutation({
  args: { ...confirmCheckoutSubscriptionArgs, secret: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(
      'BILLING_WEBHOOK_MUTATION_SECRET',
      args.secret,
      'Checkout confirmation is not authorized.',
    )
    logger.info('confirmCheckoutSubscriptionFromServer', {
      userId: args.userId,
      provider: args.provider,
      planId: args.planId,
      providerSubscriptionId: args.providerSubscriptionId,
    })
    const { secret: _secret, ...rest } = args
    try {
      return await applyCheckoutSubscription(ctx, rest)
    } catch (error) {
      logger.error('confirmCheckoutSubscriptionFromServer failed', {
        userId: args.userId,
        provider: args.provider,
        providerSubscriptionId: args.providerSubscriptionId,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
      throw error
    }
  },
})

export const recordWebhookEvent = internalMutation({
  args: {
    provider: v.union(v.literal('stripe'), v.literal('razorpay')),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index
          .eq('provider', args.provider)
          .eq('idempotencyKey', args.idempotencyKey),
      )
      .first()

    if (existing !== null) {
      return { inserted: false }
    }

    await ctx.db.insert('webhookEvents', {
      provider: args.provider,
      idempotencyKey: args.idempotencyKey,
      processedAt: Date.now(),
    })

    return { inserted: true }
  },
})

/** Records GitHub's immutable delivery GUID before a webhook side effect runs. */
export const recordGitHubWebhookDelivery = mutation({
  args: { secret: v.string(), deliveryId: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(
      'GITHUB_WEBHOOK_MUTATION_SECRET',
      args.secret,
      'GitHub webhook delivery is not authorized.',
    )
    const deliveryId = args.deliveryId.trim()
    if (!deliveryId) throw new ConvexError('GitHub delivery ID is required.')

    const existing = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index.eq('provider', 'github').eq('idempotencyKey', deliveryId),
      )
      .first()
    if (existing !== null) return { inserted: false }

    await ctx.db.insert('webhookEvents', {
      provider: 'github',
      idempotencyKey: deliveryId,
      processedAt: Date.now(),
    })
    return { inserted: true }
  },
})

export const consumeCreditForExport = internalMutation({
  args: {
    userId: v.string(),
    sessionId: v.optional(v.id('sessions')),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    const existing = await ctx.db
      .query('customerCredits')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()

    if (existing === null || existing.remaining <= 0) {
      throw new ConvexError({
        code: 'INSUFFICIENT_CREDITS',
        message: 'No credits remaining.',
      })
    }

    const now = Date.now()
    const remaining = existing.remaining - 1
    await ctx.db.patch(existing._id, { remaining, updatedAt: now })

    await ctx.db.insert('creditLedger', {
      userId,
      sessionId: args.sessionId,
      amount: -1,
      balanceAfter: remaining,
      reason: 'export',
      createdAt: now,
    })

    return { creditsId: existing._id, remaining }
  },
})

export const getCreditLedger = query({
  args: {
    userId: v.string(),
    secret: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = normalizeUserId(args.userId)
    await requireBillingReadAccess(ctx, userId, args.secret)
    const limit = Math.min(args.limit ?? 50, 100)
    const transactions = await ctx.db
      .query('creditLedger')
      .withIndex('by_userId_createdAt', (index) => index.eq('userId', userId))
      .order('desc')
      .take(limit)

    const credits = await ctx.db
      .query('customerCredits')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .first()

    return {
      current: credits?.remaining ?? 0,
      history: transactions,
    }
  },
})

/**
 * Revoke access after a refund, chargeback, failed renewal or cancellation.
 *
 * Payments used to be strictly additive: `applyBillingWebhook` granted
 * subscriptions and credits, and nothing ever took them back, so a customer
 * who refunded or won a dispute kept Pro (and their credits) indefinitely.
 *
 * Resolution order: an explicit `providerSubscriptionId` wins; otherwise every
 * active subscription for `userId` on that provider is cancelled. Credits are
 * clawed back only when `creditsToRevoke` is given (refunded credit packs);
 * the balance floors at zero so a partially-spent pack cannot go negative.
 */
export const revokeBillingAccess = mutation({
  args: {
    secret: v.string(),
    provider: v.union(v.literal('stripe'), v.literal('razorpay')),
    idempotencyKey: v.string(),
    providerSubscriptionId: v.optional(v.string()),
    userId: v.optional(v.string()),
    creditsToRevoke: v.optional(v.number()),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(
      'BILLING_WEBHOOK_MUTATION_SECRET',
      args.secret,
      'Webhook mutation is not authorized.',
    )

    const idempotencyKey = args.idempotencyKey.trim()
    if (!idempotencyKey) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'Billing event identifiers must not be blank.',
      })
    }

    logger.info('revokeBillingAccess', {
      provider: args.provider,
      idempotencyKey,
      providerSubscriptionId: args.providerSubscriptionId,
      userId: args.userId,
      reason: args.reason,
      creditsToRevoke: args.creditsToRevoke,
    })

    const existingWebhook = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index
          .eq('provider', args.provider)
          .eq('idempotencyKey', idempotencyKey),
      )
      .first()
    if (existingWebhook !== null) {
      logger.info('revokeBillingAccess duplicate', {
        provider: args.provider,
        idempotencyKey,
      })
      return { processed: false, duplicate: true, revokedSubscriptions: 0 }
    }

    const now = Date.now()
    await ctx.db.insert('webhookEvents', {
      provider: args.provider,
      idempotencyKey,
      processedAt: now,
    })

    const targeted = await findProviderSubscription(
      ctx,
      args.provider,
      args.providerSubscriptionId?.trim() || undefined,
    )
    const userId = args.userId?.trim()
    const subscriptions =
      targeted !== null
        ? [targeted]
        : userId
          ? (await getActiveSubscriptionsForUser(ctx, userId)).filter(
              (subscription) => subscription.provider === args.provider,
            )
          : []

    for (const subscription of subscriptions) {
      if (subscription.status === 'cancelled') continue
      await ctx.db.patch(subscription._id, {
        status: 'cancelled',
        canceledAt: now,
        updatedAt: now,
      })
    }

    const ownerUserId = userId ?? subscriptions[0]?.userId
    const creditsToRevoke = args.creditsToRevoke
    if (
      ownerUserId !== undefined &&
      creditsToRevoke !== undefined &&
      Number.isSafeInteger(creditsToRevoke) &&
      creditsToRevoke > 0
    ) {
      const existingCredits = await ctx.db
        .query('customerCredits')
        .withIndex('by_userId', (index) => index.eq('userId', ownerUserId))
        .first()
      const balanceAfter = Math.max(
        0,
        (existingCredits?.remaining ?? 0) - creditsToRevoke,
      )
      if (existingCredits !== null) {
        await ctx.db.patch(existingCredits._id, {
          remaining: balanceAfter,
          updatedAt: now,
        })
        await ctx.db.insert('creditLedger', {
          userId: ownerUserId,
          amount: balanceAfter - existingCredits.remaining,
          balanceAfter,
          reason: `revoked:${args.reason}`,
          createdAt: now,
        })
      }
    }

    // Best-effort Slack notification when a subscription is cancelled/revoked.
    if (subscriptions.length > 0 && ownerUserId !== undefined) {
      try {
        const session = await ctx.db
          .query('sessions')
          .withIndex('by_userId', (index) => index.eq('userId', ownerUserId))
          .order('desc')
          .first()
        void sendSharedNotification(
          subscriptionCancelledEvent({
            userId: ownerUserId,
            userName: session?.ownerName,
            userEmail: session?.ownerEmail,
            provider: args.provider,
            planId: subscriptions[0]?.planId,
          }),
        ).catch(() => {})
      } catch {
        // Best-effort — never blocks the webhook response.
      }
    }

    return {
      processed: true,
      duplicate: false,
      revokedSubscriptions: subscriptions.length,
    }
  },
})

/**
 * Credit history for one customer, for support.
 *
 * Admin-only, and it answers the question support actually gets — "where did my
 * credits go?" — with the ledger rather than a bare balance. A balance alone
 * cannot distinguish a grant that never arrived from one that was spent.
 */
export const lookupCustomerCredits = query({
  args: { userId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity()
    const isAdmin =
      identity !== null &&
      (identity.system_role === 'admin' || identity.systemRole === 'admin')
    if (!isAdmin) {
      throw new ConvexError({
        code: identity === null ? 'UNAUTHENTICATED' : 'FORBIDDEN',
        message: 'Credit lookup is available to operators only.',
      })
    }

    const userId = normalizeUserId(args.userId.trim())
    if (!userId) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'A user id is required.',
      })
    }

    const limit = Math.max(1, Math.min(args.limit ?? 50, 200))
    const [credits, ledger, subscriptions] = await Promise.all([
      ctx.db
        .query('customerCredits')
        .withIndex('by_userId', (index) => index.eq('userId', userId))
        .first(),
      ctx.db
        .query('creditLedger')
        .withIndex('by_userId_createdAt', (index) => index.eq('userId', userId))
        .order('desc')
        .take(limit),
      ctx.db
        .query('subscriptions')
        .withIndex('by_userId', (index) => index.eq('userId', userId))
        .take(20),
    ])

    return {
      userId,
      remaining: credits?.remaining ?? 0,
      // Reconstructed from the ledger rather than stored, so a divergence
      // between the two is visible instead of hidden behind the balance.
      ledgerNet: ledger.reduce((total, entry) => total + entry.amount, 0),
      ledger: ledger.map((entry) => ({
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        reason: entry.reason,
        createdAt: entry.createdAt,
      })),
      subscriptions: subscriptions.map((subscription) => ({
        provider: subscription.provider,
        status: subscription.status,
        planId: subscription.planId,
        currentPeriodEnd: subscription.currentPeriodEnd ?? null,
        canceledAt: subscription.canceledAt ?? null,
      })),
    }
  },
})

export const applyBillingWebhook = mutation({
  args: {
    secret: v.string(),
    provider: v.union(
      v.literal('stripe'),
      v.literal('razorpay'),
      v.literal('whop'),
    ),
    idempotencyKey: v.string(),
    userId: v.string(),
    subscription: v.optional(
      v.object({
        status: v.union(
          v.literal('active'),
          v.literal('trialing'),
          v.literal('authenticated'),
          v.literal('past_due'),
          v.literal('cancelled'),
          v.literal('pending'),
        ),
        planId: v.string(),
        providerSubscriptionId: v.optional(v.string()),
        providerCheckoutId: v.optional(v.string()),
        currentPeriodEnd: v.optional(v.number()),
        cancelAtPeriodEnd: v.optional(v.boolean()),
      }),
    ),
    credits: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(
      'BILLING_WEBHOOK_MUTATION_SECRET',
      args.secret,
      'Webhook mutation is not authorized.',
    )

    const idempotencyKey = args.idempotencyKey.trim()
    const userId = normalizeUserId(args.userId.trim())
    const credits = args.credits
    if (!idempotencyKey || !userId) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'Billing event identifiers must not be blank.',
      })
    }

    logger.info('applyBillingWebhook', {
      provider: args.provider,
      idempotencyKey,
      userId,
      hasSubscription: args.subscription !== undefined,
      credits,
    })
    if (
      credits !== undefined &&
      (!Number.isSafeInteger(credits) || credits <= 0)
    ) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'Credit grants must be positive whole numbers.',
      })
    }

    const subscription =
      args.subscription === undefined
        ? undefined
        : {
            ...args.subscription,
            planId: args.subscription.planId.trim(),
            providerSubscriptionId:
              args.subscription.providerSubscriptionId?.trim(),
            providerCheckoutId: args.subscription.providerCheckoutId?.trim(),
          }
    if (
      subscription !== undefined &&
      (!subscription.planId ||
        subscription.providerSubscriptionId === '' ||
        subscription.providerCheckoutId === '')
    ) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'Subscription identifiers must not be blank.',
      })
    }
    if (
      subscription?.currentPeriodEnd !== undefined &&
      (!Number.isSafeInteger(subscription.currentPeriodEnd) ||
        subscription.currentPeriodEnd <= 0)
    ) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'currentPeriodEnd must be a positive millisecond timestamp.',
      })
    }
    if (subscription === undefined && credits === undefined) {
      throw new ConvexError({
        code: 'INVALID_BILLING_EVENT',
        message: 'Billing events must contain a subscription or credit grant.',
      })
    }

    const existingWebhook = await ctx.db
      .query('webhookEvents')
      .withIndex('by_provider_idempotencyKey', (index) =>
        index
          .eq('provider', args.provider)
          .eq('idempotencyKey', idempotencyKey),
      )
      .first()
    if (existingWebhook !== null) {
      logger.info('applyBillingWebhook duplicate', {
        provider: args.provider,
        idempotencyKey,
      })
      return { processed: false, duplicate: true }
    }

    const existingSubscription = await findProviderSubscription(
      ctx,
      args.provider,
      subscription?.providerSubscriptionId,
    )
    if (
      existingSubscription !== null &&
      existingSubscription.userId !== userId
    ) {
      throw new ConvexError({
        code: 'SUBSCRIPTION_OWNERSHIP_CONFLICT',
        message: 'Provider subscription already belongs to another user.',
      })
    }

    const now = Date.now()
    await ctx.db.insert('webhookEvents', {
      provider: args.provider,
      idempotencyKey,
      processedAt: now,
    })

    let referralUnlock: { referrerUserId: string } | null = null

    if (
      subscription !== undefined &&
      isStaleWhopReactivation(args.provider, existingSubscription, subscription)
    ) {
      // Recorded in `webhookEvents` above so Whop stops redelivering it, but
      // the cancelled membership, its referral and its funnel are untouched.
      logger.info('applyBillingWebhook stale whop reactivation', {
        provider: args.provider,
        idempotencyKey,
        userId,
        providerSubscriptionId: subscription.providerSubscriptionId,
        storedPeriodEnd: existingSubscription?.currentPeriodEnd ?? null,
        incomingPeriodEnd: subscription.currentPeriodEnd ?? null,
      })
      return {
        processed: true,
        duplicate: false,
        stale: true,
        referralUnlock: null,
      }
    }

    if (subscription !== undefined) {
      if (existingSubscription === null) {
        await ctx.db.insert('subscriptions', {
          userId,
          provider: args.provider,
          status: subscription.status,
          planId: subscription.planId,
          providerSubscriptionId: subscription.providerSubscriptionId,
          providerCheckoutId: subscription.providerCheckoutId,
          createdAt: now,
          updatedAt: now,
          canceledAt: subscription.status === 'cancelled' ? now : undefined,
          currentPeriodEnd: subscription.currentPeriodEnd,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        })
      } else if (
        !isStaleSubscriptionEvent(existingSubscription, subscription)
      ) {
        await ctx.db.patch(existingSubscription._id, {
          status: subscription.status,
          planId: subscription.planId,
          providerCheckoutId: subscription.providerCheckoutId,
          updatedAt: now,
          canceledAt: subscription.status === 'cancelled' ? now : undefined,
          ...periodEndPatchFields(subscription),
        })
      }
      // A stale event is still recorded in `webhookEvents` above, so the
      // provider stops redelivering it — we acknowledge receipt without
      // regressing the subscription it describes.

      // When the payer's subscription is active, attribute any referral that
      // brought them in. Returns the referrer only when their reward JUST
      // unlocked, so the server can apply the lifetime discount.
      if (activeSubscriptionStatuses.has(subscription.status)) {
        const result = await qualifyReferralOnPayment(ctx, userId)
        if (result !== null) {
          referralUnlock = { referrerUserId: result.referrerUserId }
        }

        // Emit the paid_entitlement funnel event — server-confirmed,
        // authoritative for conversion measurement — only when this
        // subscription BECOMES active. Every provider re-sends active
        // events (Whop: membership.activated plus membership.updated per
        // purchase; renewals; cancel-at-period-end flips), and emitting on
        // each one counted every sale two or more times.
        const wasActive =
          existingSubscription !== null &&
          activeSubscriptionStatuses.has(existingSubscription.status)
        if (!wasActive) {
          await emitFunnelEvent(ctx, {
            eventStage: 'paid_entitlement',
            userId,
            evidenceClass: 'server',
          })
        }
      }
    }

    if (credits !== undefined) {
      const existingCredits = await ctx.db
        .query('customerCredits')
        .withIndex('by_userId', (index) => index.eq('userId', userId))
        .first()
      const balanceAfter = (existingCredits?.remaining ?? 0) + credits
      if (existingCredits === null) {
        await ctx.db.insert('customerCredits', {
          userId,
          remaining: balanceAfter,
          updatedAt: now,
        })
      } else {
        await ctx.db.patch(existingCredits._id, {
          remaining: balanceAfter,
          updatedAt: now,
        })
      }
      await ctx.db.insert('creditLedger', {
        userId,
        amount: credits,
        balanceAfter,
        reason: 'purchase',
        createdAt: now,
      })
    }

    logger.info('applyBillingWebhook complete', {
      provider: args.provider,
      idempotencyKey,
      userId,
      referralUnlock: referralUnlock !== null,
    })
    return { processed: true, duplicate: false, referralUnlock }
  },
})

/**
 * One-time backfill: normalize legacy non-prefixed userIds in subscriptions,
 * customerCredits, and creditLedger tables to include the Clerk issuer prefix.
 * Safe to run multiple times — only patches records that lack the `|` separator.
 */
export const backfillPrefixedUserIds = internalMutation({
  args: {},
  handler: async (ctx) => {
    const issuerDomain = process.env.CLERK_JWT_ISSUER_DOMAIN
    if (!issuerDomain) {
      throw new ConvexError({
        code: 'CONFIG_ERROR',
        message: 'CLERK_JWT_ISSUER_DOMAIN is not set.',
      })
    }
    const issuer = issuerDomain.startsWith('http')
      ? issuerDomain.replace(/\/$/, '')
      : `https://${issuerDomain}`

    let patched = 0

    // Subscriptions
    const subscriptions = await ctx.db.query('subscriptions').collect()
    for (const sub of subscriptions) {
      if (sub.userId && !sub.userId.includes('|')) {
        await ctx.db.patch(sub._id, { userId: `${issuer}|${sub.userId}` })
        patched++
      }
    }

    // Customer credits
    const credits = await ctx.db.query('customerCredits').collect()
    for (const credit of credits) {
      if (credit.userId && !credit.userId.includes('|')) {
        await ctx.db.patch(credit._id, { userId: `${issuer}|${credit.userId}` })
        patched++
      }
    }

    // Credit ledger
    const ledger = await ctx.db.query('creditLedger').collect()
    for (const entry of ledger) {
      if (entry.userId && !entry.userId.includes('|')) {
        await ctx.db.patch(entry._id, { userId: `${issuer}|${entry.userId}` })
        patched++
      }
    }

    return { patched }
  },
})
