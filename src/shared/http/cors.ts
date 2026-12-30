/**
 * Shared CORS policy for browser-callable application APIs.
 *
 * Origins are exact URL origins, never suffix matches or wildcards. The
 * deployed app origin remains an allowed fallback so a missing optional list
 * cannot turn a same-origin request into an accidental cross-origin grant.
 */
const normalizeOrigin = (value: string): string | undefined => {
  try {
    const url = new URL(value.trim())
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      return undefined
    }
    return url.origin
  } catch {
    return undefined
  }
}

const configuredOrigins = (): Set<string> => {
  const origins = new Set<string>()
  const configured = process.env.APP_ALLOWED_ORIGINS ?? ''
  const appBaseUrl = process.env.APP_BASE_URL ?? ''

  for (const value of [...configured.split(','), appBaseUrl]) {
    const origin = normalizeOrigin(value)
    if (origin !== undefined) origins.add(origin)
  }
  return origins
}

export const isAllowedAppOrigin = (request: Request): boolean => {
  const origin = request.headers.get('origin')
  if (origin === null) return true
  return configuredOrigins().has(origin)
}

/**
 * True when the browser's `Origin` names the very host this request was sent
 * to (`x-forwarded-host` behind the proxy, else the request URL's host).
 *
 * This is an exact same-origin match, not a suffix match: it lets a published
 * site on its own subdomain (e.g. `<slug>.staging.ship-fast.ai`) call its own
 * same-origin endpoints without listing every customer subdomain, while a
 * cross-site page still cannot. Browsers do not let page script forge
 * `Origin`. Callers opt in per route.
 */
export const isSameOriginRequest = (request: Request): boolean => {
  const origin = request.headers.get('origin')
  if (origin === null) return true
  let originHost: string
  try {
    originHost = new URL(origin).host.toLowerCase()
  } catch {
    return false
  }
  const forwardedHost = request.headers.get('x-forwarded-host')
  const requestHost = (forwardedHost ?? new URL(request.url).host)
    .split(',')[0]
    ?.trim()
    .toLowerCase()
  return requestHost !== undefined && requestHost === originHost
}

export const isAllowedAppOriginOrReferer = (request: Request): boolean => {
  const origin = request.headers.get('origin')
  if (origin !== null) {
    return configuredOrigins().has(origin)
  }
  const referer = request.headers.get('referer')
  if (referer === null) return true
  try {
    return configuredOrigins().has(new URL(referer).origin)
  } catch {
    return false
  }
}

export const corsHeadersFor = (request: Request): Record<string, string> => {
  const origin = request.headers.get('origin')
  if (origin === null || !configuredOrigins().has(origin)) return {}

  return {
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers':
      'authorization, content-type, x-ship-fast-owner-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
  }
}
