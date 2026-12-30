/**
 * Pure deployment-slug resolution shared by every layer that maps a request
 * host to the internal `/deployed/<slug>` route tree:
 *
 * - `./subdomain-slug.ts` — client-safe wrapper (import.meta.env + BASE_DOMAIN)
 * - `vite.config.ts` — Vite dev-server middleware (bundled config, plain Node)
 * - `server/middleware/subdomain-rewrite.ts` — Nitro production middleware
 *
 * The module is intentionally dependency-free: the Vite config bundle cannot
 * resolve the `@/` alias or `import.meta.env`, and each runtime resolves the
 * base domain differently — callers pass it in.
 */

/**
 * Host labels that never represent a deployment slug (app infrastructure).
 * Kept in sync with the public metadata resolver.
 */
export const RESERVED_HOST_LABELS = new Set([
  'admin',
  'agent',
  'api',
  'app',
  'assets',
  'canva',
  'cdn',
  'convex',
  'convex-backend',
  'convex-dashboard',
  'convex-studio',
  'dashboard',
  'dev',
  'free-preview',
  'medusa',
  'partners',
  'staging',
  'www',
])

const normalizeSlug = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)

/**
 * Extract the bare hostname from a `Host` / `X-Forwarded-Host` header value:
 * takes the first entry of a proxy chain and drops any `:port` suffix.
 */
export const hostnameFromHostHeader = (host: string): string =>
  host.split(',')[0]?.trim().split(':')[0]?.toLowerCase() ?? ''

/**
 * Resolve a Ship Fast deployment slug from an already-normalized hostname.
 * Returns `undefined` for the base domain, `www`, reserved host labels,
 * multi-label subdomains, or non-matching hosts.
 */
export const deploymentSlugFromHostname = (
  hostname: string,
  baseDomain: string,
): string | undefined => {
  const normalizedBaseDomain = baseDomain
    .toLowerCase()
    .replace(/^\.+|\.+$/g, '')
  if (!hostname || !normalizedBaseDomain) return undefined
  if (
    hostname === normalizedBaseDomain ||
    hostname === `www.${normalizedBaseDomain}`
  ) {
    return undefined
  }
  if (!hostname.endsWith(`.${normalizedBaseDomain}`)) return undefined

  const label = hostname.slice(0, -1 * `.${normalizedBaseDomain}`.length)
  if (!label || label.includes('.') || RESERVED_HOST_LABELS.has(label)) {
    return undefined
  }

  return normalizeSlug(label) || undefined
}

/**
 * Header-level variant of {@link deploymentSlugFromHostname}: normalizes the
 * raw `Host` / `X-Forwarded-Host` header first.
 */
export const deploymentSlugFromHostHeader = (
  host: string,
  baseDomain: string,
): string | undefined =>
  deploymentSlugFromHostname(hostnameFromHostHeader(host), baseDomain)
