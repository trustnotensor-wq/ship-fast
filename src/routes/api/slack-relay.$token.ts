import { createFileRoute } from '@tanstack/react-router'

import { readBoundedJson } from '@/lib/bounded-body'

/**
 * POST /api/slack-relay/:token
 *
 * Dedup relay for infrastructure Slack notifications (Dokploy build results).
 *
 * Dokploy posts its native Slack payload (Project / Application / Environment
 * / Type / Time fields) straight to a Slack incoming webhook. A single push
 * rebuilds several applications (dev, staging, prod), so the channel gets a
 * burst of 2-3 near-identical "Build Success" messages per deploy wave.
 *
 * This endpoint is a drop-in replacement for that webhook URL: it accepts the
 * payload Dokploy posts and coalesces bursts. When a message with the same
 * title (the payload `text`, e.g. "Build Success") arrives within the dedup
 * window, the previous Slack message is edited in place to show the latest
 * payload instead of posting a new one. Different titles (e.g. "Build Error"
 * after "Build Success") always post as separate messages, so failures are
 * never hidden by the coalescing.
 *
 * The payload body is forwarded to Slack verbatim — this relay never builds
 * or redesigns the notification body. It only adds the target `channel`.
 *
 * Configuration (secrets/infra, injected via Infisical):
 *  - `SLACK_RELAY_TOKEN` — secret path segment; when unset the relay is
 *    disabled (404) so Dokploy cannot post through an unauthenticated route.
 *  - `SLACK_RELAY_CHANNEL` — target channel ID the forwarded messages go to.
 *  - `SLACK_BOT_TOKEN` — existing shared bot token; required for the dedup
 *    path because `chat.update` needs a bot token. Without it the relay
 *    falls back to forwarding to `SLACK_WEBHOOK_URL` (no dedup).
 *
 * Dokploy setup: point the Slack notification webhook URL at
 * `https://<host>/api/slack-relay/<SLACK_RELAY_TOKEN value>`.
 */

/** One Slack payload is small; anything larger is not a Dokploy notification. */
const MAX_RELAY_BYTES = 64_000

/**
 * Burst window. Deploy waves rebuild several applications whose builds finish
 * minutes apart; within this window the latest message replaces the previous
 * one instead of stacking a new row in the channel.
 */
const DEDUP_WINDOW_MS = 10 * 60_000

const SLACK_CHAT_POST_MESSAGE_URL = 'https://slack.com/api/chat.postMessage'
const SLACK_CHAT_UPDATE_URL = 'https://slack.com/api/chat.update'

type StoredMessage = { ts: string; at: number }

/** ts of the last coalesced Slack message per dedup key. */
const recentMessages = new Map<string, StoredMessage>()

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

const dedupKeyFromPayload = (payload: Record<string, unknown>): string => {
  if (typeof payload.text === 'string' && payload.text.trim()) {
    return payload.text.trim()
  }
  if (Array.isArray(payload.attachments)) {
    const first = asRecord(payload.attachments[0])
    const title = first?.title
    if (typeof title === 'string' && title.trim()) return title.trim()
  }
  // No stable title — nothing to coalesce on.
  return ''
}

const callSlackApi = async (
  url: string,
  botToken: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; ts?: string; error?: string }> => {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Authorization: `Bearer ${botToken}`,
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) return { ok: false, error: `http_${response.status}` }
    const result = asRecord(await response.json())
    if (!result || result.ok !== true) {
      const error = result?.error
      return { ok: false, error: typeof error === 'string' ? error : 'unknown' }
    }
    const ts = result.ts
    return { ok: true, ts: typeof ts === 'string' ? ts : undefined }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'fetch_failed',
    }
  }
}

export async function handleRelay({
  request,
  params,
}: {
  request: Request
  params: { token: string }
}): Promise<Response> {
  const expectedToken = process.env.SLACK_RELAY_TOKEN?.trim()
  if (!expectedToken || params.token !== expectedToken) {
    return new Response(null, { status: 404 })
  }

  const parsed = await readBoundedJson(request, MAX_RELAY_BYTES)
  if (!parsed.ok) return new Response(null, { status: 400 })

  const body = asRecord(parsed.value)
  if (!body) return new Response(null, { status: 400 })

  const hasContent =
    typeof body.text === 'string' ||
    Array.isArray(body.attachments) ||
    Array.isArray(body.blocks)
  if (!hasContent) return new Response(null, { status: 400 })

  const botToken = process.env.SLACK_BOT_TOKEN?.trim()
  const channel =
    process.env.SLACK_RELAY_CHANNEL?.trim() || process.env.SLACK_CHANNEL?.trim()

  // Without a bot token + channel the relay cannot edit messages, so it
  // degrades to a verbatim webhook forward (no dedup) when one is configured.
  if (!botToken || !channel) {
    const webhookUrl = process.env.SLACK_WEBHOOK_URL?.trim()
    if (!webhookUrl) return new Response(null, { status: 204 })
    void fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {})
    return new Response(null, { status: 204 })
  }

  const now = Date.now()
  for (const [key, stored] of recentMessages) {
    if (now - stored.at > DEDUP_WINDOW_MS) recentMessages.delete(key)
  }

  const key = dedupKeyFromPayload(body)
  const previous = key ? recentMessages.get(key) : undefined
  const forwardBody = { ...body, channel }

  if (previous) {
    const updated = await callSlackApi(SLACK_CHAT_UPDATE_URL, botToken, {
      ...forwardBody,
      ts: previous.ts,
    })
    if (updated.ok) {
      recentMessages.set(key, { ts: previous.ts, at: now })
      return new Response(null, { status: 204 })
    }
    // The previous message may have been deleted — fall through and post fresh.
    if (updated.error !== 'message_not_found') {
      return new Response(null, { status: 204 })
    }
  }

  const posted = await callSlackApi(
    SLACK_CHAT_POST_MESSAGE_URL,
    botToken,
    forwardBody,
  )
  if (posted.ok && posted.ts && key) {
    recentMessages.set(key, { ts: posted.ts, at: now })
  }

  return new Response(null, { status: 204 })
}

export const Route = createFileRoute('/api/slack-relay/$token')({
  server: {
    handlers: {
      POST: handleRelay,
    },
  },
})
