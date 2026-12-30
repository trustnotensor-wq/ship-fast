import { internalMutation } from './_generated/server'
import { v } from 'convex/values'

/** Repeat a sustained-LOW alert at most this often, so it isn't silent for weeks. */
const LOW_REPEAT_INTERVAL_MS = 24 * 60 * 60 * 1000

/**
 * Healthy balances never post (they paged #dev/#events hourly from every
 * deployment). LOW posts once on entering LOW, then at most once a day.
 */
export const shouldNotifyBalance = (
  prior: { isLow: boolean; lastNotifiedAt: number } | null,
  isLow: boolean,
  now: number,
): boolean =>
  isLow &&
  (prior === null ||
    !prior.isLow ||
    now - prior.lastNotifiedAt >= LOW_REPEAT_INTERVAL_MS)

/** Records this check's status and returns whether to post to Slack. */
export const recordAndShouldNotify = internalMutation({
  args: { checkKey: v.string(), isLow: v.boolean() },
  returns: v.boolean(),
  handler: async (ctx, { checkKey, isLow }) => {
    const now = Date.now()
    const prior = await ctx.db
      .query('balanceAlertState')
      .withIndex('by_checkKey', (q) => q.eq('checkKey', checkKey))
      .unique()

    const shouldNotify = shouldNotifyBalance(prior, isLow, now)
    const lastNotifiedAt = shouldNotify ? now : (prior?.lastNotifiedAt ?? 0)

    if (prior === null) {
      await ctx.db.insert('balanceAlertState', {
        checkKey,
        isLow,
        lastNotifiedAt,
      })
    } else if (shouldNotify || prior.isLow !== isLow) {
      await ctx.db.patch(prior._id, { isLow, lastNotifiedAt })
    }

    return shouldNotify
  },
})
