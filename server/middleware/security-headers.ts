import { randomBytes } from 'node:crypto'
import { defineEventHandler, getRequestURL, setResponseHeaders } from 'h3'
import { CSP_NONCE_HEADER } from '../../src/lib/csp-nonce'

export { CSP_NONCE_HEADER }

/**
 * Baseline security headers for every response the app serves.
 *
 * Routes that serve untrusted generated HTML (the raw preview, deployment
 * previews) set their own, stricter, `Content-Security-Policy`; anything a
 * handler sets explicitly wins over what is applied here, so this only fills
 * in the pages that would otherwise ship with no policy at all.
 */

const isProduction = (): boolean => process.env.NODE_ENV === 'production'

/**
 * The app itself is a React SPA served by TanStack Start. It inlines
 * hydration state and styles. Scripts receive a request-scoped nonce; styles
 * remain inline until the stylesheet pipeline supports nonces.
 *
 * `wasm-unsafe-eval` permits WebAssembly instantiation for the launch-backdrop
 * particle simulation without also enabling JavaScript string evaluation.
 */
const createAppContentSecurityPolicy = (
  nonce: string,
  includeUpgradeInsecure: boolean,
): string =>
  [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https:",
    // Generated previews are rendered in sandboxed iframes on our own origin.
    "frame-src 'self' https: blob: data:",
    "frame-ancestors 'self'",
    "img-src 'self' https: data: blob:",
    "font-src 'self' https: data:",
    "media-src 'self' https: data: blob:",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https:",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https: blob:`,
    "connect-src 'self' https: wss:",
    // In local dev the server is HTTP only; upgrade-insecure-requests
    // forces the browser to rewrite every http:// fetch to https://,
    // which fails with a TLS error. Only enable it in production where
    // HTTPS is the baseline.
    ...(includeUpgradeInsecure ? ['upgrade-insecure-requests'] : []),
  ].join('; ')

const baseHeaders = (
  nonce: string,
  includeUpgradeInsecure: boolean,
): Record<string, string> => ({
  'Content-Security-Policy': createAppContentSecurityPolicy(
    nonce,
    includeUpgradeInsecure,
  ),
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=()',
})

/**
 * Paths that serve generated/untrusted documents and manage their own headers.
 * Applying the app policy here would either weaken theirs (a second CSP header
 * is intersected, not replaced — but X-Frame-Options is not) or break the
 * sandboxing they rely on.
 */
const SELF_MANAGED_PATH_PATTERN =
  /^\/(?:deployed\/|api\/pexels(?:\/|$)|api\/preview-doc(?:\/|$)|api\/site-doc(?:\/|$)|api\/sessions\/[^/]+\/preview-raw)/

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  if (SELF_MANAGED_PATH_PATTERN.test(path)) {
    // `CSP_NONCE_HEADER` is a REQUEST header this middleware writes and the
    // SSR renderer reads (`src/router.tsx`). On the paths handled above we
    // return before writing it, so drop anything the client sent under that
    // name — a caller-chosen nonce is worse than no nonce, because it would
    // be a value the attacker already knows.
    event.req.headers.delete(CSP_NONCE_HEADER)
    return
  }
  const nonce = randomBytes(16).toString('base64')
  event.req.headers.set(CSP_NONCE_HEADER, nonce)

  const production = isProduction()
  setResponseHeaders(event, {
    ...baseHeaders(nonce, production),
    // HSTS only in production: sending it from a local http:// dev server
    // pins the browser to https for localhost and breaks development.
    ...(production
      ? {
          'Strict-Transport-Security':
            'max-age=31536000; includeSubDomains; preload',
        }
      : {}),
  })
})
