import {
  createError,
  defineEventHandler,
  getRequestHeader,
  getRequestURL,
  noContent,
  setResponseHeaders,
} from 'h3'

import {
  corsHeadersFor,
  isAllowedAppOrigin,
  isSameOriginRequest,
} from '../../src/shared/http/cors'

/**
 * Nitro middleware: enforce CORS policy on every `/api/*` route.
 *
 * Before this middleware, only 3 of 68+ API routes validated the request
 * origin or emitted `Access-Control-*` headers. The rest were callable from
 * any website. This applies the shared policy (see
 * `src/shared/http/cors.ts`) uniformly:
 *
 *  - OPTIONS preflight → 204 with CORS headers.
 *  - Non-OPTIONS with a disallowed Origin → 403 Forbidden.
 *  - Non-OPTIONS with an allowed (or absent) Origin → pass through, with CORS
 *    response headers set as a baseline so routes that don't handle CORS
 *    themselves still emit them. Routes that set their own CORS headers win
 *    over these (h3 merges the handler's Response headers last).
 *
 * Same-origin GETs usually carry no `Origin` header; `isAllowedAppOrigin`
 * treats a missing origin as allowed, so those pass through untouched and
 * `corsHeadersFor` returns `{}` (no CORS headers are added). Browsers DO send
 * `Origin` on same-origin POSTs, so a published site on its own subdomain is
 * rejected for any POST unless its path is in {@link SAME_ORIGIN_API_PATHS}.
 */

const API_PATH_PATTERN = /^\/api\//

/**
 * API paths a published site calls from its own subdomain
 * (`<slug>.staging.ship-fast.ai`), which is never in the configured origin
 * list. For these, an exact same-origin request (Origin host == request host)
 * is accepted; the route still applies its own policy. Keep this list
 * minimal — `/api/preview-doc` being rejected here left every published site
 * stuck on "Generating preview…" (#310).
 */
const SAME_ORIGIN_API_PATHS = new Set(['/api/preview-doc'])
const ADMIN_FLAGS_BRIDGE_PATH = '/api/admin/flags'
const ADMIN_FLAGS_BRIDGE_ORIGIN = 'https://staging.ship-fast.ai'
const ADMIN_FLAGS_BRIDGE_CORS_HEADERS = {
  'Access-Control-Allow-Origin': ADMIN_FLAGS_BRIDGE_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '600',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  if (!API_PATH_PATTERN.test(path)) return

  // `isAllowedAppOrigin` / `corsHeadersFor` read only the `origin` header from
  // a standard `Request`. Build a minimal one from the h3 event so we reuse the
  // shared policy instead of duplicating its logic.
  const origin = getRequestHeader(event, 'origin')
  const forwardedHost = getRequestHeader(event, 'x-forwarded-host')
  const headers: Record<string, string> = {}
  if (origin) headers.origin = origin
  if (forwardedHost) headers['x-forwarded-host'] = forwardedHost
  const request = new Request(getRequestURL(event), { headers })
  const isAdminFlagsBridge =
    path === ADMIN_FLAGS_BRIDGE_PATH && origin === ADMIN_FLAGS_BRIDGE_ORIGIN

  // Preflight: short-circuit with 204 + CORS headers.
  if (event.method === 'OPTIONS') {
    setResponseHeaders(
      event,
      isAdminFlagsBridge
        ? ADMIN_FLAGS_BRIDGE_CORS_HEADERS
        : corsHeadersFor(request),
    )
    return noContent(204)
  }

  // Validate the origin before the request reaches the route handler.
  if (
    !isAllowedAppOrigin(request) &&
    !(isAdminFlagsBridge && ['GET', 'POST'].includes(event.method)) &&
    !(SAME_ORIGIN_API_PATHS.has(path) && isSameOriginRequest(request))
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Origin is not allowed.',
    })
  }

  // Origin allowed (or absent for same-origin): set baseline CORS headers so
  // routes that don't manage CORS themselves still emit them. `corsHeadersFor`
  // returns `{}` when there is no origin, so same-origin responses are left
  // untouched.
  setResponseHeaders(
    event,
    isAdminFlagsBridge
      ? ADMIN_FLAGS_BRIDGE_CORS_HEADERS
      : corsHeadersFor(request),
  )
})
