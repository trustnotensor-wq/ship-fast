/**
 *
 * Generated components run in a sandboxed iframe with no access to API keys
 * or cross-origin endpoints. This proxy lets them call external APIs via
 * same-origin fetch('/api/proxy', {body: {url, method, body}}).
 *
 * Security:
 * - URL allowlist via SHIPFAST_PROXY_ALLOWLIST env (comma-separated domains),
 *   re-checked on every redirect hop rather than only on the initial URL
 * - No arbitrary URL forwarding — only allowlisted domains
 * - API key injection is opt-in (injectApiKey: true) and limited to
 *   low-value keys (Unsplash, NASA, Cat/Dog API). High-value server
 *   secrets (OpenAI, GitHub, Resend, Stripe) are never injected.
 * - Caller-supplied request headers are allowlisted, so a sandboxed app cannot
 *   attach its own Authorization/Cookie to a request leaving our server
 * - The response is served from OUR origin, so upstream response headers are
 *   allowlisted, Set-Cookie is never forwarded, the content type is forced to
 *   a non-executable one, and nosniff is always set. Without that, an upstream
 *   `text/html` body is same-origin XSS on ship-fast.ai.
 * - Per-IP rate limited: anonymous callers spend our egress here.
 */

import { payloadTooLargeResponse, readBoundedJson } from '@/lib/bounded-body'
import { httpProxyHits, rateLimitByIp } from '@/lib/rate-limit'

/** A proxied request describes a call; it is never a bulk upload. */
const MAX_PROXY_BODY_BYTES = 128_000
/** Outbound proxy calls per IP per 10 minutes. */
const MAX_PROXY_CALLS = 120

const DEFAULT_ALLOWLIST = [
  'api.open-meteo.com',
  'api.exchangerate-api.com',
  'restcountries.com',
  'api.coingecko.com',
  'api.unsplash.com',
  'api.npmjs.org',
  'hacker-news.firebaseio.com',
  'jsonplaceholder.typicode.com',
  'api.nasa.gov',
  'api.thecatapi.com',
  'api.thedogapi.com',
  'api.spotify.com',
  'api.twitter.com',
  'api.x.com',
  'api.posthog.com',
]

const getAllowlist = (): string[] => {
  const envList = process.env.SHIPFAST_PROXY_ALLOWLIST
  if (envList && envList.trim().length > 0) {
    return envList
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter((d) => d.length > 0)
  }
  return DEFAULT_ALLOWLIST
}

const isUrlAllowed = (url: string, allowlist: string[]): boolean => {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    return allowlist.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    )
  } catch {
    return false
  }
}

/** Map of env var names to inject as Bearer tokens for specific domains.
 * High-value server secrets (OpenAI, GitHub, Resend, Stripe) are intentionally
 * excluded — anonymous callers must never be able to route those credentials. */
const DOMAIN_API_KEY_ENVS: Record<string, string[]> = {
  'api.unsplash.com': ['UNSPLASH_ACCESS_KEY'],
  'api.nasa.gov': ['NASA_API_KEY'],
  'api.thecatapi.com': ['CAT_API_KEY'],
  'api.thedogapi.com': ['DOG_API_KEY'],
}

const getApiKeyForDomain = (domain: string): string | null => {
  const envNames = DOMAIN_API_KEY_ENVS[domain.toLowerCase()]
  if (!envNames) return null
  for (const envName of envNames) {
    const value = process.env[envName]
    if (value && value.trim().length > 0) return value.trim()
  }
  return null
}

interface ProxyRequestBody {
  url: string
  method?: string
  body?: string | Record<string, unknown> | null
  headers?: Record<string, string>
  injectApiKey?: boolean
}

/**
 * Request headers a generated app may set on the upstream call.
 *
 * Forwarding the caller's header map verbatim let a sandboxed app attach its
 * own `Authorization`, `Cookie`, or `Host` to a request leaving our server —
 * i.e. use us as a credentialed relay. Only content-negotiation headers pass;
 * `Authorization` is set exclusively by our own key injection below.
 */
const FORWARDABLE_REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'content-type',
])

/**
 * Response headers copied back to the browser.
 *
 * The proxy answers on the ship-fast.ai origin, so anything it echoes is
 * same-origin. Copying the upstream `Content-Type` turned an upstream
 * `text/html` body into stored same-origin XSS, and copying `Set-Cookie`
 * let an upstream service write cookies onto our own domain. The allowlist
 * is therefore explicit, and `Content-Type` is re-derived rather than copied.
 */
const COPYABLE_RESPONSE_HEADERS = new Set(['cache-control'])

const SAFE_ERROR_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'X-Content-Type-Options': 'nosniff',
}

const isRedirect = (status: number): boolean =>
  status === 301 ||
  status === 302 ||
  status === 303 ||
  status === 307 ||
  status === 308

/**
 * Content types the proxy is willing to serve back. Anything else is
 * downgraded to `application/octet-stream`, which no browser will execute or
 * render as a document.
 */
const safeResponseContentType = (upstream: string | null): string => {
  const base = (upstream ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? ''
  if (base === 'application/json' || base.endsWith('+json')) {
    return 'application/json; charset=utf-8'
  }
  if (base === 'text/plain') return 'text/plain; charset=utf-8'
  if (base.startsWith('image/') && !base.includes('svg')) {
    // SVG is excluded deliberately: browsers execute script inside it.
    return base
  }
  return 'application/octet-stream'
}

export async function createProxyResponse(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  }

  const limited = rateLimitByIp(request, httpProxyHits, MAX_PROXY_CALLS)
  if (limited !== null) return limited

  const parsed = await readBoundedJson(request, MAX_PROXY_BODY_BYTES)
  if (!parsed.ok) {
    return parsed.reason === 'too_large'
      ? payloadTooLargeResponse()
      : new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
          status: 400,
          headers: SAFE_ERROR_HEADERS,
        })
  }
  if (
    parsed.value === null ||
    typeof parsed.value !== 'object' ||
    Array.isArray(parsed.value)
  ) {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: SAFE_ERROR_HEADERS,
    })
  }
  const body = parsed.value as ProxyRequestBody

  if (!body.url || typeof body.url !== 'string') {
    return new Response(
      JSON.stringify({ error: 'Missing "url" field in request body' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const allowlist = getAllowlist()
  if (!isUrlAllowed(body.url, allowlist)) {
    return new Response(
      JSON.stringify({
        error: `URL not allowed. Domain must be in allowlist: ${allowlist.join(', ')}`,
        allowedDomains: allowlist,
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const method = (body.method || 'GET').toUpperCase()
  const allowedMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
  if (!allowedMethods.includes(method)) {
    return new Response(
      JSON.stringify({ error: `Method ${method} not allowed` }),
      { status: 405, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // Build headers. Only allowlisted caller headers are forwarded — see
  // FORWARDABLE_REQUEST_HEADERS.
  // Names are normalized to lower case so a caller cannot slip a second
  // `Content-Type` past the default below by changing its casing.
  const forwardHeaders: Record<string, string> = { accept: 'application/json' }
  for (const [name, value] of Object.entries(body.headers ?? {})) {
    if (typeof value !== 'string') continue
    const normalized = name.toLowerCase()
    if (!FORWARDABLE_REQUEST_HEADERS.has(normalized)) continue
    // Strip CR/LF so a header value cannot smuggle extra headers upstream.
    forwardHeaders[normalized] = value.replace(/[\r\n]/g, ' ').slice(0, 1_000)
  }

  // The URL actually fetched. Kept separate from `body.url` because key
  // injection writes a secret into it, and `body.url` is echoed back in the
  // error path — mutating it in place leaked the Unsplash key to the caller.
  let targetUrl = body.url
  let injectedCredentialOrigin: string | undefined

  // Inject API key only when explicitly requested — never by default.
  if (body.injectApiKey === true) {
    try {
      const parsedTarget = new URL(targetUrl)
      const domain = parsedTarget.hostname.toLowerCase()
      const apiKey = getApiKeyForDomain(domain)
      if (apiKey) {
        injectedCredentialOrigin = parsedTarget.origin
        if (domain === 'api.unsplash.com') {
          // Unsplash uses client_id query param — append to URL
          const sep = targetUrl.includes('?') ? '&' : '?'
          targetUrl = `${targetUrl}${sep}client_id=${encodeURIComponent(apiKey)}`
        } else {
          forwardHeaders['authorization'] = `Bearer ${apiKey}`
        }
      }
    } catch {
      // URL parsing already validated above
    }
  }

  // Build fetch options
  const fetchOptions: RequestInit = {
    method,
    headers: forwardHeaders,
  }

  if (body.body && method !== 'GET') {
    const bodyStr =
      typeof body.body === 'string' ? body.body : JSON.stringify(body.body)
    fetchOptions.body = bodyStr
    if (!forwardHeaders['content-type']) {
      forwardHeaders['content-type'] = 'application/json'
    }
  }

  // Redirects are followed manually so every hop is re-checked against the
  // allowlist. `redirect: 'follow'` let an allowlisted host bounce us to an
  // arbitrary origin — including internal addresses — after the check passed.
  fetchOptions.redirect = 'manual'

  try {
    let currentUrl = targetUrl
    let response = await fetch(currentUrl, fetchOptions)
    for (let hop = 0; hop < 3 && isRedirect(response.status); hop += 1) {
      const location = response.headers.get('location')
      if (location === null) break
      const next = new URL(location, currentUrl).toString()
      if (!isUrlAllowed(next, allowlist)) {
        return new Response(
          JSON.stringify({ error: 'Redirect target is not allowed.' }),
          { status: 403, headers: SAFE_ERROR_HEADERS },
        )
      }
      // A provider credential belongs to the origin it was selected for. Even
      // another allowlisted host must not receive it: bearer credentials stay
      // in `fetchOptions.headers`, and query credentials can otherwise be
      // propagated by a redirect Location chosen by the upstream provider.
      if (
        injectedCredentialOrigin !== undefined &&
        new URL(next).origin !== injectedCredentialOrigin
      ) {
        return new Response(
          JSON.stringify({
            error: 'Credentialed redirects must stay on-origin.',
          }),
          { status: 403, headers: SAFE_ERROR_HEADERS },
        )
      }
      currentUrl = next
      response = await fetch(currentUrl, fetchOptions)
    }
    if (isRedirect(response.status)) {
      return new Response(JSON.stringify({ error: 'Too many redirects.' }), {
        status: 502,
        headers: SAFE_ERROR_HEADERS,
      })
    }

    // Only allowlisted response headers are echoed, and never Set-Cookie:
    // this response is served from our own origin, so an upstream cookie or
    // content type would apply to ship-fast.ai itself.
    const responseHeaders: Record<string, string> = {
      'Content-Type': safeResponseContentType(
        response.headers.get('content-type'),
      ),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    }
    response.headers.forEach((value, key) => {
      if (COPYABLE_RESPONSE_HEADERS.has(key.toLowerCase())) {
        responseHeaders[key] = value
      }
    })

    const responseBody = await response.arrayBuffer()
    return new Response(responseBody, {
      status: response.status,
      headers: responseHeaders,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return new Response(
      JSON.stringify({
        error: 'Proxy fetch failed',
        message,
        url: body.url,
      }),
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    )
  }
}
