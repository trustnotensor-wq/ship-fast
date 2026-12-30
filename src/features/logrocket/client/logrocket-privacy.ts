/**
 * Privacy rules for session replay.
 *
 * LogRocket's defaults record everything: every text input's value, and every
 * network request and response including headers and bodies. On this product
 * that means the customer's prompt, their Clerk bearer token, the anonymous
 * owner secret, and checkout payloads would all be shipped to a third party.
 *
 * These sanitizers run inside the SDK before anything is transmitted, so the
 * data never leaves the browser rather than being scrubbed after arrival.
 *
 * The design is a **denylist of what may pass**, not an allowlist of what to
 * strip: a body is dropped unless its route is known to be safe, so a new
 * endpoint is private by default and cannot start leaking simply because
 * nobody remembered to add it here.
 */

/** Headers that carry authority and must never be recorded. */
export const REDACTED_HEADERS = [
  'authorization',
  'cookie',
  'set-cookie',
  'x-ship-fast-owner-secret',
  'x-convex-auth',
  'x-api-key',
]

/**
 * Routes whose request and response bodies are safe to record: they carry no
 * customer content, no credential, and no money. Everything else is dropped.
 */
export const BODY_SAFE_PATH_PREFIXES = [
  '/api/health',
  '/api/logrocket/',
  '/api/referrals/status',
]

export const REDACTED_PLACEHOLDER = '[redacted]'

/** Mirrors LogRocket's `IRequest`/`IResponse`, whose header values are nullable. */
type NetworkHeaders = Record<string, string | null | undefined>

type NetworkRequest = {
  url?: string
  headers?: NetworkHeaders
  body?: string | undefined
}

type NetworkResponse = {
  url?: string
  headers?: NetworkHeaders
  body?: string | undefined
}

const pathOf = (url: string | undefined): string => {
  if (!url) return ''
  try {
    return new URL(url, 'https://ship-fast.ai').pathname
  } catch {
    return ''
  }
}

export const isBodySafePath = (url: string | undefined): boolean => {
  const path = pathOf(url)
  if (path === '') return false
  return BODY_SAFE_PATH_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix,
  )
}

const redactHeaders = (
  headers: NetworkHeaders | undefined,
): NetworkHeaders | undefined => {
  if (headers === undefined) return undefined
  const result: NetworkHeaders = {}
  for (const [name, value] of Object.entries(headers)) {
    result[name] = REDACTED_HEADERS.includes(name.toLowerCase())
      ? REDACTED_PLACEHOLDER
      : value
  }
  return result
}

export const sanitizeNetworkRequest = <T extends NetworkRequest>(
  request: T,
): T => ({
  ...request,
  headers: redactHeaders(request.headers),
  body: isBodySafePath(request.url) ? request.body : undefined,
})

export const sanitizeNetworkResponse = <T extends NetworkResponse>(
  response: T,
): T => ({
  ...response,
  headers: redactHeaders(response.headers),
  body: isBodySafePath(response.url) ? response.body : undefined,
})

/**
 * The attribute LogRocket reads to opt a single element OUT of input masking.
 *
 * With `inputSanitizer: true` every input value is masked; an element tagged
 * with this attribute is recorded verbatim. This is the narrow escape hatch
 * that lets one field be visible without unmasking the whole page.
 *
 * @see LOGROCKET_DOM_PRIVACY
 */
export const LOGROCKET_PUBLIC_FIELD_ATTRIBUTE = 'data-public'

/**
 * DOM privacy. `inputSanitizer` masks the value of every input, textarea and
 * select — which is what carries the customer's prompt, their email during
 * sign-in, and any card detail rendered in an iframe fallback.
 *
 * `inputSanitizer` is ON, and this must stay on.
 *
 * It was turned OFF in ba3a8cf0c ("disable input masking so prompt field is
 * visible in replays") for a real and legitimate reason: with masking on, the
 * generation prompt — the single most useful thing in a support replay — was
 * invisible. But the switch is global, so paying for that one field cost us
 * every other field: the Clerk sign-in email and password, names, and every
 * checkout input were all being shipped to a third party.
 *
 * The intent of ba3a8cf0c is preserved WITHOUT that cost: masking is global
 * again, and the prompt field alone opts back in via LogRocket's
 * `data-public` attribute (`LOGROCKET_PUBLIC_FIELD_ATTRIBUTE`), applied to the
 * homepage prompt textarea. Prompt visible, everything else masked.
 *
 * So: do NOT set this back to `false` to make some field readable. Tag that
 * specific field with `data-public` instead — and only if it genuinely
 * carries no credential and no personal data.
 *
 * `textSanitizer` is deliberately left off: masking all page text would make a
 * replay useless for the support case it exists to serve, and rendered page
 * text is the customer's own generated site, which they can already see.
 */
export const LOGROCKET_DOM_PRIVACY = {
  inputSanitizer: true,
  textSanitizer: false,
} as const

export const LOGROCKET_NETWORK_PRIVACY = {
  requestSanitizer: sanitizeNetworkRequest,
  responseSanitizer: sanitizeNetworkResponse,
} as const
