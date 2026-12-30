# Slack Notification Architecture

Status: reference

## Purpose

Document the single-sender model for Slack notifications so future work does
not re-introduce duplicate senders, divergent templates, or a second
generation-done path. This is the canonical reference for "who sends what,
with which body, through which transport."

## Core principle: one sender per event, one shared template

Every business event has **exactly one** code path that builds its
`SharedNotificationEvent` and calls `sendSharedNotification`. There is no
second sender for the same event. The notification body is built once in
`convex/lib/slack_notifications_shared.ts` and reused by every caller.

## The shared module

**Location:** `convex/lib/slack_notifications_shared.ts`

This is the single source of truth for:

- **`SharedNotificationEvent`** — the canonical event shape (`emoji`, `title`,
  `color`, `fields`, `footer`, `imageUrl`).
- **Event builders** — `generationDoneEvent`, `generationFailedEvent`,
  `paymentDoneEvent`, `userRegisteredEvent`, `paywallTriggeredEvent`,
  `inviteSentEvent`, `inviteeJoinedEvent`, `subscriptionCancelledEvent`,
  `referralRewardUnlockedEvent`, `exportCompletedEvent`,
  `contentModerationBlockedEvent`, `clientErrorEvent`.
- **`sendSharedNotification`** — the only function that talks to Slack. It
  prefers the bot token (`chat.postMessage`) and falls back to the incoming
  webhook.

### The attachment template

`buildPayload` always emits a **colored legacy attachment** for both the
bot-token and webhook transports:

```json
{
  "text": ":tada: [DEV] Generation Completed",
  "attachments": [
    {
      "color": "#1D9BF0",
      "fields": [
        { "title": "Prompt", "value": "…", "short": false },
        { "title": "Elapsed", "value": "`18.4s`", "short": false },
        { "title": "Cost", "value": "`$0.0123`", "short": false }
      ],
      "image_url": "https://…/thumbnail.png",
      "footer": "Ship Fast • Generation"
    }
  ]
}
```

- **Color** is always present (the colored left border).
- **Image** (`image_url`) is always present for generation-done (the
  generated-site thumbnail).
- **Message text** uses Slack emoji shortcodes (e.g. `:tada:`) so the title
  renders as a proper Slack emoji, not a raw unicode glyph. The `[DEV]` /
  `[STAGING]` prefix is applied by `buildPayload` from `NODE_ENV` / `STAGING`.

> **Platform note:** the Web API (`chat.postMessage`, bot token) rejects
> `blocks` nested inside `attachments` — that shape is webhook-only. The
> legacy `fields` attachment format is the one that works on **both**
> transports, which is why the template uses `fields` rather than Block Kit
> `blocks`.

## Production-channel guard

`sendSharedNotification` refuses to let a **non-production** environment
publish to the **production** channel. This prevents dev/staging from
accidentally spamming the production channel.

- The production channel is read from `SLACK_PRODUCTION_CHANNEL` (injected via
  Infisical into dev/staging). It has **no default** — production itself is
  never blocked by this var.
- A send is blocked (returns `blocked_non_prod_to_production_channel`) when:
  `SLACK_PRODUCTION_CHANNEL` is set, the environment is not production
  (`NODE_ENV !== 'production'` or `STAGING === 'true'`), and the target
  `SLACK_CHANNEL` equals the production channel.
- Production (`NODE_ENV === 'production'` and `STAGING !== 'true'`) is always
  allowed to publish to the production channel.

## Generation notifications

### Generation done — VPS side (single sender)

**Location:** `src/features/generation/server/vps-generation-handler.ts`

The VPS handler is the **only** sender of the generation-done notification.
It must be, because it owns the locally-captured preview PNG: the VPS
captures the thumbnail, caches it in Convex storage, and sends the
notification with that public storage URL. The Convex backend cannot reach
localhost to capture the image, so the done notification cannot be sent from
Convex.

- Builds `generationDoneEvent` with `provider: 'world'` (the sole live engine
  lane), `elapsedMs`, `cost`, `prompt`, links, `language`, and the thumbnail
  `imageUrl`.
- Sends via `sendSharedNotification`.

### Generation failed — Convex side (single sender)

**Location:** `convex/sessions.ts` → `sendGenerationFailedNotification`
(internal action), scheduled from `convex/lib/session_generation_state_helpers.ts`
(`failGeneratedSession`).

The failure notification is sent from Convex because there is no image to
capture — the run already failed. It builds `generationFailedEvent` and sends
via `sendSharedNotification`.

### No duplicate

The orphaned `sendGenerationDoneNotification` internal action (previously in
`convex/sessions.ts`) was removed. Nothing schedules it, and the VPS handler
is the single done-sender. The `generationDoneEvent` / `generationFailedEvent`
builders live only in the shared module.

## OpenRouter balance — shared logic, two intentional callers

**Location:** `convex/lib/openrouter_balance_shared.ts`

The balance-check + event-building logic is extracted into a shared module so
the notification body never drifts between two callers:

- **Convex cron** — `convex/openrouter_balance.ts` (`checkBalance` internal
  action, scheduled daily by `convex/crons.ts`).
- **Standalone script** — `scripts/check-openrouter-balance.mjs` (manual
  `infisical run --env=dev -- node scripts/check-openrouter-balance.mjs`).

Both call the same `checkOpenRouterBalance` (returns the event) and the same
`sendSharedNotification`. These are two **intentional** entry points (cron vs
manual), not a duplicate — the body is built once.

## Other business notifications

Each of the following has a single sender that builds its event in the shared
module and calls `sendSharedNotification`:

| Event                             | Sender                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Payment completed                 | `convex/billing.ts`                                                                                                     |
| Subscription cancelled            | `convex/billing.ts`                                                                                                     |
| User registered                   | `src/routes/api/claim-anon-sessions.ts`                                                                                 |
| Referral invite / joined / reward | `convex/referrals.ts`, `convex/lib/referral_qualification.ts`, `src/features/referrals/server/referral-api-response.ts` |
| Export completed                  | `convex/lib/session_export_helpers.ts`                                                                                  |
| Content moderation blocked        | `convex/moderation.ts`                                                                                                  |
| Client error                      | `src/routes/api/errors.report.ts`                                                                                       |
| Operational alerts                | `convex/lib/session_operational_notifications.ts`                                                                       |

## Infrastructure notifications — Dokploy dedup relay

**Location:** `src/routes/api/slack-relay.$token.ts`

Dokploy sends its own native Slack notifications for build results
("Build Success" with Project / Application / Environment / Type / Time
fields). These do **not** go through the shared module — the body is built
by Dokploy itself. One push rebuilds several applications (dev, staging,
prod), so Dokploy posting straight to Slack produced a burst of 2-3
near-identical "Build Success" messages per deploy wave.

The relay is a drop-in replacement for Dokploy's webhook URL. It accepts the
Dokploy payload verbatim (never rebuilding or redesigning the body — it only
adds the target `channel`) and coalesces bursts: when a message with the same
title (payload `text`, e.g. "Build Success") arrives within a 10-minute
window, the previous Slack message is **edited in place** (`chat.update`) to
show the latest payload instead of posting a new one. Different titles (e.g.
"Build Error") always post separately, so failures are never hidden by
coalescing.

- `SLACK_RELAY_TOKEN` (Infisical) — secret path segment; when unset the relay
  answers 404, so the route is disabled until the var exists.
- `SLACK_RELAY_CHANNEL` (Infisical) — target channel ID.
- `SLACK_BOT_TOKEN` — existing shared bot token; required for dedup because
  `chat.update` needs a bot token. Without bot token + channel the relay
  degrades to a verbatim forward to `SLACK_WEBHOOK_URL` (no dedup).

Dokploy setup: point the Slack notification webhook URL at
`https://<host>/api/slack-relay/<SLACK_RELAY_TOKEN value>`.

The coalescing state is an in-process map — dedup is per app replica, which
matches the single-replica Dokploy applications.

## Verification

- `bun run vitest run convex/lib/slack_notifications_shared.test.ts` — covers
  the event builders, the attachment template, and the bot-token/webhook
  payload shapes.
- `bun run vitest run convex/openrouter_balance.test.ts` — covers the shared
  balance logic.
- Live send against the real Slack API confirmed the colored attachment +
  thumbnail render on the bot-token path.
