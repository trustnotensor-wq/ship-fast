/**
 * Server-only half of authenticated SSR. Imported dynamically from the
 * request middleware in `src/start.ts`, so none of it (Clerk backend, the
 * Convex HTTP client, node:crypto) reaches a client chunk.
 *
 * Cost model — identical for every visitor, nothing cached per user:
 * - Deciding signed-in vs signed-out is local: Clerk verifies the session
 *   JWT with the instance's public key (`CLERK_JWT_KEY`, or the JWKS Clerk's
 *   SDK fetches once per process). The IP hash is a local HMAC. Nothing in
 *   the document waits on the network.
 * - For a signed-in visitor the profile (Clerk API) and the Pro state (mint
 *   the Convex token via the Clerk API, then one Convex query) are fetched
 *   per request, in parallel where possible, and STREAMED: the root route
 *   receives them as an unawaited promise and only the components that render
 *   them suspend. Every call has a deadline; a miss resolves the promise with
 *   "unknown" (the browser fills the details in), never a failed page.
 */
import {
  AuthStatus,
  createClerkRequest,
  signedOutAuthObject,
} from '@clerk/backend/internal'
import { clerkClient } from '@clerk/tanstack-react-start/server'

import { api } from '../../../../convex/_generated/api'
import { getClientIp, hashClientIp } from '@/lib/client-ip'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import type {
  SsrAuthDetails,
  SsrAuthProfile,
  SsrAuthSeed,
} from '@/shared/auth/ssr-auth'

const CONVEX_TOKEN_TIMEOUT_MS = 1_200
const PROFILE_TIMEOUT_MS = 1_200
const BILLING_TIMEOUT_MS = 1_000

/**
 * Clerk session tokens live 60 s and clerk-js refreshes them only while a tab
 * is open, so the cookie of almost every returning visitor carries an
 * expired token. Standard Clerk SSR answers that with a 307 handshake through
 * the Clerk frontend API before the page — a full extra round trip. Instead
 * the token's signature is verified as usual and its expiry is accepted
 * within this window (Clerk's `clockSkewInMs`): the token still proves which
 * user and session this browser holds, which is all the layout needs. Session
 * LIVENESS is then enforced by the Clerk API when the Convex token is minted
 * for that session id (an ended/revoked session fails there and the browser
 * drops the signed-in layout), and clerk-js re-validates the session itself
 * as soon as it loads. Matches Clerk's default maximum session lifetime.
 */
const EXPIRED_SESSION_TOKEN_GRACE_MS = 7 * 24 * 60 * 60_000
/** Clerk's default clock skew for a strictly valid token. */
const STRICT_CLOCK_SKEW_MS = 5_000

type ServerSession = {
  userId: string
  sessionId: string
  systemRole: string | null
  /** False when the token verified only thanks to the expiry grace window. */
  tokenFresh: boolean
  getToken: (options: { template: string }) => Promise<string | null>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readSystemRole(source: unknown): string | null {
  if (!isRecord(source)) return null
  const role = source.system_role ?? source.systemRole
  return typeof role === 'string' && role.length > 0 ? role : null
}

/** Narrow Clerk's auth object to a signed-in session, else null. */
export function readSignedInSession(authObject: unknown): ServerSession | null {
  if (!isRecord(authObject)) return null
  const { userId, sessionId, getToken, tokenType, sessionClaims } = authObject
  if (tokenType !== undefined && tokenType !== 'session_token') return null
  if (typeof userId !== 'string' || userId.length === 0) return null
  if (typeof sessionId !== 'string' || sessionId.length === 0) return null
  if (typeof getToken !== 'function') return null
  const exp = isRecord(sessionClaims) ? sessionClaims.exp : undefined
  return {
    userId,
    sessionId,
    systemRole: readSystemRole(sessionClaims),
    tokenFresh:
      typeof exp === 'number' && exp * 1000 > Date.now() - STRICT_CLOCK_SKEW_MS,
    getToken: async (options) => {
      const token: unknown = await getToken(options)
      return typeof token === 'string' ? token : null
    },
  }
}

type Outcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'failed'; error: unknown }
  | { kind: 'timeout' }

async function withDeadline<T>(
  label: string,
  timeoutMs: number,
  task: () => Promise<T>,
): Promise<Outcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<Outcome<T>>((resolve) => {
    timer = setTimeout(() => {
      console.warn(
        `[ssr-auth] ${label} exceeded ${timeoutMs}ms; streaming without it`,
      )
      resolve({ kind: 'timeout' })
    }, timeoutMs)
  })
  const run = task().then(
    (value): Outcome<T> => ({ kind: 'ok', value }),
    (error: unknown): Outcome<T> => ({ kind: 'failed', error }),
  )
  try {
    return await Promise.race([run, deadline])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function errorStatus(error: unknown): number | null {
  if (!isRecord(error)) return null
  return typeof error.status === 'number' ? error.status : null
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The Clerk API answers a token request for an ended/revoked session with a
 * 4xx. Rate limiting (429) and anything else say nothing about the session.
 */
function isSessionRejection(error: unknown): boolean {
  const status = errorStatus(error)
  return status !== null && status >= 400 && status < 500 && status !== 429
}

async function fetchUserProfile(userId: string): Promise<SsrAuthProfile> {
  const user = await clerkClient().users.getUser(userId)
  return {
    imageUrl: user.imageUrl || null,
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    email: user.primaryEmailAddress?.emailAddress ?? null,
    systemRole: readSystemRole(user.publicMetadata),
  }
}

async function fetchBillingOverview(convexToken: string): Promise<unknown> {
  const client = createRuntimeConvexHttpClient(BILLING_TIMEOUT_MS)
  client.setAuth(convexToken)
  return await client.query(api.billing.getBillingOverview, {})
}

export function readHasPro(billingOverview: unknown): boolean | null {
  if (!isRecord(billingOverview)) return null
  const subscription = billingOverview.subscription
  if (!isRecord(subscription) || typeof subscription.active !== 'boolean') {
    return null
  }
  return subscription.active
}

type TokenMint = () => Promise<Outcome<string | null>>

/**
 * The request's Convex token mint: at most ONE Clerk API call per request,
 * shared by the streamed details and route loaders (`getServerConvexToken`).
 * Scoped to the request object — nothing is cached across requests.
 */
function createRequestTokenMint(session: ServerSession): TokenMint {
  let pending: Promise<Outcome<string | null>> | undefined
  return () => {
    pending ??= withDeadline('convex token', CONVEX_TOKEN_TIMEOUT_MS, () =>
      session.getToken({ template: 'convex' }),
    )
    return pending
  }
}

/**
 * Profile + Pro state for a signed-in request, fetched fresh (no cache).
 * Never rejects. The Convex token is used only on the server (the Pro read,
 * route loaders) and is never sent to the browser.
 */
async function loadSsrAuthDetails(
  session: ServerSession,
  mintConvexToken: TokenMint,
): Promise<SsrAuthDetails> {
  const [tokenOutcome, profileOutcome] = await Promise.all([
    mintConvexToken(),
    withDeadline('user profile', PROFILE_TIMEOUT_MS, () =>
      fetchUserProfile(session.userId),
    ),
  ])

  if (
    tokenOutcome.kind === 'failed' &&
    isSessionRejection(tokenOutcome.error)
  ) {
    // Ended/revoked session: the (expired) token in the cookie was stale.
    return { session: 'invalid', profile: null, hasPro: null }
  }
  if (tokenOutcome.kind === 'failed') {
    console.warn(
      '[ssr-auth] convex token failed; streaming without it:',
      describeError(tokenOutcome.error),
    )
  }
  if (profileOutcome.kind === 'failed') {
    console.warn(
      '[ssr-auth] user profile failed; streaming without it:',
      describeError(profileOutcome.error),
    )
  }

  const convexToken = tokenOutcome.kind === 'ok' ? tokenOutcome.value : null
  const profile = profileOutcome.kind === 'ok' ? profileOutcome.value : null

  let hasPro: boolean | null = null
  if (convexToken !== null) {
    const billing = await withDeadline(
      'billing overview',
      BILLING_TIMEOUT_MS,
      () => fetchBillingOverview(convexToken),
    )
    if (billing.kind === 'ok') hasPro = readHasPro(billing.value)
    else if (billing.kind === 'failed') {
      console.warn(
        '[ssr-auth] billing overview failed; streaming without it:',
        describeError(billing.error),
      )
    }
  }

  return {
    session: convexToken !== null ? 'active' : 'unknown',
    profile,
    hasPro,
  }
}

function readClientIpHash(request: Request): string | null {
  try {
    return hashClientIp(getClientIp(request))
  } catch {
    return null
  }
}

function appendVary(headers: Headers, value: string): void {
  const current = headers.get('Vary')
  if (current === null || current.trim() === '') {
    headers.set('Vary', value)
    return
  }
  const parts = current.split(',').map((part) => part.trim().toLowerCase())
  if (parts.includes('*') || parts.includes(value.toLowerCase())) return
  headers.set('Vary', `${current}, ${value}`)
}

/**
 * Documents rendered after reading the session cookie vary by cookie, and a
 * signed-in document carries that user's identity — never cacheable by a
 * shared cache or the back/forward store of another account.
 */
export function applySsrAuthResponseHeaders(
  response: Response,
  signedIn: boolean,
  request: Request,
): void {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return
  // A server-rendered dashboard carries the visitor's own data — for an
  // anonymous owner, the owner secret its hydration render needs — whether
  // or not they are signed in.
  const isDashboard = new URL(request.url).pathname.startsWith('/generate/')
  try {
    appendVary(response.headers, 'Cookie')
    if (signedIn || isDashboard) {
      response.headers.set('Cache-Control', 'private, no-store')
    }
  } catch {
    // Immutable headers (a cached/static Response): nothing user-specific
    // was rendered into it.
  }
}

function env(name: string): string | undefined {
  const value = process.env[name]
  return value === undefined || value.trim() === '' ? undefined : value
}

type RequestState = Awaited<
  ReturnType<ReturnType<typeof clerkClient>['authenticateRequest']>
>

/**
 * The `__internal_clerk_state` payload `ClerkProvider` reads from the Start
 * global context (`clerkInitialState`), mirroring
 * `@clerk/tanstack-react-start`'s own `clerkMiddleware`, so clerk-js boots
 * with the server's auth state instead of "not loaded".
 */
function toClerkInitialState(requestState: RequestState) {
  return {
    __internal_clerk_state: {
      __clerk_ssr_state: requestState.toAuth(),
      __publishableKey: requestState.publishableKey,
      __proxyUrl: requestState.proxyUrl,
      __domain: requestState.domain,
      __isSatellite: requestState.isSatellite,
      __signInUrl: requestState.signInUrl,
      __signUpUrl: requestState.signUpUrl,
      __afterSignInUrl: requestState.afterSignInUrl,
      __afterSignUpUrl: requestState.afterSignUpUrl,
      __clerkJSUrl: env('CLERK_JS') ?? env('CLERK_JS_URL'),
      __clerkJSVersion: env('CLERK_JS_VERSION'),
      __clerkUIUrl: env('CLERK_UI_URL'),
      __clerkUIVersion: env('CLERK_UI_VERSION'),
      __telemetryDisabled: env('CLERK_TELEMETRY_DISABLED') === 'true',
      __telemetryDebug: env('CLERK_TELEMETRY_DEBUG') === 'true',
      __signInForceRedirectUrl: env('CLERK_SIGN_IN_FORCE_REDIRECT_URL') ?? '',
      __signUpForceRedirectUrl: env('CLERK_SIGN_UP_FORCE_REDIRECT_URL') ?? '',
      __signInFallbackRedirectUrl:
        env('CLERK_SIGN_IN_FALLBACK_REDIRECT_URL') ?? '',
      __signUpFallbackRedirectUrl:
        env('CLERK_SIGN_UP_FALLBACK_REDIRECT_URL') ?? '',
    },
  }
}

export type DocumentAuthentication =
  | {
      /**
       * Clerk wants to re-sync this browser through its handshake (e.g. a
       * session cookie older than the client's last sign-in, a missing dev
       * browser token). No redirect: render as `unknown`, exactly like a
       * page without SSR auth, and let clerk-js resolve it.
       */
      kind: 'unresolved'
      reason: string
    }
  | {
      kind: 'authenticated'
      /** Start global context entries `ClerkProvider` / `auth()` read. */
      clerkContext: {
        clerkInitialState: ReturnType<typeof toClerkInitialState>
        auth: () => unknown
      }
      seed: SsrAuthSeed
      /** Started for router (document) requests only; never rejects. */
      startDetails: () => Promise<SsrAuthDetails>
      /**
       * The request's Convex token (null when signed out or the mint
       * failed). Shares the single per-request mint with `startDetails`.
       */
      getConvexToken: () => Promise<string | null>
      signedIn: boolean
      /** Clerk's response headers (debug headers; no redirect is ever sent). */
      responseHeaders: Headers
    }

/**
 * Clerk's request authentication — the same steps as
 * `@clerk/tanstack-react-start`'s `clerkMiddleware`, minus the handshake
 * redirect, with an expired-token grace window (see
 * `EXPIRED_SESSION_TOKEN_GRACE_MS`). Local only: no network call besides the
 * once-per-process JWKS fetch when `CLERK_JWT_KEY` is not set.
 */
export async function authenticateDocumentRequest(
  request: Request,
): Promise<DocumentAuthentication> {
  const clerkRequest = createClerkRequest(request)
  const requestState = await clerkClient().authenticateRequest(clerkRequest, {
    acceptsToken: 'session_token',
    jwtKey: env('CLERK_JWT_KEY'),
    clockSkewInMs: EXPIRED_SESSION_TOKEN_GRACE_MS,
    signInUrl: env('CLERK_SIGN_IN_URL') ?? env('VITE_CLERK_SIGN_IN_URL'),
    signUpUrl: env('CLERK_SIGN_UP_URL') ?? env('VITE_CLERK_SIGN_UP_URL'),
  })

  if (requestState.status === AuthStatus.Handshake) {
    return { kind: 'unresolved', reason: requestState.reason ?? 'handshake' }
  }

  const authObject: unknown = requestState.toAuth()
  const session = readSignedInSession(authObject)
  const clientIpHash = readClientIpHash(request)
  const seed: SsrAuthSeed =
    session === null
      ? { status: 'signed-out', clientIpHash }
      : {
          status: 'signed-in',
          clientIpHash,
          userId: session.userId,
          systemRole: session.systemRole,
        }

  const mintConvexToken: TokenMint | null =
    session === null ? null : createRequestTokenMint(session)

  return {
    kind: 'authenticated',
    clerkContext: {
      clerkInitialState: toClerkInitialState(requestState),
      // Clerk's server `auth()` must keep strict expiry semantics: a token
      // accepted only through the grace window renders the layout but never
      // authorizes anything on the server.
      auth: () =>
        session !== null && !session.tokenFresh
          ? signedOutAuthObject()
          : requestState.toAuth(),
    },
    seed,
    startDetails: () =>
      session === null || mintConvexToken === null
        ? Promise.resolve({ session: 'unknown', profile: null, hasPro: null })
        : loadSsrAuthDetails(session, mintConvexToken).catch(
            (error: unknown): SsrAuthDetails => {
              console.warn(
                '[ssr-auth] details failed; streaming without them:',
                describeError(error),
              )
              return { session: 'unknown', profile: null, hasPro: null }
            },
          ),
    getConvexToken: async () => {
      if (mintConvexToken === null) return null
      const outcome = await mintConvexToken()
      return outcome.kind === 'ok' ? outcome.value : null
    },
    signedIn: session !== null,
    responseHeaders: requestState.headers,
  }
}
