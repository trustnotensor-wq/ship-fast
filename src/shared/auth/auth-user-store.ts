import { observable } from '@legendapp/state'
import { ObservablePersistLocalStorage } from '@legendapp/state/persist-plugins/local-storage'
import { configureSynced, syncObservable } from '@legendapp/state/sync'
import { useObservable } from '@legendapp/state/react'

// ── Quota store (Legend-State + sync plugin) ────────────────────────────────
// Module-level observable auto-persisted to localStorage via syncObservable +
// ObservablePersistLocalStorage, holding the live generation quota pushed by
// the single `useQuotaSync` subscription (remaining generations, share bonus,
// loading, optimistic count).
//
// Identity, Pro and admin state used to live here too, persisted to
// localStorage to paper over the client-only auth waterfall. They are now
// server-rendered from the verified Clerk session (src/start.ts →
// `useOptionalAuth` / `useProStatus`), so the first HTML is already right and
// nothing needs a cached guess. The quota stays client-side: anonymous quota
// is keyed by IP in Convex and is not read during SSR (no blocking network
// call for signed-out visitors), so consumers must read it after hydration.

const QUOTA_STORAGE_KEY = 'ship-fast:quota'
// The previous key also persisted identity (name, email, avatar). Drop it so
// that copy does not linger in localStorage now that nothing reads it.
const LEGACY_AUTH_USER_STORAGE_KEY = 'ship-fast:auth-user'

if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem(LEGACY_AUTH_USER_STORAGE_KEY)
  } catch {
    // Storage blocked (private mode): nothing persisted to clean up.
  }
}

export type QuotaPeriod = 'today' | 'this month'

type AuthUserState = {
  // ── Quota (live from Convex, persisted for no-flash reload) ──────────────
  /** Remaining generations in the current period */
  quotaRemaining: number
  /** Daily limit (2 for anon, 5 for authed free, 999 for paid/admin) */
  quotaDailyLimit: number
  /** True for anonymous users (IP-based quota), false for authenticated */
  quotaIsAnonymous: boolean
  /** Whether the share bonus has been claimed today (anon only) */
  quotaShareBonusClaimed: boolean
  /** 'today' or 'this month' (when monthly IP cap is the binding constraint) */
  quotaPeriod: QuotaPeriod
  /** True while the live query is loading (don't block UI — server is authority) */
  quotaLoading: boolean
  /**
   * Optimistic count for instant UI feedback between session-create and the
   * live query catching up. The live query resets this to the server count.
   */
  quotaOptimisticCount: number
}

const unresolvedState: AuthUserState = {
  quotaRemaining: 0,
  quotaDailyLimit: 0,
  quotaIsAnonymous: true,
  quotaShareBonusClaimed: false,
  quotaPeriod: 'today',
  quotaLoading: true,
  quotaOptimisticCount: 0,
}

// Initialize from the unresolved state. The sync plugin will hydrate from
// localStorage once the module loads on the client.
const initial_state = unresolvedState

export const authUserStore$ = observable<AuthUserState>(initial_state)

// Auto-persist to localStorage — same pattern as anbiti-apps/Store.ts.
const syncPlugin = configureSynced({
  persist: {
    plugin: ObservablePersistLocalStorage,
  },
})

syncObservable(
  authUserStore$,
  syncPlugin({ persist: { name: QUOTA_STORAGE_KEY } }),
)

// ── Quota mutators (called by useQuotaSync and session-create) ──────────────

/** Push a live Convex query result into the store. Called by useQuotaSync
 *  whenever the live query (authed or anon) returns a new value. */
export function syncQuotaFromLive(status: {
  remaining: number
  dailyLimit: number
  isAnonymous: boolean
  shareBonusClaimed: boolean
  period: QuotaPeriod
}): void {
  const serverCount = status.dailyLimit - status.remaining
  authUserStore$.assign({
    quotaRemaining: status.remaining,
    quotaDailyLimit: status.dailyLimit,
    quotaIsAnonymous: status.isAnonymous,
    quotaShareBonusClaimed: status.shareBonusClaimed,
    quotaPeriod: status.period,
    quotaLoading: false,
    // The live query is the authority — reset the optimistic count to the
    // server count (any pending increments have been reflected in the DB).
    quotaOptimisticCount: Math.max(0, serverCount),
  })
}

/** Mark the quota as loading (e.g. when switching from authed to anonymous
 *  after sign-out, before the new live query returns). */
export function setQuotaLoading(loading: boolean): void {
  authUserStore$.quotaLoading.set(loading)
}

/** Optimistic +1 for instant UI feedback between session-create and the live
 *  query catching up. The live query will reset this to the server count. */
export function incrementOptimisticQuota(): void {
  authUserStore$.quotaOptimisticCount.set((prev) => prev + 1)
}

/** Reset the quota fields to the initial state (e.g. on sign-out, before the
 *  anon query loads). */
export function resetQuotaStore(): void {
  authUserStore$.assign({
    quotaRemaining: 0,
    quotaDailyLimit: 0,
    quotaIsAnonymous: true,
    quotaShareBonusClaimed: false,
    quotaPeriod: 'today',
    quotaLoading: true,
    quotaOptimisticCount: 0,
  })
}

// ── Derived selectors ───────────────────────────────────────────────────────

/** The effective count shown to the user (optimistic if higher than server). */
export function getEffectiveQuotaCount(): number {
  const state = authUserStore$.get()
  const serverCount = state.quotaDailyLimit - state.quotaRemaining
  return Math.max(serverCount, state.quotaOptimisticCount)
}

/** True when the quota is exhausted (and not loading). */
export function isQuotaExhausted(): boolean {
  const state = authUserStore$.get()
  if (state.quotaLoading) return false
  if (state.quotaDailyLimit <= 0) return false
  const effectiveCount = Math.max(
    state.quotaDailyLimit - state.quotaRemaining,
    state.quotaOptimisticCount,
  )
  return effectiveCount >= state.quotaDailyLimit
}

// ── React binding ───────────────────────────────────────────────────────────

/** React hook that subscribes to the quota store and re-renders on change.
 *
 *  The store is hydrated from localStorage at module load in the browser but
 *  is empty on the server, so anything rendered from it must wait for
 *  hydration (see TopActions' quota counter) to avoid a mismatch. */
export function useAuthUserStore() {
  return useObservable(authUserStore$)
}
