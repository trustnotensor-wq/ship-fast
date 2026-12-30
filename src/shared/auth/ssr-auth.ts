import { createContext, useContext, useSyncExternalStore } from 'react'

/**
 * The signed-in state the server verified for this document request.
 *
 * Two parts, so that nothing in the document waits on the network:
 *
 * - `SsrAuthSeed` is decided locally by the request middleware
 *   (`src/start.ts`) from the Clerk session cookie — a JWT verified with the
 *   instance's public key, no network call. It is returned synchronously by
 *   the root route's `beforeLoad`, dehydrated with the root match, and drives
 *   the signed-in/signed-out layout in the FIRST HTML chunk.
 * - `SsrAuthDetails` (profile, Pro state) needs the Clerk API and Convex. It
 *   is started by the middleware, handed to the root route as an UNAWAITED
 *   promise and streamed: only the components that render it suspend
 *   (`SsrAuthDetailsBoundary`), and React streams them in when it resolves.
 *
 * After hydration clerk-js and the live Convex subscriptions are the source
 * of truth; the seed/details only decide what the server renders and what the
 * browser shows until those are ready.
 *
 * `unknown` means the server did not decide (Clerk not configured, a
 * customer-site host/path that must stay anonymous, a session Clerk wants to
 * re-sync through its handshake, or a verification failure) — consumers then
 * behave exactly as before SSR auth: unresolved until clerk-js loads.
 */
export type SsrAuthSeed =
  | { status: 'unknown'; clientIpHash: string | null }
  | { status: 'signed-out'; clientIpHash: string | null }
  | {
      status: 'signed-in'
      clientIpHash: string | null
      userId: string
      /**
       * `system_role` claim of the verified session token (Clerk session
       * token template), when present — admin without a network call.
       */
      systemRole: string | null
    }

export const unknownSsrAuthSeed: SsrAuthSeed = {
  status: 'unknown',
  clientIpHash: null,
}

export type SsrAuthProfile = {
  imageUrl: string | null
  firstName: string | null
  lastName: string | null
  username: string | null
  email: string | null
  /** Clerk `publicMetadata.system_role` (or `systemRole`), when set. */
  systemRole: string | null
}

export type SsrAuthDetails = {
  /**
   * `invalid`: Clerk refused to mint a token for the session (ended or
   * revoked) — the seed's signed-in state was stale. `unknown`: the check did
   * not complete (timeout, Clerk/Convex outage); keep the seed.
   */
  session: 'active' | 'invalid' | 'unknown'
  profile: SsrAuthProfile | null
  /** Pro subscription from `billing.getBillingOverview`; null = not read. */
  hasPro: boolean | null
}

export const unknownSsrAuthDetails: SsrAuthDetails = {
  session: 'unknown',
  profile: null,
  hasPro: null,
}

/**
 * What the request middleware hands the router through the TanStack Start
 * global context. `seed` is ready synchronously; `details` (signed-in only)
 * never rejects.
 */
export type SsrAuthHolder = {
  seed: SsrAuthSeed
  details: Promise<SsrAuthDetails> | null
  /**
   * The request's Convex token (Clerk `convex` template), minted at most once
   * per request and shared with `details`. Server-only — the holder lives in
   * the Start request context and is never serialized. Resolves null when
   * signed out or when the mint failed; never rejects.
   */
  getConvexToken: () => Promise<string | null>
}

/** Root route context: what `beforeLoad` returns (and the root match dehydrates). */
export type RootSsrAuth = {
  seed: SsrAuthSeed
  details: Promise<SsrAuthDetails> | null
}

export const SSR_AUTH_CONTEXT_KEY = 'shipFastSsrAuth'

/**
 * Window flag set by a tiny inline script in the first HTML chunk of a
 * signed-in document (no token, no user data). `getRouter` reads it before
 * the Convex websocket subscribes anything, to hold the socket until the
 * user's token is available.
 */
export const SSR_SIGNED_IN_FLAG = '__SF_SIGNED_IN__'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSeed(value: unknown): value is SsrAuthSeed {
  if (!isRecord(value)) return false
  const { status } = value
  if (status === 'signed-in') return typeof value.userId === 'string'
  return status === 'unknown' || status === 'signed-out'
}

/** Narrow the untyped TanStack Start global context to our holder. */
export function readSsrAuthHolder(startContext: unknown): SsrAuthHolder | null {
  if (!isRecord(startContext)) return null
  const holder = startContext[SSR_AUTH_CONTEXT_KEY]
  if (!isRecord(holder) || !isSeed(holder.seed)) return null
  const { details, getConvexToken } = holder
  return {
    seed: holder.seed,
    details: details instanceof Promise ? details : null,
    getConvexToken:
      typeof getConvexToken === 'function'
        ? async () => {
            const token: unknown = await getConvexToken()
            return typeof token === 'string' ? token : null
          }
        : async () => null,
  }
}

/** Admin is a Clerk `publicMetadata` role, same rule as `useIsAdmin`. */
export function isAdminSystemRole(role: string | null | undefined): boolean {
  return role === 'admin'
}

// ── React context ───────────────────────────────────────────────────────────

const SsrAuthSeedContext = createContext<SsrAuthSeed>(unknownSsrAuthSeed)
export const SsrAuthSeedProvider = SsrAuthSeedContext.Provider

/** The request's server-verified auth seed (or `unknown` outside the app). */
export function useSsrAuthSeed(): SsrAuthSeed {
  return useContext(SsrAuthSeedContext)
}

const SsrAuthDetailsPromiseContext =
  createContext<Promise<SsrAuthDetails> | null>(null)
export const SsrAuthDetailsPromiseProvider =
  SsrAuthDetailsPromiseContext.Provider

/**
 * The streamed details promise, for suspending readers only
 * (`SsrAuthDetailsBoundary`). Null when the server had nothing to stream.
 */
export function useSsrAuthDetailsPromise(): Promise<SsrAuthDetails> | null {
  return useContext(SsrAuthDetailsPromiseContext)
}

// ── Non-suspending view of the streamed details (browser, after hydration) ──
//
// Hooks that must not suspend (useProStatus, useClerkReady) read the details
// through this store. Its server snapshot is always null, so the server
// render and the hydration render agree (both without details); the resolved
// value is applied right after hydration. Components that need the details
// in the server HTML read the promise inside `SsrAuthDetailsBoundary`.

let streamedDetails: SsrAuthDetails | null = null
const streamedDetailsListeners = new Set<() => void>()

export function publishStreamedSsrAuthDetails(details: SsrAuthDetails): void {
  if (streamedDetails === details) return
  streamedDetails = details
  for (const listener of streamedDetailsListeners) listener()
}

function subscribeStreamedDetails(listener: () => void) {
  streamedDetailsListeners.add(listener)
  return () => {
    streamedDetailsListeners.delete(listener)
  }
}

export function useStreamedSsrAuthDetails(): SsrAuthDetails | null {
  return useSyncExternalStore(
    subscribeStreamedDetails,
    () => streamedDetails,
    () => null,
  )
}
