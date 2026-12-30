import { v } from 'convex/values'

import type { QueryCtx } from './_generated/server'
import { mutation, query } from './_generated/server'
import {
  DAILY_WINDOW_MS,
  FREE_FAILED_GENERATIONS_PER_DAY,
  FREE_FAILED_GENERATIONS_PER_MONTH,
  MAX_ANON_PER_DAY,
  MAX_ANON_PER_DAY_WITH_BONUS,
  MAX_ANON_PER_MONTH,
  MAX_FREE_AUTH_PER_DAY,
  MAX_FREE_PER_MONTH,
  MONTHLY_WINDOW_MS,
} from './lib/billing/billing_constants'
import { getActiveSubscriptionsForUser } from './lib/billing/billing_generation_quota'
import {
  QUOTA_SCAN_LIMIT,
  countSessionsTowardQuota,
} from './lib/billing/billing_quota_accounting'
import { createConvexLogger } from './lib/logger'
import {
  getGenerationRoleCapabilities,
  getUserId,
} from './lib/session/session_access_helpers'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'

const logger = createConvexLogger('quota')

type QuotaPeriod = 'today' | 'this month'

type QuotaStatusResult = {
  remaining: number
  dailyLimit: number
  isAnonymous: boolean
  shareBonusClaimed: boolean
  period: QuotaPeriod
}

/*
 * Quota counting lives in `convex/lib/billing/billing_quota_accounting.ts`:
 * `countSessionsTowardQuota` excludes drafts and discounts failed generations
 * against a bounded per-window allowance. This file only supplies the window
 * slices and the caps, so the counter the user sees agrees with the gate in
 * `loadGenerationAdmission` (convex/lib/session/session_creation_helpers.ts).
 */

function getToday(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10)
}

/**
 * Quota status for a signed-in FREE user (paid/admin/pioneer are handled by
 * the callers). Counted by the userId bucket ONLY — never by IP — mirroring
 * `loadGenerationAdmission`: remaining = min(daily-left, monthly-left) against
 * MAX_FREE_AUTH_PER_DAY and MAX_FREE_PER_MONTH.
 *
 * Why not per-IP: carrier CGNAT (common on Indian mobile networks) shares one
 * IPv4 across thousands of subscribers, so an IP cap blocked brand-new
 * accounts on their first generation. The per-IP bucket applies to anonymous
 * callers only.
 */
export async function getAuthedFreeQuotaStatus(
  ctx: Pick<QueryCtx, 'db'>,
  userId: string,
  now: number,
): Promise<QuotaStatusResult> {
  const dailyCutoff = now - DAILY_WINDOW_MS
  const monthlyCutoff = now - MONTHLY_WINDOW_MS
  // One monthly-window range scan serves both counts; non-counting drafts and
  // failures are discounted while counting, AFTER the scan — see
  // QUOTA_SCAN_LIMIT for why filter must precede the cap.
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_userId_createdAt', (index) =>
      index.eq('userId', userId).gte('createdAt', monthlyCutoff),
    )
    .order('desc')
    .take(QUOTA_SCAN_LIMIT)

  const dailyCount = countSessionsTowardQuota(
    sessions.filter((session) => session.createdAt >= dailyCutoff),
    FREE_FAILED_GENERATIONS_PER_DAY,
  )
  const monthlyCount = countSessionsTowardQuota(
    sessions,
    FREE_FAILED_GENERATIONS_PER_MONTH,
  )

  const dailyLimit = MAX_FREE_AUTH_PER_DAY
  const dailyRemaining = Math.max(0, dailyLimit - dailyCount)
  const monthlyRemaining = Math.max(0, MAX_FREE_PER_MONTH - monthlyCount)
  const remaining = Math.min(dailyRemaining, monthlyRemaining)
  const period: QuotaPeriod =
    monthlyRemaining <= dailyRemaining ? 'this month' : 'today'

  if (remaining === 0) {
    logger.info('quota exhausted', {
      userId,
      dailyRemaining,
      monthlyRemaining,
      period,
    })
  }

  return {
    remaining,
    dailyLimit,
    isAnonymous: false,
    shareBonusClaimed: false,
    period,
  }
}

/**
 * Returns the daily quota status for the caller. The IP hash is computed
 * server-side in the HTTP route — never trusted from the client. When the
 * caller is authenticated (via `client.setAuth(token)`), the userId bucket
 * is used; otherwise the IP-hash bucket is used.
 *
 * Requires a server secret to prevent direct client calls.
 */
export const getQuotaStatus = query({
  args: {
    clientIpHash: v.string(),
    date: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const userId = await getUserId(ctx)
    const now = Date.now()

    if (userId !== undefined) {
      // Authenticated: count by userId only (never by IP).
      const activeSubscriptions = await getActiveSubscriptionsForUser(
        ctx,
        userId,
      )
      const isPaid = activeSubscriptions.length > 0

      // Admins and pioneers bypass the daily cap, mirroring
      // `loadGenerationAdmission` (convex/lib/session_creation_helpers.ts).
      // Without this, the UI counter would report `remaining: 0` for them
      // even though the create-session gate lets them through — surfacing a
      // false "all free generations" paywall in the dashboard prompt box.
      const { hasUnlimitedGeneration } =
        await getGenerationRoleCapabilities(ctx)
      if (isPaid || hasUnlimitedGeneration) {
        // Paid users / admins / pioneers have no daily cap — report a high
        // remaining so the counter is hidden in the UI.
        return {
          remaining: 999,
          dailyLimit: 999,
          isAnonymous: false,
          shareBonusClaimed: false,
          period: 'today',
        } satisfies QuotaStatusResult
      }

      return getAuthedFreeQuotaStatus(ctx, userId, now)
    }

    // Anonymous: count by IP hash. One monthly-window range scan serves both
    // the daily and monthly counts (dailyCutoff > monthlyCutoff); non-counting
    // drafts and failures are discounted while counting, AFTER the scan — see
    // QUOTA_SCAN_LIMIT.
    const dailyCutoff = now - DAILY_WINDOW_MS
    const anonMonthlyCutoff = now - MONTHLY_WINDOW_MS
    const countingSessions = await ctx.db
      .query('sessions')
      .withIndex('by_clientIpHash_createdAt', (index) =>
        index
          .eq('clientIpHash', args.clientIpHash)
          .gte('createdAt', anonMonthlyCutoff),
      )
      .order('desc')
      .take(QUOTA_SCAN_LIMIT)

    const dailyCount = countSessionsTowardQuota(
      countingSessions.filter((session) => session.createdAt >= dailyCutoff),
      FREE_FAILED_GENERATIONS_PER_DAY,
    )

    // Check whether the share bonus has been claimed today.
    const shareBonus = await ctx.db
      .query('shareBonuses')
      .withIndex('by_clientIpHash_date', (q) =>
        q.eq('clientIpHash', args.clientIpHash).eq('date', args.date),
      )
      .first()
    const shareBonusClaimed = shareBonus !== null

    const dailyLimit = shareBonusClaimed
      ? MAX_ANON_PER_DAY_WITH_BONUS
      : MAX_ANON_PER_DAY
    const dailyRemaining = Math.max(0, dailyLimit - dailyCount)

    // Anonymous monthly cap mirrors `loadGenerationAdmission`
    // (convex/lib/session/session_creation_helpers.ts). Same min(daily,
    // monthly) treatment as authed free users so the counter never
    // over-reports. The IP bucket is the anonymous identity only.
    const monthlyCount = countSessionsTowardQuota(
      countingSessions,
      FREE_FAILED_GENERATIONS_PER_MONTH,
    )
    const monthlyRemaining = Math.max(0, MAX_ANON_PER_MONTH - monthlyCount)

    const remaining = Math.min(dailyRemaining, monthlyRemaining)
    const period: QuotaPeriod =
      monthlyRemaining <= dailyRemaining ? 'this month' : 'today'

    if (remaining === 0) {
      logger.info('quota exhausted (anonymous)', {
        dailyRemaining,
        monthlyRemaining,
        period,
        shareBonusClaimed,
      })
    }

    return {
      remaining,
      dailyLimit,
      isAnonymous: true,
      shareBonusClaimed,
      period,
    } satisfies QuotaStatusResult
  },
})

/**
 * Live, client-callable quota status for authenticated users.
 *
 * Unlike `getQuotaStatus` (which requires a server secret and a server-computed
 * IP hash), this query is callable directly from the client via `useQuery`.
 * It returns `null` for anonymous callers — anonymous quota is tracked via
 * `getQuotaStatusLiveAnon` (keyed by IP hash).
 *
 * Reactivity: Convex auto-re-runs this query whenever:
 *   - The `sessions` table changes (a new generation is created), AND
 *   - The Clerk JWT changes (e.g. admin role is granted/revoked in Clerk).
 *
 * This means the daily-generation counter updates live without a page refresh
 * — including when an account is promoted to admin (counter disappears since
 * admins have no cap) or demoted back to free (counter reappears).
 *
 * Signed-in quota is per account (userId bucket) only — see
 * `getAuthedFreeQuotaStatus`. `clientIpHash` is accepted for backward
 * compatibility with existing clients but no longer affects the result: the
 * per-IP cap applies to anonymous callers only. The authoritative gate remains
 * `loadGenerationAdmission` in the session-creation API route.
 */
export const getQuotaStatusLive = query({
  args: {
    clientIpHash: v.optional(v.string()),
  },
  handler: async (ctx): Promise<QuotaStatusResult | null> => {
    const userId = await getUserId(ctx)
    if (userId === undefined) return null

    const now = Date.now()

    const activeSubscriptions = await getActiveSubscriptionsForUser(ctx, userId)
    const isPaid = activeSubscriptions.length > 0
    const { hasUnlimitedGeneration } = await getGenerationRoleCapabilities(ctx)

    if (isPaid || hasUnlimitedGeneration) {
      return {
        remaining: 999,
        dailyLimit: 999,
        isAnonymous: false,
        shareBonusClaimed: false,
        period: 'today',
      } satisfies QuotaStatusResult
    }

    return getAuthedFreeQuotaStatus(ctx, userId, now)
  },
})

/**
 * Live, client-callable quota status for anonymous users, keyed by IP hash.
 *
 * The `clientIpHash` is a one-way SHA-256 digest (salted in production) — it
 * cannot be reversed to the raw IP, so it is safe to pass from the client. The
 * client obtains it once via `GET /api/quota-status` (which computes it
 * server-side from request headers) and then subscribes to this query.
 *
 * Reactivity: Convex auto-re-runs this query whenever the `sessions` table
 * changes (a new generation is created on this IP) or the `shareBonuses` table
 * changes (share bonus claimed). This means the anonymous daily counter
 * updates live without a page refresh or re-fetch.
 *
 * Returns `null` if `clientIpHash` is empty.
 */
export const getQuotaStatusLiveAnon = query({
  args: {
    clientIpHash: v.string(),
  },
  handler: async (ctx, args): Promise<QuotaStatusResult | null> => {
    if (args.clientIpHash === '') return null

    const now = Date.now()
    const dailyCutoff = now - DAILY_WINDOW_MS
    const monthlyCutoff = now - MONTHLY_WINDOW_MS

    // One monthly-window range scan serves both counts; non-counting drafts
    // and failures are discounted while counting, AFTER the scan — see
    // QUOTA_SCAN_LIMIT.
    const countingSessions = await ctx.db
      .query('sessions')
      .withIndex('by_clientIpHash_createdAt', (index) =>
        index
          .eq('clientIpHash', args.clientIpHash)
          .gte('createdAt', monthlyCutoff),
      )
      .order('desc')
      .take(QUOTA_SCAN_LIMIT)

    const dailyCount = countSessionsTowardQuota(
      countingSessions.filter((session) => session.createdAt >= dailyCutoff),
      FREE_FAILED_GENERATIONS_PER_DAY,
    )

    const shareBonus = await ctx.db
      .query('shareBonuses')
      .withIndex('by_clientIpHash_date', (q) =>
        q.eq('clientIpHash', args.clientIpHash).eq('date', getToday(now)),
      )
      .first()
    const shareBonusClaimed = shareBonus !== null

    const dailyLimit = shareBonusClaimed
      ? MAX_ANON_PER_DAY_WITH_BONUS
      : MAX_ANON_PER_DAY
    const dailyRemaining = Math.max(0, dailyLimit - dailyCount)

    const monthlyCount = countSessionsTowardQuota(
      countingSessions,
      FREE_FAILED_GENERATIONS_PER_MONTH,
    )
    const monthlyRemaining = Math.max(0, MAX_ANON_PER_MONTH - monthlyCount)

    const remaining = Math.min(dailyRemaining, monthlyRemaining)
    const period: QuotaPeriod =
      monthlyRemaining <= dailyRemaining ? 'this month' : 'today'

    return {
      remaining,
      dailyLimit,
      isAnonymous: true,
      shareBonusClaimed,
      period,
    } satisfies QuotaStatusResult
  },
})

/**
 * Dev-only: mark all non-draft sessions for a given `clientIpHash` within the
 * monthly quota window as drafts so they stop counting toward the anonymous
 * daily/monthly quota. Used by the "Reset journey" dev button on localhost to
 * restore a fresh-anonymous quota state without waiting for the window to roll.
 *
 * Gated by `process.env.SHARE_BONUS_MUTATION_SECRET` — only the server-side
 * API route can call it. Never exposed to the client.
 */
export const devResetAnonQuota = mutation({
  args: {
    clientIpHash: v.string(),
    secret: v.string(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    resetCount: number
    shareBonusCleared: number
  }> => {
    // Hard environment gate: the mutation must only run on the dev Convex
    // deployment. DEV_QUOTA_RESET_ENABLED is only set to "true" in dev —
    // prod and staging leave it unset, so the mutation throws before
    // touching any data even if the secret leaks.
    if (process.env.DEV_QUOTA_RESET_ENABLED !== 'true') {
      throw new Error(
        'devResetAnonQuota is dev-only — not enabled on this deployment.',
      )
    }
    // `verifyServerSecret` rather than a direct `!==`: the direct comparison
    // passed whenever the deployment had the variable set to `""` and the
    // caller sent `""` (and is not constant-time either).
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.secret,
      'Unauthorized: dev quota reset requires server secret.',
    )
    if (args.clientIpHash === '') return { resetCount: 0, shareBonusCleared: 0 }

    const monthlyCutoff = Date.now() - MONTHLY_WINDOW_MS
    const sessions = await ctx.db
      .query('sessions')
      .withIndex('by_clientIpHash_createdAt', (index) =>
        index
          .eq('clientIpHash', args.clientIpHash)
          .gte('createdAt', monthlyCutoff),
      )
      .take(QUOTA_SCAN_LIMIT)

    let resetCount = 0
    for (const session of sessions) {
      if (session.isDraft === true) continue
      await ctx.db.patch(session._id, { isDraft: true })
      resetCount += 1
    }

    // Also clear today's share bonus so the quota returns to the base
    // daily limit (MAX_ANON_PER_DAY), not the bonus limit
    // (MAX_ANON_PER_DAY_WITH_BONUS). Without this the reset leaves the
    // user at 5/5 instead of 3/3.
    const today = getToday()
    let shareBonusCleared = 0
    let bonusCursor: string | null = null
    for (;;) {
      const bonus = await ctx.db
        .query('shareBonuses')
        .withIndex('by_clientIpHash_date', (q) =>
          q.eq('clientIpHash', args.clientIpHash).eq('date', today),
        )
        .paginate({ cursor: bonusCursor, numItems: 100 })
      for (const row of bonus.page) {
        await ctx.db.delete(row._id)
        shareBonusCleared += 1
      }
      if (!bonus.continueCursor || bonus.isDone) break
      bonusCursor = bonus.continueCursor
    }

    logger.info('dev_anon_quota_reset', {
      clientIpHash: args.clientIpHash,
      resetCount,
      shareBonusCleared,
    })

    return { resetCount, shareBonusCleared }
  },
})

export { getToday }
