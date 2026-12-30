/**
 * Canonical transport for anonymous owner secrets.
 *
 * The product contract permits exactly one public transport for an anonymous
 * owner secret: the `x-ship-fast-owner-secret` request header. Query strings
 * leak through referrers, proxy logs, browser history, and analytics
 * (OWASP ASVS 8.3.1 / CWE-598); JSON bodies leak through request mirroring and
 * error reporters and previously allowed silent legacy aliases.
 *
 * Every public HTTP route must read the secret through `readOwnerSecretHeader`, and
 * every client must attach it through `ownerSecretHeaders`. Convex function
 * arguments are a server-internal boundary, not public HTTP transport, and are
 * intentionally unaffected.
 */

export const OWNER_SECRET_HEADER = 'x-ship-fast-owner-secret'

/**
 * Transports that are explicitly rejected. Kept as data so the route matrix
 * tests can enumerate them instead of restating them by hand.
 */
export const REJECTED_OWNER_SECRET_BODY_KEYS = [
  'anonymousOwnerSecret',
  'anonOwnerSecret',
  'ownerSecret',
  'owner_secret',
] as const

export const REJECTED_OWNER_SECRET_HEADERS = [
  'x-anonymous-owner-secret',
  'x-owner-secret',
  'x-ship-fast-anon-owner-secret',
] as const

export const REJECTED_OWNER_SECRET_QUERY_KEYS = [
  'anonymousOwnerSecret',
  'anonOwnerSecret',
  'ownerSecret',
  'secret',
] as const

type HeaderSource = Pick<Headers, 'get'>

const readHeaderValue = (headers: HeaderSource): string | undefined => {
  const raw = headers.get(OWNER_SECRET_HEADER)
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/**
 * Reads the anonymous owner secret from the only permitted public transport.
 * Returns `undefined` when the header is absent, blank, or whitespace-only, so
 * callers never receive an empty-string credential that could compare equal to
 * an unset stored value.
 */
export const readOwnerSecretHeader = (request: {
  headers: HeaderSource
}): string | undefined => readHeaderValue(request.headers)

/**
 * Builds the outbound header map for a request that may carry an anonymous
 * owner secret. Returns an empty object for signed-in callers so no empty
 * header is ever emitted.
 */
export const ownerSecretHeaders = (
  secret: string | null | undefined,
): Record<string, string> => {
  const trimmed = typeof secret === 'string' ? secret.trim() : ''
  return trimmed.length > 0 ? { [OWNER_SECRET_HEADER]: trimmed } : {}
}
