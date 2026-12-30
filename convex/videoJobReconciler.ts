import {
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server'
import { internal } from './_generated/api'
import { SERVER_MUTATION_SECRET_ENV } from './lib/server_secret'
import {
  FLAG_KEYS,
  getBooleanFlag,
  getPositiveIntFlag,
} from './lib/feature_flags'

/**
 * Render reconciliation.
 *
 * Video jobs are inserted with `status: 'queued'` from inside Convex
 * mutations — on generation complete and again on deploy success — but Convex
 * cannot spawn processes or open browser sockets, so those mutations cannot
 * start a render themselves. The only thing that can is the app's
 * `/api/video/trigger` route, which spawns the render worker.
 *
 * Previously the sole caller of that route was the generation handler, so
 * every job created on the deploy path sat `queued` forever. Production
 * accumulated 192 such rows and 0 posted videos.
 *
 * This reconciler closes the loop: on a slow interval it claims the oldest
 * job that has been queued long enough to have been missed, and asks the app
 * to render it. One job per tick, because the app's render queue is an
 * in-process one-at-a-time serializer and each render takes ~90s.
 */

/**
 * How long a job must sit untouched before it is considered abandoned.
 * Comfortably longer than the generation handler's own trigger (which fires
 * within seconds of the insert) so the two never race for the same job.
 */
const STALE_MS = 5 * 60 * 1000

/**
 * Fallback throttle when `videoReconciler.intervalMinutes` is unset.
 *
 * Convex cron intervals are fixed when the cron is registered — a feature flag
 * cannot change how often the cron wakes — so the schedule stays cheap and
 * frequent while this gate decides how often the reconciler may actually start
 * a render. Keep it at or above the real render duration (~2 min) or the queue
 * grows faster than it drains.
 */
const DEFAULT_INTERVAL_MINUTES = 5

/**
 * The oldest queued job nobody has picked up, or null.
 *
 * `updatedAt` is the claim marker: the generation handler's trigger path does
 * not patch it, but the render worker sets `status: 'rendering'` as soon as it
 * starts, so a job still showing the original `updatedAt` is genuinely
 * untouched.
 */
export const getAbandonedVideoJob = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    const queued = await ctx.db
      .query('videoJobs')
      .withIndex('by_status_createdAt', (q) => q.eq('status', 'queued'))
      .order('asc')
      .take(25)

    for (const job of queued) {
      const touchedAt = job.updatedAt ?? job.createdAt
      if (now - touchedAt >= STALE_MS) return job
    }
    return null
  },
})

/**
 * Reconciler switches. Read here rather than inline in the action because the
 * flag helpers need a ReadCtx, which an action does not have — the same
 * reason telemetry exposes getFlywheelConfig.
 */
export const getReconcilerConfig = internalQuery({
  args: {},
  handler: async (ctx) => ({
    // `videoFlywheel.enabled` is the master switch — the reconciler only
    // drains while BOTH flags are on, so flipping the flywheel off stops
    // stale queued jobs from rendering too.
    enabled:
      (await getBooleanFlag(ctx, FLAG_KEYS.videoReconcilerEnabled, true)) &&
      (await getBooleanFlag(ctx, FLAG_KEYS.videoFlywheelEnabled, false)),
    intervalMinutes: await getPositiveIntFlag(
      ctx,
      FLAG_KEYS.videoReconcilerIntervalMinutes,
      DEFAULT_INTERVAL_MINUTES,
    ),
  }),
})

/**
 * Claim at most one abandoned job per tick and ask the app to render it.
 *
 * Fails closed: a missing APP_BASE_URL or server secret throws rather than
 * logging and returning, because the silent variant of this bug is exactly
 * how 192 jobs went unnoticed for weeks.
 */
export const reconcileVideoJobs = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    claimed?: string
    result?: string
    reason?: string
    waitMinutes?: number
  }> => {
    const config = await ctx.runQuery(
      internal.videoJobReconciler.getReconcilerConfig,
      {},
    )
    if (!config.enabled) return { reason: 'reconciler_disabled' }

    const baseUrl = process.env.APP_BASE_URL
    const serverSecret = process.env[SERVER_MUTATION_SECRET_ENV]
    if (!baseUrl || !serverSecret) {
      throw new Error(
        `Reconciler cannot run: ${!baseUrl ? 'APP_BASE_URL' : ''}${
          !baseUrl && !serverSecret ? ' and ' : ''
        }${!serverSecret ? SERVER_MUTATION_SECRET_ENV : ''} not set on the Convex deployment.`,
      )
    }

    const job = await ctx.runQuery(
      internal.videoJobReconciler.getAbandonedVideoJob,
    )
    if (!job) return { reason: 'no_abandoned_jobs' }

    // Throttle. A render occupies the app's single render queue for ~2 min,
    // so claiming faster than the interval only grows an in-memory backlog
    // that a container restart silently drops.
    const intervalMinutes = config.intervalMinutes
    const last = await ctx.runQuery(
      internal.videoJobReconciler.getLastClaimAt,
      {},
    )
    const sinceLast = Date.now() - last
    if (last > 0 && sinceLast < intervalMinutes * 60_000) {
      return {
        reason: 'throttled',
        waitMinutes: Math.ceil((intervalMinutes * 60_000 - sinceLast) / 60_000),
      }
    }
    await ctx.runMutation(internal.videoJobReconciler.recordClaim, {})

    console.log(
      `[reconciler] claiming abandoned job ${job._id} (session ${job.sessionId}, queued since ${new Date(
        job.createdAt,
      ).toISOString()})`,
    )

    const res = await fetch(`${baseUrl}/api/video/trigger`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-server-mutation-secret': serverSecret,
      },
      body: JSON.stringify({ sessionId: job.sessionId }),
    })

    // 409 means the app already has this session in flight — nothing to do.
    // 429 means its render queue is full; the job stays queued and the next
    // tick retries.
    if (!res.ok && res.status !== 409 && res.status !== 429) {
      const body = await res.text().catch(() => '')
      console.error(
        `[reconciler] trigger failed for ${job.sessionId}: HTTP ${res.status} ${body.slice(0, 200)}`,
      )
      return { claimed: job.sessionId, result: `http_${res.status}` }
    }

    return { claimed: job.sessionId, result: `http_${res.status}` }
  },
})

/**
 * When the reconciler last claimed a job, or 0 if never. Single row: this is
 * a throttle marker, not a ledger.
 */
export const getLastClaimAt = internalQuery({
  args: {},
  handler: async (ctx): Promise<number> => {
    const row = await ctx.db
      .query('reconcileClaims')
      .withIndex('by_claimedAt', (q) => q)
      .order('desc')
      .first()
    return row?.claimedAt ?? 0
  },
})

/** Record a claim so the interval throttle can measure from it. */
export const recordClaim = internalMutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const now = Date.now()
    const existing = await ctx.db
      .query('reconcileClaims')
      .withIndex('by_claimedAt', (q) => q)
      .order('desc')
      .first()
    if (existing) {
      await ctx.db.patch(existing._id, { claimedAt: now })
      return now
    }
    await ctx.db.insert('reconcileClaims', { claimedAt: now })
    return now
  },
})
