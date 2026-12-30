import { useQuery } from 'convex/react'

import { api } from '../../../../convex/_generated/api'
import { useStreamedSsrAuthDetails } from '@/shared/auth/ssr-auth'
import { useIsAdmin, useOptionalAuth } from '@/shared/auth/use-optional-auth'

type UseProStatusOptions = {
  /**
   * Skip the query entirely. When `false`, the hook returns
   * `{ hasPro: false, isAdmin: false, isLoading: false }` without
   * subscribing to Convex.
   */
  enabled?: boolean
}

/**
 * Tracks the signed-in user's Pro subscription via a **live Convex query**
 * (`api.billing.getBillingOverview`) and admin status via the Clerk snapshot
 * (`useIsAdmin`). When the underlying Convex data changes — a subscription is
 * activated, a webhook processes a payment — the query re-runs automatically
 * and React re-renders. No polling, no refresh needed.
 *
 * Until the live result arrives, the value the server streamed for this
 * document (`useStreamedSsrAuthDetails`, applied right after hydration) is
 * used. The live result is always authenticated: on a server-rendered
 * signed-in page `getRouter` holds the Convex websocket until the user's
 * token is in, so no anonymous interim answer can overwrite the server's Pro
 * state while clerk-js loads.
 *
 * Non-suspending: during SSR and hydration nothing is known yet
 * (`isLoading` for signed-in users). Markup that must be right in the server
 * HTML reads the streamed details inside `SsrAuthDetailsBoundary` instead.
 *
 * Returns `false` for both `hasPro` and `isAdmin` when signed out or when
 * `enabled` is `false`.
 */
export function useProStatus({ enabled = true }: UseProStatusOptions = {}): {
  hasPro: boolean
  isAdmin: boolean
  isLoading: boolean
} {
  const { isSignedIn } = useOptionalAuth()
  const active = isSignedIn && enabled

  // Admin status comes from Clerk's publicMetadata, not Convex.
  const isAdmin = useIsAdmin()

  const live = useQuery(api.billing.getBillingOverview, active ? {} : 'skip')
  const streamedHasPro = useStreamedSsrAuthDetails()?.hasPro ?? null

  const liveHasPro =
    live !== undefined ? Boolean(live?.subscription?.active) : null
  const known = liveHasPro ?? streamedHasPro

  return {
    hasPro: active && known === true,
    isAdmin,
    isLoading: active && known === null,
  }
}
