/**
 * Cookie mirrors of the browser-held anonymous identity, so the server can
 * render what an anonymous owner sees (their side rail, their free-build
 * count) in the first HTML instead of the browser discovering it after
 * hydration.
 *
 * The browser stores (IndexedDB / localStorage) stay the source of truth;
 * these cookies only mirror them, are written by the browser, and carry
 * nothing the page's own scripts could not already read.
 *
 * - `sf_owner`: one per session, `Path=/generate/<sessionId>`, so each
 *   session's secret is only ever sent with that session's dashboard
 *   documents (never with API calls, other sessions or other pages).
 * - `sf_anon_client`: the anonymous client id (proof-event counts).
 */
export const OWNER_SECRET_COOKIE = 'sf_owner'
export const ANONYMOUS_CLIENT_COOKIE = 'sf_anon_client'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

const cookieAttributes = (maxAge: number): string =>
  `; Max-Age=${maxAge}; SameSite=Lax${
    window.location.protocol === 'https:' ? '; Secure' : ''
  }`

const ownerSecretPath = (sessionId: string): string =>
  `/generate/${encodeURIComponent(sessionId)}`

const canWriteCookies = (): boolean =>
  typeof document !== 'undefined' && typeof window !== 'undefined'

export function mirrorOwnerSecretCookie(
  sessionId: string,
  ownerSecret: string,
): void {
  if (!canWriteCookies() || !sessionId || !ownerSecret) return
  document.cookie = `${OWNER_SECRET_COOKIE}=${encodeURIComponent(
    ownerSecret,
  )}; Path=${ownerSecretPath(sessionId)}${cookieAttributes(ONE_YEAR_SECONDS)}`
}

export function forgetOwnerSecretCookie(sessionId: string): void {
  if (!canWriteCookies() || !sessionId) return
  document.cookie = `${OWNER_SECRET_COOKIE}=; Path=${ownerSecretPath(
    sessionId,
  )}${cookieAttributes(0)}`
}

export function mirrorAnonymousClientIdCookie(
  anonymousClientId: string | undefined,
): void {
  if (!canWriteCookies() || !anonymousClientId) return
  document.cookie = `${ANONYMOUS_CLIENT_COOKIE}=${encodeURIComponent(
    anonymousClientId,
  )}; Path=/${cookieAttributes(ONE_YEAR_SECONDS)}`
}
