'use node'

import { internalAction } from './_generated/server'
import { v } from 'convex/values'

import { internal } from './_generated/api'
import {
  checkOpenRouterBalance,
  type BalanceResult,
} from './lib/openrouter_balance_shared'
import {
  sendSharedNotification,
  type NotificationSendResult,
} from './lib/slack_notifications_shared'

export type CheckBalanceResult = BalanceResult & {
  slack: NotificationSendResult
}

// Narrower than CheckBalanceResult: the handler only ever returned this
// subset of BalanceResult's fields, pre-existing and unrelated to this change.
type CheckOpenRouterBalanceHandlerResult = {
  remaining: number
  totalCredits: number
  totalUsage: number
  isLow: boolean
  threshold: number
  slack: NotificationSendResult
}

/**
 * Check OpenRouter credit balance and post a Slack notification.
 *
 * Runs as a Convex cron job (hourly, see crons.ts). Only posts when LOW (on entry, then
 * once a day) — see balanceAlertState.ts — healthy never posts, so a
 * steady status doesn't page the channel hourly. Requires these env vars
 * on the Convex deployment:
 *   - OPENROUTER_API_KEY
 *   - SLACK_BOT_TOKEN
 *   - SLACK_CHANNEL (optional, defaults to "dev")
 *
 * Set them in the Convex dashboard:
 *   https://dashboard.convex.dev/deployment/adventurous-mastiff-582/settings
 *
 * The 🚨 alert fires when the balance drops below
 * the threshold (default $5, configurable via OPENROUTER_BALANCE_THRESHOLD).
 */
const slackResultValidator = v.union(
  v.object({ sent: v.literal(true), ts: v.optional(v.string()) }),
  v.object({ sent: v.literal(false), reason: v.string() }),
)

export const checkBalance = internalAction({
  args: {
    threshold: v.optional(v.number()),
  },
  // Explicit `returns` breaks a circular type inference: the handler calls
  // `internal.balanceAlertState...`, and resolving `internal` pulls in this
  // very function's own inferred return type otherwise.
  returns: v.object({
    remaining: v.number(),
    totalCredits: v.number(),
    totalUsage: v.number(),
    isLow: v.boolean(),
    threshold: v.number(),
    slack: slackResultValidator,
  }),
  // Explicit return type (not just the `returns` validator above) is required
  // to break the same cycle on the handler itself.
  handler: async (ctx, args): Promise<CheckOpenRouterBalanceHandlerResult> => {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) {
      throw new Error('OPENROUTER_API_KEY is not set on this deployment')
    }

    const result = await checkOpenRouterBalance({
      apiKey,
      threshold: args.threshold,
    })

    const shouldNotify = await ctx.runMutation(
      internal.balanceAlertState.recordAndShouldNotify,
      { checkKey: 'openrouter', isLow: result.isLow },
    )
    const slack: NotificationSendResult = shouldNotify
      ? await sendSharedNotification(result.event, process.env)
      : { sent: false, reason: 'suppressed: healthy or already alerted today' }

    return {
      remaining: result.remaining,
      totalCredits: result.totalCredits,
      totalUsage: result.totalUsage,
      isLow: result.isLow,
      threshold: result.threshold,
      slack,
    }
  },
})
