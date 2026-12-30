/**
 * LogRocket client-side initialization with first-party proxy.
 *
 * All LogRocket traffic is routed through `/api/logrocket/*` on our own
 * domain so ad blockers never see requests to `cdn.logrocket.com` or
 * `r.lr-ingest.com`. This is the 2026 best practice: first-party proxy
 * > CNAME > direct third-party (which gets blocked by ~40% of browsers).
 *
 * The `_lrAsyncScript` global MUST be set before the LogRocket module is
 * imported, otherwise the async loader fetches from the default CDN. We
 * set it in the HTML `<head>` via `rootHead()` in `__root.tsx`.
 *
 * Recording is gated to production and staging hosts. The App ID is
 * environment-specific (set via VITE_LOGROCKET_APP_ID in Infisical), so
 * staging sessions route to the staging LogRocket project and production
 * sessions route to the production project. Localhost and preview
 * deployments are excluded.
 */

import LogRocket from 'logrocket'

import {
  LOGROCKET_DOM_PRIVACY,
  LOGROCKET_NETWORK_PRIVACY,
} from './logrocket-privacy'

/** The canonical production domain. */
const PRODUCTION_HOST = 'ship-fast.ai'
/** The staging domain — records to the staging LogRocket project. */
const STAGING_HOST = 'staging.ship-fast.ai'

/** Hostnames where session recording is enabled. */
const RECORDING_HOSTS = new Set([PRODUCTION_HOST, STAGING_HOST])

/**
 * Read the LogRocket app ID from env at call time (not module load time)
 * so tests can override `import.meta.env`.
 */
function getAppId(): string | undefined {
  return import.meta.env.VITE_LOGROCKET_APP_ID
}

/**
 * Read the release version (git commit SHA) from env. This is injected at
 * runtime via the `RELEASE_SHA` environment variable (see nixpacks.toml
 * `[start]` cmd) and wired into Vite's `define` block as
 * `VITE_RELEASE_SHA`. It MUST match the release tag used when uploading
 * sourcemaps via scripts/upload-sourcemaps.mjs so LogRocket can link
 * minified stack traces to the correct source map.
 */
function getRelease(): string | undefined {
  const release = import.meta.env.VITE_RELEASE_SHA
  if (typeof release !== 'string' || release.trim().length === 0)
    return undefined
  return release.trim()
}

/**
 * Whether LogRocket is enabled. Requires all of:
 *  1. An app ID configured via `VITE_LOGROCKET_APP_ID`
 *  2. Running in the browser (not SSR)
 *  3. Production Vite build (`import.meta.env.PROD`)
 *  4. Served from a recording host (production or staging)
 */
export function isLogRocketEnabled(): boolean {
  return shouldEnableLogRocket(
    typeof window !== 'undefined',
    getAppId(),
    import.meta.env.PROD,
    typeof window !== 'undefined' ? window.location.hostname : '',
  )
}

/**
 * Pure predicate extracted for unit testing — the public `isLogRocketEnabled`
 * delegates here with runtime values.
 */
export function shouldEnableLogRocket(
  hasWindow: boolean,
  appId: string | undefined,
  isProd: boolean,
  hostname: string,
): boolean {
  if (!hasWindow) return false
  if (!appId || appId.trim().length === 0) return false
  if (!isProd) return false
  if (!RECORDING_HOSTS.has(hostname)) return false
  return true
}

/**
 * Initialize LogRocket with first-party proxy endpoints.
 *
 * - `serverURL`: sends session data to our proxy instead of r.lr-ingest.com
 * - `_lrAsyncScript` (set in HTML head): serves the async SDK script from
 *   our proxy instead of cdn.logrocket.com
 *
 * Both paths point to `/api/logrocket/*` routes on our own domain.
 */
/**
 * The preview frame is sandboxed into an opaque origin, so its messages
 * arrive with origin "null" and LogRocket's replies — `postMessage(…, "null")`
 * — are rejected by the browser, breaking the merge handshake. LogRocket's
 * own messages (they carry our app id) from such frames are re-dispatched
 * with origin "*", which LogRocket then uses as the reply target. Nothing
 * else is touched; installed once, before `LogRocket.init`.
 */
function relayOpaqueFrameLogRocketMessages(appId: string): void {
  const relayed = new WeakSet<MessageEvent>()
  window.addEventListener(
    'message',
    (event) => {
      if (event.origin !== 'null' || relayed.has(event)) return
      const data: unknown = event.data
      if (
        typeof data !== 'object' ||
        data === null ||
        !('appID' in data) ||
        data.appID !== appId ||
        !('type' in data) ||
        typeof data.type !== 'string'
      ) {
        return
      }
      event.stopImmediatePropagation()
      const relay = new MessageEvent('message', {
        data,
        origin: '*',
        source: event.source,
      })
      relayed.add(relay)
      window.dispatchEvent(relay)
    },
    true,
  )
}

export function initLogRocket(): void {
  if (!isLogRocketEnabled()) return
  if (window.__logRocketInitialized) return
  window.__logRocketInitialized = true

  relayOpaqueFrameLogRocketMessages(getAppId()!)
  LogRocket.init(getAppId()!, {
    serverURL: '/api/logrocket/ingest/i',
    // Merge the dashboard preview's own recording (the generated page,
    // `preview-recorder-runtime.ts`) into this session. Its frame is an
    // opaque origin, so `*` is the only child domain that can match it.
    mergeIframes: true,
    childDomains: ['*'],
    // Release version (git SHA) links this session's stack traces to the
    // sourcemaps uploaded by scripts/upload-sourcemaps.mjs. Without it,
    // LogRocket cannot symbolicate minified frames.
    ...(getRelease() ? { release: getRelease() } : {}),
    // Without these, the SDK records every input value (the customer's prompt)
    // and every request/response including `Authorization` and the anonymous
    // owner secret. See logrocket-privacy.ts.
    dom: LOGROCKET_DOM_PRIVACY,
    network: LOGROCKET_NETWORK_PRIVACY,
  })
}

/**
 * Identify a user in LogRocket for session attribution.
 * Call this when a user signs in or when their profile loads.
 *
 * Uses the Clerk user ID as the immutable UID, and passes name + email
 * as traits so sessions are searchable by name/email in the LogRocket dashboard.
 *
 * Safe to call before init — LogRocket queues the identify call.
 */
export function identifyLogRocketUser(params: {
  userId: string
  name?: string
  email?: string
  traits?: Record<string, string | number | boolean>
}): void {
  if (!isLogRocketEnabled()) return
  const traits: Record<string, string | number | boolean> = {
    ...params.traits,
  }
  if (params.name) traits.name = params.name
  if (params.email) traits.email = params.email
  LogRocket.identify(params.userId, traits)
}

/**
 * Track a custom event in the current LogRocket session.
 * Events appear in the session timeline and can be used for funnel analysis.
 *
 * Safe to call before init — LogRocket queues the track call.
 */
export function trackLogRocketEvent(
  eventName: string,
  properties?: Record<string, string | number | boolean | string[]>,
): void {
  if (!isLogRocketEnabled()) return
  LogRocket.track(eventName, properties)
}

/**
 * Get the current LogRocket session URL. Useful for including in support
 * tickets, Slack notifications, or error reports.
 *
 * Returns `null` when LogRocket is not initialized or the session URL
 * is not yet available.
 */
export function getLogRocketSessionURL(): Promise<string | null> {
  if (!isLogRocketEnabled() || !window.__logRocketInitialized) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    try {
      LogRocket.getSessionURL((url: string) => resolve(url))
    } catch {
      resolve(null)
    }
  })
}

/**
 * Manually report an exception to LogRocket.
 * Useful for catching errors in try/catch blocks that don't propagate to
 * the global error handler.
 */
export function captureLogRocketException(
  error: Error,
  options?: { tags?: Record<string, string | number | boolean> },
): void {
  if (!isLogRocketEnabled()) return
  LogRocket.captureException(error, options)
}

// Augment the Window interface to track initialization state.
declare global {
  interface Window {
    __logRocketInitialized?: boolean
  }
}
