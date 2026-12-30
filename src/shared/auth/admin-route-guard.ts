/**
 * Centralized admin route guard for TanStack Router `beforeLoad` hooks.
 *
 * Every admin-only route (/playground, /eval, /admin-flags) uses the same
 * guard logic. This module is the single source of truth — no route should
 * inline its own host-checking or admin-checking copy.
 *
 * Security model:
 * - Localhost: admin-only (must be signed in with admin role).
 *   Previously localhost was open to anyone — that meant any developer
 *   running the dev server could access internal tools without auth,
 *   and more importantly, a misconfigured proxy or tunnel exposing
 *   localhost to the network would leak them. Now localhost requires
 *   admin too.
 * - Staging: admin-only (must be signed in with admin role).
 * - Production: blocked entirely — redirect to home. Internal tools
 *   never run in production. Even an admin cannot access them.
 *
 * The admin check reads Clerk's `publicMetadata.system_role` (or
 * `systemRole`) from `window.Clerk` once clerk-js reports `loaded`. If Clerk
 * does not load within {@link CLERK_READY_TIMEOUT_MS}, the guard fails closed
 * (redirects to home) — an unresolved auth state is unauthenticated, not
 * "let it through until proven otherwise". `beforeLoad` resolves before the
 * route component mounts, so there is no flash of the tool before a redirect.
 *
 * Where the decision runs — and what is NOT covered:
 * - Every guarded route sets `ssr: false`, so `beforeLoad` runs in the
 *   browser only and no internal-tool markup is ever server-rendered.
 *   Previously the server half of this guard returned early on
 *   local/staging hosts (it cannot read Clerk), the server rendered the full
 *   tool, and hydration reused that match without re-running the client
 *   check — so an anonymous incognito visitor on staging got the playground
 *   (issue #311).
 * - If the guard ever runs on the server anyway (a route that forgot
 *   `ssr: false`), it fails closed for every tier: the admin role cannot be
 *   verified there, so the request is redirected home.
 * - In the browser the guard waits briefly for clerk-js to finish loading
 *   before reading the role, so an admin's direct load is not bounced just
 *   because Clerk was still booting. A Clerk that never loads is treated as
 *   "not an admin".
 * - A route guard is a NAVIGATION control, never an authorization boundary.
 *   It stops a page from rendering; it does not stop anyone from calling the
 *   data and actions behind it. Every server function, API route and Convex
 *   mutation these tools reach — notably the `/eval` generation runner, which
 *   drives the production generation pipeline — must carry its own
 *   server-side admin check. `/admin` already documents that it relies on the
 *   Convex gate rather than on this guard; that is the correct model.
 */
import { redirect } from '@tanstack/react-router'

import { isCurrentUserAdmin } from './use-optional-auth'

const PRODUCTION_HOST = 'ship-fast.ai'

type HostTier = 'local' | 'staging' | 'production' | 'unknown'

/** How long a direct load waits for clerk-js before failing closed. */
const CLERK_READY_TIMEOUT_MS = 8_000
const CLERK_READY_POLL_MS = 50

type ClerkLoadState = { Clerk?: { loaded?: boolean } }

/**
 * Resolves once `window.Clerk.loaded` is true, or after
 * {@link CLERK_READY_TIMEOUT_MS}. On a client-side navigation Clerk is
 * already loaded and this resolves immediately; on a direct load it covers
 * the window where clerk-js is still booting, so an admin is not bounced
 * home before their role is readable.
 */
function waitForClerkLoaded(): Promise<void> {
  const isLoaded = () =>
    (window as unknown as ClerkLoadState).Clerk?.loaded === true
  if (isLoaded()) return Promise.resolve()
  return new Promise((resolve) => {
    const deadline = Date.now() + CLERK_READY_TIMEOUT_MS
    const poll = () => {
      if (isLoaded() || Date.now() >= deadline) {
        resolve()
        return
      }
      window.setTimeout(poll, CLERK_READY_POLL_MS)
    }
    poll()
  })
}

function classifyHost(hostname: string): HostTier {
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  ) {
    return 'local'
  }
  if (hostname === 'staging.ship-fast.ai' || hostname === 'dev.ship-fast.ai') {
    return 'staging'
  }
  if (hostname === PRODUCTION_HOST) {
    return 'production'
  }
  // Preview deployments, unknown hosts — treat as production (blocked).
  return 'production'
}

/**
 * Route guard for admin-only internal tools. Throws a TanStack Router
 * redirect when access is denied. Returns void when access is allowed.
 *
 * Usage in a route definition:
 *
 *   export const Route = createFileRoute('/playground')({
 *     ssr: false,
 *     beforeLoad: adminRouteGuard,
 *     component: PlaygroundPage,
 *   })
 */
export async function adminRouteGuard(): Promise<void> {
  // Server: the admin role lives in Clerk, which the server cannot read here.
  // Guarded routes set `ssr: false` so this branch should never run; if it
  // does, fail closed for every tier rather than render an internal tool.
  if (typeof window === 'undefined') {
    throw redirect({ to: '/', replace: true })
  }

  const tier = classifyHost(window.location.hostname)

  // Production: blocked entirely, even for admins. Internal tools
  // never run in production.
  if (tier === 'production') {
    throw redirect({ to: '/', replace: true })
  }

  // Local + staging: require admin. Fail closed when Clerk never loads.
  await waitForClerkLoaded()
  if (!isCurrentUserAdmin()) {
    throw redirect({ to: '/', replace: true })
  }

  // Access granted.
}

/**
 * Route guard for admin-only internal tools that are also blocked on
 * localhost (e.g. tools that should only run on staging). Currently
 * unused but available for future tools that are staging-only.
 */
export async function stagingOnlyAdminGuard(): Promise<void> {
  if (typeof window === 'undefined') {
    throw redirect({ to: '/', replace: true })
  }

  if (classifyHost(window.location.hostname) !== 'staging') {
    throw redirect({ to: '/', replace: true })
  }

  await waitForClerkLoaded()
  if (!isCurrentUserAdmin()) {
    throw redirect({ to: '/', replace: true })
  }
}
