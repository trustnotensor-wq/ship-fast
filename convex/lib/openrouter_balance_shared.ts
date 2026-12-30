import {
  SLACK_COLORS,
  type FetchLike,
  type NotificationEnv,
  type SharedNotificationEvent,
} from './slack_notifications_shared'

const OPENROUTER_CREDITS_URL = 'https://openrouter.ai/api/v1/credits'
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key'

type CreditsData = {
  total_credits: number
  total_usage: number
}

type KeyData = {
  label: string
  limit: number | null
  limit_remaining: number | null
  usage: number
  usage_daily: number
  usage_weekly: number
  usage_monthly: number
  is_free_tier: boolean
}

export type BalanceResult = {
  remaining: number
  totalCredits: number
  totalUsage: number
  usageDaily: number
  usageMonthly: number
  isFreeTier: boolean
  keyLimitRemaining: number | null
  isLow: boolean
  threshold: number
  event: SharedNotificationEvent
}

async function fetchOpenRouter(
  url: string,
  apiKey: string,
  fetchImpl: FetchLike,
): Promise<CreditsData | KeyData> {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })
  if (!response.ok) {
    throw new Error(`OpenRouter API ${url} returned ${response.status}`)
  }
  const body = (await response.json()) as { data: CreditsData | KeyData }
  return body.data
}

/**
 * Core logic — fetches OpenRouter balance and builds a Slack notification
 * event. Shared by the Convex cron action and the standalone check script so
 * the notification body never drifts between the two callers.
 */
export async function checkOpenRouterBalance(args: {
  apiKey: string
  threshold?: number
  env?: NotificationEnv
  fetchImpl?: FetchLike
}): Promise<BalanceResult> {
  const { apiKey, env = process.env, fetchImpl = fetch } = args
  const threshold =
    args.threshold ?? Number.parseFloat(env.OPENROUTER_BALANCE_THRESHOLD ?? '5')

  const [credits, keyInfo] = await Promise.all([
    fetchOpenRouter(
      OPENROUTER_CREDITS_URL,
      apiKey,
      fetchImpl,
    ) as Promise<CreditsData>,
    fetchOpenRouter(OPENROUTER_KEY_URL, apiKey, fetchImpl) as Promise<KeyData>,
  ])

  const totalCredits = credits.total_credits ?? 0
  const totalUsage = credits.total_usage ?? 0
  const remaining = totalCredits - totalUsage
  const usageDaily = keyInfo.usage_daily ?? 0
  const usageMonthly = keyInfo.usage_monthly ?? 0
  const isFreeTier = keyInfo.is_free_tier
  const keyLimitRemaining = keyInfo.limit_remaining

  const pctRemaining = totalCredits > 0 ? (remaining / totalCredits) * 100 : 0
  const isLow = remaining < threshold

  const event: SharedNotificationEvent = {
    emoji: isLow ? '🚨' : '💰',
    title: isLow ? 'OpenRouter Balance LOW' : 'OpenRouter Balance',
    color: isLow ? SLACK_COLORS.BLOCKER_RED : SLACK_COLORS.SUCCESS_GREEN,
    fields: [
      { label: 'Remaining', value: `\`$${remaining.toFixed(4)}\`` },
      { label: 'Total Credits', value: `\`$${totalCredits.toFixed(2)}\`` },
      { label: 'Total Usage', value: `\`$${totalUsage.toFixed(4)}\`` },
      { label: 'Usage Today', value: `\`$${usageDaily.toFixed(4)}\`` },
      {
        label: 'Usage This Month',
        value: `\`$${usageMonthly.toFixed(4)}\``,
      },
      ...(isFreeTier
        ? [{ label: 'Tier', value: 'Free tier' }]
        : [{ label: 'Tier', value: 'Paid' }]),
      ...(keyLimitRemaining !== null
        ? [
            {
              label: 'Key Limit Remaining',
              value: `\`$${keyLimitRemaining.toFixed(4)}\``,
            },
          ]
        : [{ label: 'Key Limit', value: 'Unlimited' }]),
      { label: 'Threshold', value: `\`$${threshold.toFixed(2)}\`` },
      ...(isLow
        ? [
            {
              label: '⚠️ Status',
              value: `Below threshold — top up at https://openrouter.ai/credits`,
            },
          ]
        : [
            { label: 'Status', value: `${pctRemaining.toFixed(1)}% remaining` },
          ]),
    ],
    footer: 'Ship Fast • OpenRouter Balance',
  }

  return {
    remaining: Number(remaining.toFixed(4)),
    totalCredits,
    totalUsage,
    usageDaily,
    usageMonthly,
    isFreeTier,
    keyLimitRemaining,
    isLow,
    threshold,
    event,
  }
}
