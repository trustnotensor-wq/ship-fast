/**
 * Boot-time Razorpay credential probe.
 *
 * `isGatewayConfigured` only checks that the Razorpay env vars are PRESENT —
 * an invalid RAZORPAY_KEY_SECRET was previously discovered only when a real
 * customer hit checkout and got a 401 from Razorpay. This probe performs one
 * cheap authenticated GET against the Razorpay API at server startup and
 * raises a Slack alert (via the existing shared notifier) plus an error log
 * when the credentials are rejected.
 *
 * Invariants:
 * - Never logs or sends the key secret anywhere (only a truncated key id).
 * - Never crashes or blocks startup: fire-and-forget with a 5s timeout.
 * - Skips silently when the gateway env vars are absent (local dev without
 *   billing keys).
 */

import { createLogger } from '@/lib/logger'
import {
  SLACK_COLORS,
  sendSharedNotification,
  type SharedNotificationEvent,
} from '../../../../convex/lib/slack_notifications_shared'

const logger = createLogger('billing.razorpay-credential-probe')

const PROBE_TIMEOUT_MS = 5_000
const RAZORPAY_API_BASE = 'https://api.razorpay.com'

export type RazorpayProbeResult =
  | { status: 'skipped'; reason: 'not_configured' }
  | { status: 'ok'; endpoint: string }
  | { status: 'invalid_credentials'; endpoint: string; statusCode: number }
  | { status: 'failed'; endpoint: string; statusCode: number }
  | { status: 'unreachable'; endpoint: string; reason: string }

/** Key ids are semi-public (shipped to the browser at checkout), but truncate anyway. */
const maskKeyId = (keyId: string): string =>
  keyId.length <= 12 ? keyId : `${keyId.slice(0, 12)}…`

const probeFailedEvent = (args: {
  status: string
  endpoint: string
  keyId: string
  statusCode?: number
  reason?: string
}): SharedNotificationEvent => ({
  emoji: '🚨',
  title: 'Razorpay Credential Check Failed',
  color: SLACK_COLORS.BLOCKER_RED,
  fields: [
    { label: 'Status', value: `\`${args.status}\`` },
    ...(args.statusCode !== undefined
      ? [{ label: 'HTTP Status', value: `\`${args.statusCode}\`` }]
      : []),
    ...(args.reason ? [{ label: 'Reason', value: args.reason }] : []),
    { label: 'Key ID', value: `\`${args.keyId}\`` },
    { label: 'Endpoint', value: `\`${args.endpoint}\`` },
    {
      label: 'Impact',
      value:
        'Customers cannot complete checkout until the Razorpay credentials are fixed.',
    },
  ],
  footer: 'Ship Fast • Billing',
})

/**
 * Perform one authenticated GET against Razorpay. Prefers the configured pro
 * plan (also validates RAZORPAY_PRO_PLAN_ID exists) and falls back to the
 * payments list. Never throws.
 */
export const probeRazorpayCredentials = async (
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<RazorpayProbeResult> => {
  const keyId = env.RAZORPAY_KEY_ID
  const keySecret = env.RAZORPAY_KEY_SECRET
  if (!keyId || !keySecret) {
    return { status: 'skipped', reason: 'not_configured' }
  }

  const planId = env.RAZORPAY_PRO_PLAN_ID
  const endpoint = planId
    ? `${RAZORPAY_API_BASE}/v1/plans/${encodeURIComponent(planId)}`
    : `${RAZORPAY_API_BASE}/v1/payments?count=1`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}` },
      signal: controller.signal,
    })
    if (response.ok) return { status: 'ok', endpoint }
    return response.status === 401
      ? {
          status: 'invalid_credentials',
          endpoint,
          statusCode: response.status,
        }
      : { status: 'failed', endpoint, statusCode: response.status }
  } catch (error) {
    return {
      status: 'unreachable',
      endpoint,
      reason: error instanceof Error ? error.message : 'fetch_failed',
    }
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Fire-and-forget startup entry point. Logs the outcome and sends a Slack
 * alert on any failure. Never throws, never blocks the caller.
 */
export const runRazorpayCredentialProbe = (
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): void => {
  void probeRazorpayCredentials(env, fetchImpl)
    .then(async (result) => {
      if (result.status === 'skipped') return
      const keyId = maskKeyId(env.RAZORPAY_KEY_ID ?? '')
      if (result.status === 'ok') {
        logger.info('razorpay credential probe passed', {
          endpoint: result.endpoint,
          keyId,
        })
        return
      }
      logger.error('razorpay credential probe failed', { ...result, keyId })
      try {
        await sendSharedNotification(
          probeFailedEvent({
            status: result.status,
            endpoint: result.endpoint,
            keyId,
            statusCode: 'statusCode' in result ? result.statusCode : undefined,
            reason: 'reason' in result ? result.reason : undefined,
          }),
          env,
          fetchImpl,
        )
      } catch {
        // Alerting is best-effort; the error log above already fired.
      }
    })
    .catch((error) => {
      logger.error('razorpay credential probe crashed', {
        error: error instanceof Error ? error : String(error),
      })
    })
}
