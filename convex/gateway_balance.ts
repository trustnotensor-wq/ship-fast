'use node'

import { internalAction } from './_generated/server'
import { v } from 'convex/values'

import { internal } from './_generated/api'
import { checkGatewayBalance } from './lib/gateway_balance_shared'
import {
  sendSharedNotification,
  type NotificationSendResult,
} from './lib/slack_notifications_shared'

type CheckGatewayBalanceResult = {
  remaining: number
  totalCredits: number
  totalUsed: number
  isLow: boolean
  threshold: number
  slack: NotificationSendResult
}

/**
 * Check Vercel AI Gateway credit balance and post a Slack notification.
 * Hourly cron (see crons.ts). Needs AI_GATEWAY_API_KEY + SLACK_BOT_TOKEN on the
 * Convex deployment; threshold via GATEWAY_BALANCE_THRESHOLD (default $5).
 * Only posts when LOW (on entry, then once a day; healthy is silent) — see
 * balanceAlertState.ts — so a steady status doesn't page the channel hourly.
 */
const slackResultValidator = v.union(
  v.object({ sent: v.literal(true), ts: v.optional(v.string()) }),
  v.object({ sent: v.literal(false), reason: v.string() }),
)

export const checkBalance = internalAction({
  args: { threshold: v.optional(v.number()) },
  // Explicit `returns` breaks a circular type inference: the handler calls
  // `internal.balanceAlertState...`, and resolving `internal` pulls in this
  // very function's own inferred return type otherwise.
  returns: v.object({
    remaining: v.number(),
    totalCredits: v.number(),
    totalUsed: v.number(),
    isLow: v.boolean(),
    threshold: v.number(),
    slack: slackResultValidator,
  }),
  // Explicit return type (not just the `returns` validator above) is required
  // to break the same cycle on the handler itself.
  handler: async (ctx, args): Promise<CheckGatewayBalanceResult> => {
    const apiKey = process.env.AI_GATEWAY_API_KEY
    if (!apiKey) {
      throw new Error('AI_GATEWAY_API_KEY is not set on this deployment')
    }
    const result = await checkGatewayBalance({
      apiKey,
      threshold: args.threshold,
    })
    const shouldNotify = await ctx.runMutation(
      internal.balanceAlertState.recordAndShouldNotify,
      { checkKey: 'gateway', isLow: result.isLow },
    )
    const slack = shouldNotify
      ? await sendSharedNotification(result.event, process.env)
      : {
          sent: false as const,
          reason: 'suppressed: healthy or already alerted today',
        }
    return {
      remaining: result.remaining,
      totalCredits: result.totalCredits,
      totalUsed: result.totalUsed,
      isLow: result.isLow,
      threshold: result.threshold,
      slack,
    }
  },
})
