import type { Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { activeSubscriptionStatuses } from '../billing/billing_generation_quota'
import {
  paywallTriggeredEvent,
  sendSharedNotification,
} from '../slack_notifications_shared'
import { resolveExportPaywall } from './export_entitlement_decision.ts'
import { areExportPaywallsDisabled } from './export_paywall.ts'
import type { ExportEntitlement } from './export_types.ts'

/**
 * Resolve the branches of the shared paywall chain that need no database
 * reads — disabled paywall / admin bypass and anonymous. Returns
 * `{ userId }` (the input narrowed to `string`) when the decision depends on
 * subscription or credit rows the caller must load, so callers can narrow via
 * `'userId' in result`.
 */
const resolveExportEntitlementPreDb = (
  userId: string | undefined,
  isAdmin: boolean,
): ExportEntitlement | { userId: string } => {
  const decision = resolveExportPaywall({
    paywallDisabled: areExportPaywallsDisabled(),
    adminBypass: isAdmin,
    userId,
  })
  if (decision.reason === 'paywall_disabled') {
    return {
      status: 'ready',
      requiresPayment: false,
      entitlement: 'disabled_paywall',
    }
  }
  if (decision.reason === 'anonymous') {
    return {
      status: 'payment_required',
      requiresPayment: true,
      entitlement: 'anonymous',
      // Callers fill `message` with their surface-specific copy.
      message: '',
    }
  }
  // The chain only reaches this point when a userId was supplied.
  return { userId: userId ?? '' }
}

export async function getExportEntitlement(
  ctx: Pick<MutationCtx, 'db'>,
  userId: string | undefined,
  sessionId: Id<'sessions'>,
  isAdmin = false,
  userInfo?: { userName?: string; userEmail?: string },
): Promise<ExportEntitlement> {
  const preDb = resolveExportEntitlementPreDb(userId, isAdmin)
  if (!('userId' in preDb)) {
    if (preDb.entitlement === 'anonymous') {
      // Best-effort Slack notification — paywall hit by anonymous user.
      void sendSharedNotification(
        paywallTriggeredEvent({
          sessionId,
          entitlement: 'anonymous',
          reason: 'Anonymous user attempted export without subscription',
        }),
      ).catch(() => {})
      return {
        ...preDb,
        message:
          'Sign in and subscribe to Pro or purchase download credits to export ZIP files.',
      }
    }
    return preDb
  }

  const subscriptions = await ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (index) => index.eq('userId', preDb.userId))
    .take(20)
  const activeSubscription = subscriptions.find((subscription) =>
    activeSubscriptionStatuses.has(subscription.status),
  )

  const credits = await ctx.db
    .query('customerCredits')
    .withIndex('by_userId', (index) => index.eq('userId', preDb.userId))
    .first()

  const decision = resolveExportPaywall({
    userId: preDb.userId,
    subscriptionStatus: activeSubscription?.status ?? null,
    creditsRemaining: credits?.remaining,
  })

  if (decision.reason === 'subscription') {
    return {
      status: 'ready',
      requiresPayment: false,
      entitlement: 'subscription',
    }
  }

  if (
    decision.reason === 'credits' &&
    decision.consumeCredit &&
    credits !== null
  ) {
    const now = Date.now()
    const remainingCredits = credits.remaining - 1
    await ctx.db.patch(credits._id, {
      remaining: remainingCredits,
      updatedAt: now,
    })
    await ctx.db.insert('creditLedger', {
      userId: credits.userId,
      sessionId,
      amount: -1,
      balanceAfter: remainingCredits,
      reason: 'export',
      createdAt: now,
    })

    return {
      status: 'ready',
      requiresPayment: false,
      entitlement: 'credits',
      remainingCredits,
    }
  }

  // Best-effort Slack notification — authenticated user without subscription.
  void sendSharedNotification(
    paywallTriggeredEvent({
      userId: preDb.userId,
      userName: userInfo?.userName,
      userEmail: userInfo?.userEmail,
      sessionId,
      entitlement: 'payment_required',
      reason: 'Authenticated user has no active subscription or credits',
    }),
  ).catch(() => {})

  return {
    status: 'payment_required',
    requiresPayment: true,
    entitlement: 'payment_required',
    message:
      'Subscribe to Pro or purchase download credits to export ZIP files.',
  }
}

/**
 * Read-only entitlement check — mirrors `getExportEntitlement` but does NOT
 * consume credits. Used by lakebed deploy (and other non-download actions) to
 * gate access without spending a credit. Returns the same `ExportEntitlement`
 * shape so callers can reuse the same `payment_required` / `ready` branching.
 */
export async function checkExportEntitlementReadOnly(
  ctx: Pick<QueryCtx, 'db'>,
  userId: string | undefined,
  isAdmin = false,
): Promise<ExportEntitlement> {
  const preDb = resolveExportEntitlementPreDb(userId, isAdmin)
  if (!('userId' in preDb)) {
    if (preDb.entitlement === 'anonymous') {
      return {
        ...preDb,
        message:
          'Sign in and subscribe to Pro or purchase download credits to deploy to Lakebed.',
      }
    }
    return preDb
  }

  const subscriptions = await ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (index) => index.eq('userId', preDb.userId))
    .take(20)
  const activeSubscription = subscriptions.find((subscription) =>
    activeSubscriptionStatuses.has(subscription.status),
  )

  const credits = await ctx.db
    .query('customerCredits')
    .withIndex('by_userId', (index) => index.eq('userId', preDb.userId))
    .first()

  const decision = resolveExportPaywall({
    userId: preDb.userId,
    subscriptionStatus: activeSubscription?.status ?? null,
    creditsRemaining: credits?.remaining,
  })

  if (decision.reason === 'subscription') {
    return {
      status: 'ready',
      requiresPayment: false,
      entitlement: 'subscription',
    }
  }

  if (decision.reason === 'credits' && credits !== null) {
    return {
      status: 'ready',
      requiresPayment: false,
      entitlement: 'credits',
      remainingCredits: credits.remaining,
    }
  }

  return {
    status: 'payment_required',
    requiresPayment: true,
    entitlement: 'payment_required',
    message:
      'Subscribe to Pro or purchase download credits to deploy to Lakebed.',
  }
}
