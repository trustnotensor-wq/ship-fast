/**
 * Browserless failover with optional Slack alerting.
 *
 * The primary Browserless instance (browserless.ship-fast.ai on exodus) is
 * self-hosted and can OOM under concurrent load or go down with the host.
 * When it fails, we fall back to the liviogama instance (genesis) so gallery
 * screenshots, clone capture, and moodboard analysis keep working — but we
 * fire a Slack alert so the team knows the primary is down and can fix it.
 *
 * The Slack notifier is injectable so this module stays decoupled from the
 * app's notification infrastructure. Callers in `src/` wire in
 * `sendSharedNotification` from `convex/lib/slack_notifications_shared`.
 */

type BrowserlessInstance = {
  host: string
  token: string
}

type BrowserlessEndpoint = 'screenshot' | 'function'

export type BrowserlessFailoverAlert = (event: {
  endpoint: BrowserlessEndpoint
  primaryHost: string
  fallbackHost: string
  error: string
}) => void

const PRIMARY: BrowserlessInstance = {
  host: process.env.BROWSERLESS_HOST || 'browserless.ship-fast.ai',
  token: process.env.BROWSERLESS_TOKEN || '',
}

const FALLBACK: BrowserlessInstance = {
  host: process.env.BROWSERLESS_FALLBACK_HOST || '',
  token: process.env.BROWSERLESS_FALLBACK_TOKEN || '',
}

/** Track whether we already alerted for this failover window (1 alert / 5 min). */
let lastAlertAt = 0
const ALERT_COOLDOWN_MS = 5 * 60 * 1000

/**
 * Inject a Slack alert function. Called once at app boot by the server
 * plugin that has access to `sendSharedNotification`. If never set,
 * failover still works — it just logs to stderr instead of Slack.
 */
let alertFn: BrowserlessFailoverAlert = ({ endpoint, primaryHost, error }) => {
  console.warn(
    `[browserless-failover] Primary ${primaryHost} failed for /${endpoint}, fell back to ${FALLBACK.host}. Error: ${error}. (No Slack notifier wired — set one via setBrowserlessFailoverAlert.)`,
  )
}

export const setBrowserlessFailoverAlert = (
  fn: BrowserlessFailoverAlert,
): void => {
  alertFn = fn
}

const buildUrl = (
  instance: BrowserlessInstance,
  endpoint: BrowserlessEndpoint,
): string => {
  // BROWSERLESS_HOST may carry a scheme (`http://`, `ws://`, …) — cluster-local
  // Browserless serves plain HTTP on dokploy-network, so `ws://browserless:3000`
  // must not be rewritten to https. Map ws(s)→http(s); bare hosts default to
  // https except localhost.
  const host = instance.host
  const base = host.startsWith('ws://')
    ? `http://${host.slice(5)}`
    : host.startsWith('wss://')
      ? `https://${host.slice(6)}`
      : host.includes('://')
        ? host
        : `${host.startsWith('localhost') ? 'http' : 'https'}://${host}`
  return `${base}/${endpoint}?token=${encodeURIComponent(instance.token)}`
}

const fireAlert = (
  endpoint: BrowserlessEndpoint,
  primaryError: string,
): void => {
  const now = Date.now()
  if (now - lastAlertAt < ALERT_COOLDOWN_MS) return
  lastAlertAt = now
  alertFn({
    endpoint,
    primaryHost: PRIMARY.host,
    fallbackHost: FALLBACK.host,
    error: primaryError,
  })
}

export type BrowserlessFetchOptions = {
  method?: string
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}

export type BrowserlessFetchResult = {
  response: Response
  /** Which instance served the request — 'primary' or 'fallback'. */
  servedBy: 'primary' | 'fallback'
}

/**
 * Fetch from Browserless with automatic failover.
 *
 * Tries the primary instance first. On any error (network, non-2xx, abort
 * from timeout), falls back to the secondary instance and fires a Slack
 * alert. If the fallback also fails, throws the fallback error.
 *
 * If no fallback is configured, behaves as a normal fetch to the primary.
 */
export const fetchWithBrowserlessFailover = async (
  endpoint: BrowserlessEndpoint,
  options: BrowserlessFetchOptions = {},
): Promise<BrowserlessFetchResult> => {
  const { method = 'POST', headers, body, signal } = options

  // Try primary
  try {
    const primaryUrl = buildUrl(PRIMARY, endpoint)
    const response = await fetch(primaryUrl, {
      method,
      headers,
      body,
      signal,
    })
    if (response.ok) {
      return { response, servedBy: 'primary' }
    }
    // Non-2xx — try fallback
    const primaryError = `HTTP ${response.status} ${response.statusText}`
    void response.body?.cancel()

    if (!FALLBACK.token) throw new Error(primaryError)

    fireAlert(endpoint, primaryError)
    const fallbackUrl = buildUrl(FALLBACK, endpoint)
    const fallbackResponse = await fetch(fallbackUrl, {
      method,
      headers,
      body,
      signal,
    })
    if (fallbackResponse.ok) {
      return { response: fallbackResponse, servedBy: 'fallback' }
    }
    throw new Error(
      `Both Browserless instances failed. Primary: ${primaryError}. Fallback: HTTP ${fallbackResponse.status}`,
    )
  } catch (error) {
    if (signal?.aborted) throw error

    const primaryError = error instanceof Error ? error.message : String(error)

    if (!FALLBACK.token) throw error

    // Network error / timeout on primary — try fallback
    fireAlert(endpoint, primaryError)
    const fallbackUrl = buildUrl(FALLBACK, endpoint)
    const fallbackResponse = await fetch(fallbackUrl, {
      method,
      headers,
      body,
      signal,
    })
    if (fallbackResponse.ok) {
      return { response: fallbackResponse, servedBy: 'fallback' }
    }
    throw new Error(
      `Both Browserless instances failed. Primary: ${primaryError}. Fallback: HTTP ${fallbackResponse.status}`,
    )
  }
}

/** Whether any Browserless instance is configured (primary or fallback). */
export const isBrowserlessConfigured = (): boolean =>
  PRIMARY.token.trim().length > 0 || FALLBACK.token.trim().length > 0
