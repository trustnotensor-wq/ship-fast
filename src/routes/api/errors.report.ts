import { createFileRoute } from '@tanstack/react-router'

import {
  clientErrorEvent,
  sendSharedNotification,
} from '../../../convex/lib/slack_notifications_shared'
import { readBoundedJson } from '@/lib/bounded-body'
import { checkRateLimit, errorReportHits } from '@/lib/rate-limit'
import { getClientIp, hashClientIp } from '@/lib/client-ip'
import { isAllowedAppOrigin } from '@/shared/http/cors'

/**
 * POST /api/errors/report
 *
 * Receives client-side errors from the global window error handler,
 * unhandled rejection handler, and React ErrorBoundary. Forwards them
 * to Slack via sendSharedNotification so the team gets real-time alerts
 * without monitoring the LogRocket dashboard (free tier has no native
 * Slack integration for issues).
 *
 * The body shape matches what the client-side `reportClientError` helper
 * in src/features/logrocket/client/report-client-error.ts sends.
 *
 * This endpoint is fire-and-forget from the client's perspective — it
 * always returns 204, even if the Slack send fails, so the client never
 * blocks on error reporting.
 *
 * Because it is anonymous and relays into a human-monitored Slack channel, it
 * is treated as hostile input end to end:
 *  - the body is size-capped before it is parsed,
 *  - every relayed string is length-capped,
 *  - `logrocketUrl` is validated against the LogRocket origin allowlist before
 *    it can become a Slack hyperlink, and
 *  - the route is rate limited per IP.
 */

/** One report is a message plus a stack; anything larger is not a report. */
const MAX_REPORT_BYTES = 16_000
/** Per-field ceiling for anything relayed into a Slack message. */
const MAX_FIELD_CHARS = 2_000
/** Reports per IP per 10 minutes. A real crash loop still gets through. */
const MAX_REPORTS_PER_WINDOW = 30

/**
 * `logrocketUrl` is interpolated into Slack's `<url|label>` link syntax, so an
 * attacker-supplied value is a clickable-link injection aimed at whoever is
 * on call. Only https URLs on LogRocket's own domain are ever relayed; a `|`
 * or `>` in the value cannot survive URL parsing plus this origin check.
 */
const LOGROCKET_HOST_SUFFIX = '.logrocket.com'

const sanitizeLogrocketUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 500) return undefined
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'https:') return undefined
  const host = parsed.hostname.toLowerCase()
  if (host !== 'logrocket.com' && !host.endsWith(LOGROCKET_HOST_SUFFIX)) {
    return undefined
  }
  // Re-serialize from the parsed URL so only URL-legal characters survive.
  return parsed.toString()
}

export async function handleReport({
  request,
}: {
  request: Request
}): Promise<Response> {
  // Cross-origin posts have no legitimate caller: the only client is our own
  // page. A missing Origin (same-origin fetch, keepalive beacon) is allowed.
  if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
    return new Response(null, { status: 204 })
  }

  // Over-budget reports are dropped silently rather than 429'd: the route's
  // contract is that the client never blocks or branches on the response.
  const ipHash = hashClientIp(getClientIp(request))
  if (!checkRateLimit(ipHash, errorReportHits, MAX_REPORTS_PER_WINDOW)) {
    return new Response(null, { status: 204 })
  }

  const parsed = await readBoundedJson(request, MAX_REPORT_BYTES)
  if (!parsed.ok) return new Response(null, { status: 204 })
  const body = parsed.value

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return new Response(null, { status: 204 })
  }

  const data = body as Record<string, unknown>

  const source = data.source
  const message = data.message
  if (
    (source !== 'window-error' &&
      source !== 'unhandled-rejection' &&
      source !== 'error-boundary') ||
    typeof message !== 'string'
  ) {
    return new Response(null, { status: 204 })
  }

  const str = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim()
      ? v.trim().slice(0, MAX_FIELD_CHARS)
      : undefined

  // Fire-and-forget: send to Slack but never block the response
  void sendSharedNotification(
    clientErrorEvent({
      source,
      message: message.slice(0, MAX_FIELD_CHARS),
      stack: str(data.stack),
      url: str(data.url),
      browser: str(data.browser),
      os: str(data.os),
      logrocketUrl: sanitizeLogrocketUrl(data.logrocketUrl),
      userId: str(data.userId),
      userName: str(data.userName),
      userEmail: str(data.userEmail),
    }),
  )

  return new Response(null, { status: 204 })
}

export const Route = createFileRoute('/api/errors/report')({
  server: {
    handlers: {
      POST: handleReport,
    },
  },
})
