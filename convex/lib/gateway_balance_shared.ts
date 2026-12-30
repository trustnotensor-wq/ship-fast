import {
  SLACK_COLORS,
  type FetchLike,
  type NotificationEnv,
  type SharedNotificationEvent,
} from './slack_notifications_shared'

const GATEWAY_CREDITS_URL = 'https://ai-gateway.vercel.sh/v1/credits'

export type GatewayBalanceResult = {
  remaining: number
  totalUsed: number
  totalCredits: number
  isLow: boolean
  threshold: number
  event: SharedNotificationEvent
}

/**
 * Fetches the Vercel AI Gateway credit balance and builds a Slack event in the
 * same shape as the OpenRouter balance notification. The credits endpoint is
 * team-wide: it returns decimal strings.
 */
export async function checkGatewayBalance(args: {
  apiKey: string
  threshold?: number
  env?: NotificationEnv
  fetchImpl?: FetchLike
}): Promise<GatewayBalanceResult> {
  const { apiKey, env = process.env, fetchImpl = fetch } = args
  const threshold =
    args.threshold ?? Number.parseFloat(env.GATEWAY_BALANCE_THRESHOLD ?? '5')

  const response = await fetchImpl(GATEWAY_CREDITS_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!response.ok) {
    throw new Error(`AI Gateway credits returned ${response.status}`)
  }
  const body = (await response.json()) as {
    balance: string | number
    total_used: string | number
  }
  const remaining = Number(body.balance)
  const totalUsed = Number(body.total_used)
  if (!Number.isFinite(remaining) || !Number.isFinite(totalUsed)) {
    throw new Error('AI Gateway credits returned an unreadable body')
  }
  const totalCredits = remaining + totalUsed
  const pctRemaining = totalCredits > 0 ? (remaining / totalCredits) * 100 : 0
  const isLow = remaining < threshold

  const event: SharedNotificationEvent = {
    emoji: isLow ? '🚨' : '💰',
    title: isLow ? 'Vercel Gateway Balance LOW' : 'Vercel Gateway Balance',
    color: isLow ? SLACK_COLORS.BLOCKER_RED : SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      { label: 'Remaining', value: `\`$${remaining.toFixed(4)}\`` },
      { label: 'Total Credits', value: `\`$${totalCredits.toFixed(2)}\`` },
      { label: 'Total Usage', value: `\`$${totalUsed.toFixed(4)}\`` },
      { label: 'Threshold', value: `\`$${threshold.toFixed(2)}\`` },
      ...(isLow
        ? [
            {
              label: '⚠️ Status',
              value:
                'Below threshold — top up at https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway',
            },
          ]
        : [
            { label: 'Status', value: `${pctRemaining.toFixed(1)}% remaining` },
          ]),
    ],
    footer: 'Ship Fast • Vercel Gateway Balance',
  }

  return {
    remaining: Number(remaining.toFixed(4)),
    totalUsed,
    totalCredits,
    isLow,
    threshold,
    event,
  }
}
