import { useConvexAuth } from 'convex/react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { useClerkReady } from '@/shared/auth/use-optional-auth'

/**
 * Whether the Convex client has finished deciding who the viewer is.
 *
 * Convex queries that gate on identity (a private session's generation view)
 * answer `null` to an anonymous caller. While clerk-js is still loading, the
 * Convex websocket can run those queries without a token, so a `null` in that
 * window means "not authenticated YET", not "does not exist". Reading it as
 * missing showed owners a terminal "Project missing" screen for their own
 * private site until the authenticated re-run arrived (LogRocket staging
 * session 6-01a1c411-e7bc-7f29-96f0-ba9f9e70590b: the screen painted 0.36s
 * after clerk-js first requested a token, the site was intact).
 */
export type ConvexAuthState = {
  /** True until Convex has confirmed (or ruled out) the viewer's identity. */
  isLoading: boolean
  isAuthenticated: boolean
}

/**
 * Without a Clerk-backed Convex provider (anonymous build, no Convex) there
 * is no identity to wait for: the viewer is settled as anonymous.
 */
const settledAnonymous: ConvexAuthState = {
  isLoading: false,
  isAuthenticated: false,
}

const ConvexAuthStateContext = createContext<ConvexAuthState>(settledAnonymous)

/**
 * Mount inside `ConvexProviderWithClerk`: republishes its auth state through a
 * context that also has a safe default, so consumers work under the anonymous
 * `ConvexProvider` too (where `useConvexAuth` itself would throw).
 */
export const ConvexAuthStateBridge = ({
  children,
}: {
  children: ReactNode
}) => {
  const convexAuth = useConvexAuth()
  const clerk = useClerkReady()
  const pending = isIdentityPending({
    clerkLoaded: clerk.isLoaded,
    clerkSignedIn: clerk.isSignedIn,
    convexLoading: convexAuth.isLoading,
    convexAuthenticated: convexAuth.isAuthenticated,
  })
  const gaveUp = useAuthWaitDeadline(pending)
  const isAuthenticated = convexAuth.isAuthenticated
  const value = useMemo(
    () => ({ isLoading: pending && !gaveUp, isAuthenticated }),
    [gaveUp, isAuthenticated, pending],
  )
  return (
    <ConvexAuthStateContext.Provider value={value}>
      {children}
    </ConvexAuthStateContext.Provider>
  )
}

/**
 * Whether the viewer's identity is still unknown to Convex.
 *
 * `useConvexAuth` alone is not enough: Clerk's `useAuth` starts from the SSR
 * auth state, so a page the server rendered as signed out (e.g. Safari dropped
 * the session cookie on the document request) reports "settled, anonymous"
 * before clerk-js has even loaded — then flips to signed in. So identity is
 * pending while clerk-js itself has not loaded (`clerkLoaded` is the live
 * clerk-js flag, never the SSR seed), or while a signed-in Clerk user has not
 * yet been confirmed by the Convex backend.
 */
export const isIdentityPending = ({
  clerkLoaded,
  clerkSignedIn,
  convexLoading,
  convexAuthenticated,
}: {
  clerkLoaded: boolean
  clerkSignedIn: boolean
  convexLoading: boolean
  convexAuthenticated: boolean
}): boolean =>
  convexLoading || !clerkLoaded || (clerkSignedIn && !convexAuthenticated)

/**
 * Upper bound on waiting for auth. clerk-js can fail to load (blocked script,
 * offline): Convex auth then never settles, and an unbounded wait would turn a
 * genuinely missing project into an endless loader. Matches the 20s bound
 * `fetchConvexTokenAfterClerkLoads` already puts on the same wait.
 */
export const AUTH_SETTLE_TIMEOUT_MS = 20_000

const useAuthWaitDeadline = (isLoading: boolean): boolean => {
  const [gaveUp, setGaveUp] = useState(false)
  // A settled episode resets the deadline for the next one (sign-out, then
  // sign-in again); adjusting state during render avoids an extra effect pass.
  if (!isLoading && gaveUp) setGaveUp(false)
  useEffect(() => {
    if (!isLoading) return
    const timer = window.setTimeout(
      () => setGaveUp(true),
      AUTH_SETTLE_TIMEOUT_MS,
    )
    return () => window.clearTimeout(timer)
  }, [isLoading])
  return gaveUp
}

export const useConvexAuthState = (): ConvexAuthState =>
  useContext(ConvexAuthStateContext)

/**
 * A `null` from an identity-gated query is only conclusive once auth has
 * settled; before that it is reported as still loading (`undefined`).
 */
export const settleIdentityGatedResult = <T,>(
  result: T | null | undefined,
  auth: ConvexAuthState,
): T | null | undefined =>
  result === null && auth.isLoading ? undefined : result
