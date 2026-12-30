# Vercel AI Gateway balance notification

## Requirement

The team is told hourly, in Slack, how much Vercel AI Gateway credit remains,
so generation never fails silently on an exhausted balance (2026-11-09: a
key cap hit mid-session returned `quota_for_entity_exceeded` to every call).

- Schedule: Convex cron `vercel gateway balance check`, `0 * * * *` (top of every hour, UTC).
- Source: `GET https://ai-gateway.vercel.sh/v1/credits` with `AI_GATEWAY_API_KEY`
  → `{ balance, total_used }` (team-wide, decimal strings).
- Body: same `SharedNotificationEvent` shape and `sendSharedNotification` path as the
  OpenRouter balance notification (`convex/lib/openrouter_balance_shared.ts`): Remaining,
  Total Credits, Total Usage, Threshold, Status. Green 💰 when healthy; red 🚨 and a
  top-up link when remaining < threshold (default $5, `GATEWAY_BALANCE_THRESHOLD`).
- The OpenRouter balance check moved from daily 09:00 UTC to the same hourly cadence
  (user request 2026-11-09).
- Needs `AI_GATEWAY_API_KEY` and `SLACK_BOT_TOKEN` on the Convex deployment.

## Implementation

`convex/lib/gateway_balance_shared.ts`, `convex/gateway_balance.ts`, `convex/crons.ts`.

## Evidence

| Claim                                                                                                            | Status                                         |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Action fetched balance and Slack accepted the post on the dev deployment (`sent: true`, remaining 14.6006 of 25) | Observed 2026-11-09                            |
| Hourly firing on the clock                                                                                       | Not proven (cron registered, no tick observed) |
| Staging / prod deployment                                                                                        | Not proven                                     |
