import { defineEventHandler, getRequestHeader } from 'h3'

import { deploymentSlugFromHostHeader } from '../../src/features/deployments/server/subdomain-slug-core'

/**
 * Nitro production middleware: rewrite deployment subdomain requests to the
 * internal `/deployed/$slug/$` route tree before the TanStack Start handler
 * sees them.
 *
 * The TanStack Router `rewrite.input` option cannot do this because it only
 * receives a URL object — in production behind a reverse proxy, `request.url`
 * has the proxy's origin (e.g. `http://localhost:3000`), not the subdomain
 * from the `Host` / `X-Forwarded-Host` header. This middleware has access to
 * the request headers and can detect the subdomain.
 *
 * The Vite dev server has an equivalent middleware in `vite.config.ts`
 * (`subdomainRewriteDevMiddleware`). The router's `rewrite.output` maps the
 * internal path back to `/<path>` for the browser URL in both environments.
 */

const BASE_DOMAIN = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? 'ship-fast.ai')
  .toLowerCase()
  .replace(/^\.+|\.+$/g, '')

const RESERVED_EXACT_PATHS = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
])
const RESERVED_PATH_PREFIXES = [
  '/api/',
  '/export/',
  // Vite dev server internal asset paths — must not be rewritten
  '/@',
  '/src/',
  '/node_modules/',
  '/favicon',
  // App source modules served by Vite — must not be rewritten
  '/convex/',
  '/packages/',
  '/lib/',
  '/medusa-backend/',
]
const INTERNAL_PREFIX = '/deployed/'
// File extensions that indicate a static asset, not a route — skip rewrite.
const ASSET_EXTENSION = /\.[a-zA-Z0-9]{1,8}$/

export default defineEventHandler((event) => {
  const method = event.method
  if (method !== 'GET' && method !== 'HEAD') return

  const forwardedHost = getRequestHeader(event, 'x-forwarded-host')
  const host = forwardedHost || getRequestHeader(event, 'host') || ''
  const slug = deploymentSlugFromHostHeader(host, BASE_DOMAIN)
  if (slug === undefined) return

  const pathname = event.path
  const queryIndex = pathname.indexOf('?')
  const path = queryIndex === -1 ? pathname : pathname.slice(0, queryIndex)
  const query = queryIndex === -1 ? '' : pathname.slice(queryIndex)

  // Idempotency: skip if already rewritten by the Vite dev middleware
  if (path.startsWith(INTERNAL_PREFIX)) return

  if (RESERVED_EXACT_PATHS.has(path)) return
  for (const prefix of RESERVED_PATH_PREFIXES) {
    if (path.startsWith(prefix)) return
  }
  // Skip paths with file extensions — they're static assets, not routes
  if (ASSET_EXTENSION.test(path)) return

  const rest = path === '/' ? '' : path
  const newPath = `/deployed/${slug}${rest}`
  const newUrl = new URL(newPath + query, event.url.origin)
  // h3 v2 exposes `event.url` as a plain writable field — replacing it makes
  // `event.path` and downstream handlers see the internal route.
  event.url = newUrl
  // The underlying srvx request exposes `url` as a getter-only accessor, so
  // assigning `req.url` throws "Cannot set property url of #<Request> which
  // has only a getter" (500 on every deployment subdomain). Rewrite through
  // the `_url` setter instead so raw-URL readers stay in sync.
  ;(event.req as { _url: URL })._url = newUrl
})
