#!/usr/bin/env node

/**
 * Check OpenRouter credit balance and post a Slack notification.
 *
 * Usage:
 *   infisical run --env=dev -- node scripts/check-openrouter-balance.mjs
 *   infisical run --env=dev -- node scripts/check-openrouter-balance.mjs --threshold=5
 *
 * Env:
 *   OPENROUTER_API_KEY  — OpenRouter API key (required)
 *   SLACK_BOT_TOKEN     — Slack bot token (required for notification)
 *   SLACK_CHANNEL        — Slack channel (default: dev)
 *   OPENROUTER_BALANCE_THRESHOLD — alert if remaining below this (default: 5)
 *
 * Exit codes:
 *   0 — balance is above threshold (or notification sent successfully)
 *   1 — error fetching balance or sending notification
 */

import { checkOpenRouterBalance } from '../convex/lib/openrouter_balance_shared.ts'
import { sendSharedNotification } from '../convex/lib/slack_notifications_shared.ts'

function parseArgs(argv) {
  const args = { threshold: undefined }
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--threshold=')) {
      args.threshold = Number.parseFloat(arg.slice('--threshold='.length))
    }
  }
  return args
}

async function main() {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    console.error('OPENROUTER_API_KEY is required')
    process.exit(1)
  }

  const args = parseArgs(process.argv)

  const result = await checkOpenRouterBalance({
    apiKey,
    threshold: args.threshold,
    env: process.env,
  })

  console.log(
    JSON.stringify(
      {
        totalCredits: result.totalCredits,
        totalUsage: result.totalUsage,
        remaining: result.remaining.toFixed(4),
        usageDaily: result.usageDaily.toFixed(4),
        usageMonthly: result.usageMonthly.toFixed(4),
        isFreeTier: result.isFreeTier,
        keyLimitRemaining: result.keyLimitRemaining,
        threshold: result.threshold,
        isLow: result.isLow,
      },
      null,
      2,
    ),
  )

  const slack = await sendSharedNotification(result.event, process.env)
  if (!slack.sent) {
    console.error('Slack notification failed:', slack.reason)
    process.exit(1)
  }

  console.log(`✅ Slack notification sent (${result.isLow ? 'LOW' : 'OK'})`)
}

main().catch((err) => {
  console.error('Error:', err.message)
  process.exit(1)
})
