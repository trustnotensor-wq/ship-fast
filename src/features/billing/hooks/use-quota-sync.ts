import { useEffect, useState } from 'react'
import { useQuery } from 'convex/react'

import { api } from '../../../../convex/_generated/api'
import {
  authUserStore$,
  resetQuotaStore,
  setQuotaLoading,
  syncQuotaFromLive,
} from '@/shared/auth/auth-user-store'
import { useSsrAuthSeed } from '@/shared/auth/ssr-auth'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

/**
 * The single hook that subscribes to the live Convex quota query and pushes
 * results into the centralized `authUserStore$` (the same store that holds
 * identity, isSignedIn, and hasPro).
 *
 * Auth state comes from `useOptionalAuth` — the server-verified seed until
 * clerk-js loads, then the live Clerk snapshot — the same `isSignedIn` every
 * other consumer renders from.
 *
 * Mount this ONCE near the app root (inside the Convex provider). Every
 * consumer then reads from `useAuthUserStore()` — no duplicate Convex
 * subscriptions, no duplicate IP-hash fetches.
 *
 * Behavior:
 *   - Authenticated: subscribes to `getQuotaStatusLive` (keyed by userId via
 *     the Clerk JWT). Pushes results into `authUserStore$`.
 *   - Anonymous: takes the server-computed IP hash from the SSR auth seed
 *     (or, when absent, fetches it once via `/api/quota-status`), then
 *     subscribes to `getQuotaStatusLiveAnon` (keyed
 *     by IP hash). Pushes results into `authUserStore$`.
 *   - On sign-out: resets the quota fields to loading, then the anonymous
 *     path takes over.
 *   - While loading: `quotaLoading` is true → `isQuotaExhausted` returns
 *     false → the UI does not block; the server is the authority.
 */
export function useQuotaSync(): void {
  const { isSignedIn } = useOptionalAuth()
  const seed = useSsrAuthSeed()

  // Server-computed IP hash — fetched once for every visitor. Anonymous
  // users need it to key their live quota query; signed-in free users need
  // it so `getQuotaStatusLive` can reflect the per-IP monthly cap (displayed
  // remaining = min(daily-left, monthly-ip-left)).
  // The document request already computed it — no extra round trip.
  const [clientIpHash, setClientIpHash] = useState<string | null>(
    seed.clientIpHash,
  )

  // Authenticated live quota (Convex auto-re-runs on sessions table change).
  // Subscribes immediately (daily-only) and re-subscribes with the IP hash
  // once it arrives so the per-IP monthly cap is reflected too.
  const authedQuota = useQuery(
    api.quotaStatus.getQuotaStatusLive,
    isSignedIn
      ? clientIpHash && clientIpHash !== ''
        ? { clientIpHash }
        : {}
      : 'skip',
  )

  // Anonymous live quota (Convex auto-re-runs on sessions/shareBonuses change).
  const anonQuota = useQuery(
    api.quotaStatus.getQuotaStatusLiveAnon,
    !isSignedIn && clientIpHash && clientIpHash !== ''
      ? { clientIpHash }
      : 'skip',
  )

  // Fetch the IP hash once. The hash is server-computed from request headers
  // and injected into the /api/quota-status response; it is a salted one-way
  // digest, so it is safe to hold client-side and pass to Convex queries.
  useEffect(() => {
    if (clientIpHash !== null) return

    let cancelled = false
    void (async () => {
      try {
        const resp = await fetch('/api/quota-status')
        if (!resp.ok) return
        const data = (await resp.json()) as unknown
        if (
          data !== null &&
          typeof data === 'object' &&
          'clientIpHash' in data &&
          typeof (data as Record<string, unknown>).clientIpHash === 'string'
        ) {
          if (!cancelled) {
            setClientIpHash((data as Record<string, string>).clientIpHash)
          }
        }
      } catch {
        // Fail silently — the store stays in loading state; the server
        // remains the authoritative gate.
      }
    })()

    return () => {
      cancelled = true
    }
  }, [clientIpHash])

  // Push authenticated live quota into the store.
  useEffect(() => {
    if (!isSignedIn) return
    if (authedQuota === undefined) {
      setQuotaLoading(true)
      return
    }
    if (authedQuota === null) return
    syncQuotaFromLive(authedQuota)
  }, [isSignedIn, authedQuota])

  // Push anonymous live quota into the store.
  useEffect(() => {
    if (isSignedIn) return
    if (anonQuota === undefined) {
      // Still loading (IP hash fetch or query in flight). Don't reset if
      // we already have a stale value — just mark as loading so the UI
      // doesn't block on a transient.
      if (clientIpHash === null) setQuotaLoading(true)
      return
    }
    if (anonQuota === null) return
    syncQuotaFromLive(anonQuota)
  }, [isSignedIn, anonQuota, clientIpHash])

  // On sign-out: reset the quota fields so stale authed quota doesn't leak
  // into the anonymous view. The anonymous query will populate it shortly.
  useEffect(() => {
    if (!isSignedIn) {
      // Only reset if the store still holds authed data (isAnonymous is
      // false). If it's already anonymous, the live query will update it
      // in place — no flash.
      if (!authUserStore$.quotaIsAnonymous.get()) {
        resetQuotaStore()
      }
    }
  }, [isSignedIn])
}
