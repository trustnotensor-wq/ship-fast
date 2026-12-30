import { internalMutation } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import { activeSubscriptionStatuses } from './lib/billing/billing_generation_quota'
import { emitFunnelEvent } from './conversionFunnel'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000

type RetentionCheck = {
  userId: string
  subscriptionCreatedAt: number
  now: number
}

type RetentionEventResult = {
  emitted30d: boolean
  emitted60d: boolean
}

/**
 * Check if a subscription has reached the 30-day or 60-day retention
 * threshold and emit the corresponding funnel event if it hasn't been
 * emitted yet. Uses the subscription's createdAt as the anchor.
 */
export async function checkRetentionAndEmit(
  ctx: MutationCtx,
  check: RetentionCheck,
): Promise<RetentionEventResult> {
  const age = check.now - check.subscriptionCreatedAt
  const shouldEmit30d = age >= THIRTY_DAYS_MS
  const shouldEmit60d = age >= SIXTY_DAYS_MS

  // Check if we already emitted the 30d/60d events for this user.
  // We use the conversionFunnelEvents table to deduplicate.
  const existingEvents = await ctx.db
    .query('conversionFunnelEvents')
    .withIndex('by_userId_createdAt', (index) =>
      index.eq('userId', check.userId),
    )
    .take(200)

  const has30d = existingEvents.some(
    (event) => event.eventStage === 'subscription_retained_30d',
  )
  const has60d = existingEvents.some(
    (event) => event.eventStage === 'subscription_retained_60d',
  )

  let emitted30d = false
  let emitted60d = false

  if (shouldEmit30d && !has30d) {
    await emitFunnelEvent(ctx, {
      eventStage: 'subscription_retained_30d',
      userId: check.userId,
      evidenceClass: 'server',
    })
    emitted30d = true
  }

  if (shouldEmit60d && !has60d) {
    await emitFunnelEvent(ctx, {
      eventStage: 'subscription_retained_60d',
      userId: check.userId,
      evidenceClass: 'server',
    })
    emitted60d = true
  }

  return { emitted30d, emitted60d }
}

/**
 * Daily cron job: scan all active subscriptions and emit retention
 * funnel events for those that have crossed the 30-day or 60-day
 * threshold. Idempotent — events are deduplicated by checking existing
 * events for the user.
 */
export const runRetentionSweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    const subscriptions = await ctx.db.query('subscriptions').take(500)

    for (const subscription of subscriptions) {
      if (!activeSubscriptionStatuses.has(subscription.status)) continue
      if (subscription.userId === undefined) continue

      await checkRetentionAndEmit(ctx, {
        userId: subscription.userId,
        subscriptionCreatedAt: subscription.createdAt,
        now,
      })
    }
  },
})

export { THIRTY_DAYS_MS, SIXTY_DAYS_MS }
