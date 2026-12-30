import { createHash } from 'node:crypto'

/**
 * Client IP extraction and hashing.
 *
 * Lives in its own module (rather than in `session-create-response.ts`) so the
 * rate limiter can import it statically. It previously used `require()` inside
 * an ESM module to dodge a circular import, which would have thrown at the
 * first call.
 */

/**
 * Trust nothing by default.
 *
 * Every one of these headers is attacker-supplied unless the proxy directly in
 * front of this process overwrites it. The previous default trusted
 * `cf-connecting-ip`, `fly-client-ip` and `x-real-ip`, and checked them BEFORE
 * X-Forwarded-For. Production fronts the app with Traefik/Dokploy, which
 * overwrites `x-real-ip` but does not strip the Cloudflare or Fly headers — so
 * `curl -H 'cf-connecting-ip: 1.2.3.4'` minted a fresh identity on every
 * request and reset every per-IP rate limit and anonymous quota.
 *
 * The safe behaviour is now the default: with nothing configured we fall back
 * to the rightmost X-Forwarded-For entry, which is appended by our own edge
 * rather than claimed by the caller. A deployment that genuinely sits behind a
 * proxy setting one of these headers opts in explicitly via
 * `TRUSTED_PROXY_IP_HEADERS` (comma-separated, e.g. `cf-connecting-ip`).
 */
const DEFAULT_TRUSTED_PROXY_HEADERS: string[] = []

/**
 * Headers we accept as authoritative for the client IP, in priority order.
 * Only headers named in `TRUSTED_PROXY_IP_HEADERS` are consulted; an unset or
 * empty value trusts none of them.
 */
function trustedProxyHeaders(): string[] {
  const configured = process.env.TRUSTED_PROXY_IP_HEADERS
  if (configured === undefined) return DEFAULT_TRUSTED_PROXY_HEADERS
  return configured
    .split(',')
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * Extract the client IP from a header getter. The getter receives a
 * lowercased header name and returns the raw header value (or null/undefined).
 *
 * Exported so non-`Request` contexts (e.g. an h3/Nitro event, which exposes
 * headers via `getRequestHeader`) can reuse the same extraction logic without
 * constructing a synthetic `Request`.
 */
export function getClientIpFromHeaderGetter(
  getHeader: (name: string) => string | null | undefined,
): string {
  for (const header of trustedProxyHeaders()) {
    const value = getHeader(header)?.trim()
    if (value) return value
  }

  // X-Forwarded-For is a comma-separated chain: `client, proxy1, proxy2`.
  // The LEFTMOST entry is client-controlled and spoofable. The RIGHTMOST
  // entry is appended by the closest trusted proxy, so it is the IP as seen
  // by our own edge rather than the one the caller claims to have.
  const forwarded = getHeader('x-forwarded-for')
  if (forwarded) {
    const parts = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]!
  }

  return 'unknown'
}

export function getClientIp(request: Request): string {
  return getClientIpFromHeaderGetter((name) => request.headers.get(name))
}

export const IP_HASH_SALT_MISSING_ERROR =
  'SHIP_FAST_IP_HASH_SALT must be set in production: an unsalted IP hash is a rainbow-table lookup away from the raw address.'

/**
 * Product contract (PRODUCT-SPEC.md §Security — Identity & Secrets): the IP
 * hash salt is a 32-byte random secret. Anything shorter does not qualify,
 * because the entire IPv4 space becomes brute-forceable against a weak salt.
 */
export const IP_HASH_SALT_MIN_BYTES = 32

export const IP_HASH_SALT_TOO_SHORT_ERROR = `SHIP_FAST_IP_HASH_SALT must be at least ${IP_HASH_SALT_MIN_BYTES} bytes in production (PRODUCT-SPEC.md §Security — Identity & Secrets).`

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production'
}

/**
 * Hash a client IP for storage. The salt is mandatory in production — the
 * entire IPv4 space can be hashed in seconds, so an unsalted digest is
 * equivalent to storing the address in plaintext — and it must be a real
 * 32-byte random secret, not a short token. The salt lives in env because it
 * is a secret; rotate it annually per the same product contract.
 */
export function hashClientIp(
  ip: string,
  salt = process.env.SHIP_FAST_IP_HASH_SALT ?? '',
): string {
  if (isProduction()) {
    const saltBytes = Buffer.byteLength(salt, 'utf8')
    if (saltBytes === 0) {
      throw new Error(IP_HASH_SALT_MISSING_ERROR)
    }
    if (saltBytes < IP_HASH_SALT_MIN_BYTES) {
      throw new Error(IP_HASH_SALT_TOO_SHORT_ERROR)
    }
  }
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 48)
}
