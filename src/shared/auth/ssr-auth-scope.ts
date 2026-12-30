import { deploymentSlugFromHostHeader } from '@/features/deployments/server/subdomain-slug-core'

/**
 * Which requests the Clerk request middleware may authenticate.
 *
 * Customer sites must stay anonymous: Clerk's `__client_uat` cookie is set on
 * the registrable domain, so a signed-in owner visiting `<slug>.ship-fast.ai`
 * sends it there too, and running Clerk would 307-handshake them through the
 * Clerk frontend API and append Clerk headers to a page we serve for a
 * customer. Those hosts, the internal `/deployed/` tree they are rewritten
 * to, API/export/preview paths and static assets are all skipped.
 */

const SKIPPED_PATH_PREFIXES = [
  '/api/',
  '/deployed/',
  '/export/',
  '/preview/',
  '/assets/',
  '/_serverFn/',
  // Vite dev server internals.
  '/@',
  '/src/',
  '/node_modules/',
]

const ASSET_EXTENSION = /\.[a-zA-Z0-9]{1,8}$/

function baseDomain(): string {
  return (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? 'ship-fast.ai')
    .toLowerCase()
    .replace(/^\.+|\.+$/g, '')
}

/** A request to a published `<slug>.<base domain>` customer site. */
export function isCustomerSiteRequest(request: Request): boolean {
  return (
    deploymentSlugFromHostHeader(
      requestHostHeader(request.headers),
      baseDomain(),
    ) !== undefined
  )
}

export function requestHostHeader(headers: Headers): string {
  return headers.get('x-forwarded-host') || headers.get('host') || ''
}

export function shouldAuthenticateRequest(request: Request): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false

  if (isCustomerSiteRequest(request)) return false

  const pathname = new URL(request.url).pathname
  if (SKIPPED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return false
  }
  return !ASSET_EXTENSION.test(pathname)
}
