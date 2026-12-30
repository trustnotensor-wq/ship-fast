/**
 * Client-side error reporting to Slack via /api/errors/report.
 *
 * The global window error handler, unhandled rejection handler, and React
 * ErrorBoundary call this in addition to LogRocket.captureException. The
 * server endpoint forwards the error to Slack so the team gets real-time
 * alerts without monitoring the LogRocket dashboard (free tier has no
 * native Slack integration for issues).
 *
 * All calls are fire-and-forget (void, never awaited) and wrapped in
 * try/catch so error reporting can never break the app.
 */

export type ClientErrorSource =
  | 'window-error'
  | 'unhandled-rejection'
  | 'error-boundary'

interface ReportClientErrorParams {
  source: ClientErrorSource
  message: string
  stack?: string
  url?: string
  logrocketUrl?: string
  userId?: string
  userName?: string
  userEmail?: string
}

/** Detect browser + OS from navigator for Slack context. Runs once. */
function detectBrowserInfo(): { browser?: string; os?: string } {
  if (typeof navigator === 'undefined') return {}
  const ua = navigator.userAgent
  let browser: string | undefined
  let os: string | undefined

  if (/Edg\//.test(ua)) browser = 'Edge'
  else if (/Chrome\//.test(ua)) browser = 'Chrome'
  else if (/Firefox\//.test(ua)) browser = 'Firefox'
  else if (/Safari\//.test(ua)) browser = 'Safari'

  if (/Windows/.test(ua)) os = 'Windows'
  else if (/Mac OS/.test(ua)) os = 'macOS'
  else if (/Android/.test(ua)) os = 'Android'
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS'
  else if (/Linux/.test(ua)) os = 'Linux'

  return { browser, os }
}

let cachedBrowserInfo: { browser?: string; os?: string } | null = null

/**
 * Report a client-side error to Slack via the /api/errors/report endpoint.
 * Fire-and-forget — returns void, never throws.
 */
export function reportClientError(params: ReportClientErrorParams): void {
  try {
    if (typeof window === 'undefined') return

    if (!cachedBrowserInfo) {
      cachedBrowserInfo = detectBrowserInfo()
    }

    const payload: Record<string, unknown> = {
      source: params.source,
      message: params.message,
      url: params.url ?? window.location.href,
      ...cachedBrowserInfo,
    }

    if (params.stack) payload.stack = params.stack
    if (params.logrocketUrl) payload.logrocketUrl = params.logrocketUrl
    if (params.userId) payload.userId = params.userId
    if (params.userName) payload.userName = params.userName
    if (params.userEmail) payload.userEmail = params.userEmail

    // fetch with keepalive so the request survives page unload
    void fetch('/api/errors/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Swallow — error reporting must never throw
    })
  } catch {
    // Swallow — error reporting must never throw
  }
}
