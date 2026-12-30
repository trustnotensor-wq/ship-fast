import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import {
  FREE_FAILED_GENERATIONS_PER_MONTH,
  MAX_FREE_PER_MONTH,
  MAX_PAID_PER_MONTH,
  MONTHLY_WINDOW_MS,
} from './billing_constants'
import {
  QUOTA_SCAN_LIMIT,
  countSessionsTowardQuota,
} from './billing_quota_accounting'

export const activeSubscriptionStatuses = new Set([
  'active',
  'trialing',
  'authenticated',
])

type QuotaCtx = Pick<QueryCtx | MutationCtx, 'db'>

export type GenerationQuotaSnapshot = {
  limit: number
  used: number
  remaining: number
  exhausted: boolean
  activeSubscriptionCount: number
  canRenew: boolean
}

export const getActiveSubscriptionsForUser = async (
  ctx: QuotaCtx,
  userId: string,
): Promise<Array<Doc<'subscriptions'>>> => {
  const subscriptions = await ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .take(50)

  return subscriptions
    .filter((subscription) =>
      activeSubscriptionStatuses.has(subscription.status),
    )
    .sort((left, right) => {
      const leftTime = left.updatedAt ?? left.createdAt
      const rightTime = right.updatedAt ?? right.createdAt
      return rightTime - leftTime
    })
}

export const getGenerationQuotaForUser = async (
  ctx: QuotaCtx,
  userId: string,
  now = Date.now(),
): Promise<GenerationQuotaSnapshot> => {
  const activeSubscriptions = await getActiveSubscriptionsForUser(ctx, userId)
  const activeSubscriptionCount = activeSubscriptions.length
  const limit =
    activeSubscriptionCount > 0
      ? activeSubscriptionCount * MAX_PAID_PER_MONTH
      : MAX_FREE_PER_MONTH
  const cutoff = now - MONTHLY_WINDOW_MS
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_userId_createdAt', (index) =>
      index.eq('userId', userId).gte('createdAt', cutoff),
    )
    // Bounded scan, then count — see QUOTA_SCAN_LIMIT. The previous
    // `.take(limit + 1)` capped the *rows read*, so once drafts and failed
    // generations became non-counting, a window dominated by them pushed real
    // usage past the scan edge and reported more remaining than the user had.
    .take(QUOTA_SCAN_LIMIT)
  // Failed generations are free, bounded by a per-window allowance so retries
  // cannot mint unlimited free work. Mirrors the gate in
  // `loadGenerationAdmission` (convex/lib/session/session_creation_helpers.ts)
  // so the quota the user is shown agrees with the quota that blocks them.
  const used = countSessionsTowardQuota(
    sessions,
    FREE_FAILED_GENERATIONS_PER_MONTH,
  )
  const remaining = Math.max(0, limit - used)

  return {
    limit,
    used,
    remaining,
    exhausted: remaining === 0,
    activeSubscriptionCount,
    canRenew: activeSubscriptionCount > 0 && remaining === 0,
  }
}
