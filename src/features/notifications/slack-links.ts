/**
 * Canonical link construction for Slack notifications.
 *
 * Two invariants hold for every link we put in Slack:
 *
 * 1. **No authority.** The URL carries an opaque resource ID and nothing else
 *    that could authenticate. No owner secret, no bearer token, no signed
 *    grant. Opening the link proves nothing; the app still decides from the
 *    Clerk-signed identity.
 * 2. **Correlatable.** Each notification mints one opaque, non-secret
 *    correlation ID that appears both in the message and in every link it
 *    contains, so an `adminAuditEvents` row can be traced back to the alert
 *    that prompted the operator to look.
 */

export const SLACK_LINK_SOURCE = 'slack'

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

const defaultRandomHex = (): string => {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  )
}

/**
 * Correlation IDs are random, not derived from the session, so the ID leaks
 * nothing about the resource even if a message is forwarded outside the
 * operator channel.
 */
export const newNotificationCorrelationId = (
  randomHex: () => string = defaultRandomHex,
): string => `ntf_${randomHex()}`

export const isValidCorrelationId = (value: string): boolean =>
  CORRELATION_ID_PATTERN.test(value)

const normalizeBaseUrl = (baseUrl: string): string =>
  baseUrl.replace(/\/+$/, '')

const withProvenance = (url: string, correlationId?: string): string => {
  const parsed = new URL(url)
  parsed.searchParams.set('src', SLACK_LINK_SOURCE)
  if (correlationId !== undefined && isValidCorrelationId(correlationId)) {
    parsed.searchParams.set('cid', correlationId)
  }
  return parsed.toString()
}

export type SlackSessionUrls = {
  publicUrl: string
  privateUrl: string
  correlationId: string
}

export const buildSlackSessionUrls = (
  sessionId: string,
  options: { baseUrl?: string; correlationId?: string } = {},
): SlackSessionUrls => {
  const baseUrl = normalizeBaseUrl(
    options.baseUrl ?? process.env.APP_BASE_URL ?? 'https://ship-fast.ai',
  )
  const correlationId = options.correlationId ?? newNotificationCorrelationId()

  return {
    publicUrl: withProvenance(`${baseUrl}/preview/${sessionId}`, correlationId),
    privateUrl: withProvenance(
      `${baseUrl}/generate/${sessionId}/`,
      correlationId,
    ),
    correlationId,
  }
}
