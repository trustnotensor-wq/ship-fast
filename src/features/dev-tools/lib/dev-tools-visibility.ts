/**
 * Who may see the developer dock and its panels.
 *
 * The dock used to be gated per-component on `isLocalhost() && import.meta.env.DEV`,
 * which meant the admin tools were invisible everywhere except a local dev
 * server — including on staging, where the team actually runs the product.
 * Every component duplicated that check, so they drifted.
 *
 * This is the single gate, matching the model `adminRouteGuard` already
 * documents and enforces for /admin, /admin-flags, /playground and /eval:
 *
 *   - localhost  a local dev server, same as before
 *   - staging    signed-in admins (Clerk `system_role`)
 *   - production never. Internal tools do not run in production, even for an
 *     admin — see admin-route-guard.ts. `DevConsolePanel` is a live log
 *     console and `DevResetJourneyButton` mutates session state, so this is a
 *     deliberate boundary rather than an oversight.
 *
 * Fails closed: an unreadable or not-yet-loaded Clerk is treated as
 * "not an admin", matching `isCurrentUserAdmin`.
 */
import { isCurrentUserAdmin, useIsAdmin } from '@/shared/auth/use-optional-auth'

export function devToolsHostTier(): 'local' | 'staging' | 'production' {
  if (typeof window === 'undefined') return 'production'
  const host = window.location.hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return 'local'
  }
  if (host === 'staging.ship-fast.ai' || host === 'dev.ship-fast.ai') {
    return 'staging'
  }
  return 'production'
}

export function shouldShowDevTools(): boolean {
  const tier = devToolsHostTier()
  if (tier === 'production') return false
  if (tier === 'local') return true

  // staging: admin-only, via the same check `adminRouteGuard` uses for
  // /admin, /admin-flags, /playground and /eval. Fails closed when Clerk has
  // no user yet, matching that guard.
  return isCurrentUserAdmin()
}

/**
 * Reactive variant of {@link shouldShowDevTools}: re-renders when Clerk
 * finishes loading or the signed-in user changes, so an admin's controls
 * appear once their role is known and vanish on sign-out.
 */
export function useShouldShowDevTools(): boolean {
  const isAdmin = useIsAdmin()
  const tier = devToolsHostTier()
  if (tier === 'production') return false
  if (tier === 'local') return true
  return isAdmin
}
