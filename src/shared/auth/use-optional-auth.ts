import { useMemo, useSyncExternalStore } from 'react'

import { isClerkClientEnabled } from './clerk-runtime'
import { expectsClerkSession, waitForClerkLoaded } from './clerk-loaded'
import {
  useSsrAuthSeed,
  useStreamedSsrAuthDetails,
  type SsrAuthDetails,
  type SsrAuthSeed,
} from './ssr-auth'

/**
 * Build-time constant: whether Clerk is actually enabled for this bundle.
 * Delegates to `isClerkClientEnabled` so the whole app agrees on whether
 * Clerk is mounted.
 */
const isClerkConfigured = isClerkClientEnabled()

type ClerkTokenOptions = {
  template?: string
  [key: string]: unknown
}

type ClerkSession = {
  getToken?: (options?: ClerkTokenOptions) => Promise<string | null>
}

type ClerkPublicMetadata = {
  system_role?: string
  systemRole?: string
}

type ClerkUser = {
  id: string
  publicMetadata?: ClerkPublicMetadata
  imageUrl?: string | null
  firstName?: string | null
  lastName?: string | null
  username?: string | null
  primaryEmailAddress?: { emailAddress?: string | null } | null
}

type ClerkGlobal = {
  loaded?: boolean
  addListener?: (
    listener: (state: {
      session?: ClerkSession | null
      user?: ClerkUser | null
    }) => void,
  ) => void | (() => void)
  openSignIn?: () => unknown
  openSignUp?: () => unknown
  openUserProfile?: () => unknown
  session?: ClerkSession | null
  user?: ClerkUser | null
}

type ClerkWindow = Window & {
  Clerk?: ClerkGlobal
}

type OptionalAuth = {
  getToken: (options?: ClerkTokenOptions) => Promise<string | null>
  isSignedIn: boolean
  // Synchronous snapshot model has no async load phase: the auth state is always
  // resolved (absent Clerk global => anonymous). Kept for parity with consumers
  // (WaitlistGate/SignInGate) that branch on Clerk's `isLoaded`.
  isLoaded: boolean
}

type OptionalClerk = {
  openSignIn: () => void
  openUserProfile: () => void
  session: ClerkSession | null
  user: ClerkUser | null
}

const anonymousAuth: OptionalAuth = {
  getToken: async () => null,
  isSignedIn: false,
  isLoaded: true,
}
const anonymousClerk: OptionalClerk = {
  openSignIn: () => undefined,
  openUserProfile: () => undefined,
  session: null,
  user: null,
}

type ClerkSnapshot = {
  isLoaded: boolean
  isSignedIn: boolean
  session: ClerkSession | null
  user: ClerkUser | null
}

const unresolvedClerkSnapshot: ClerkSnapshot = {
  isLoaded: false,
  isSignedIn: false,
  session: null,
  user: null,
}

export const openSignInEventName = 'ship-fast:open-sign-in'

function getClerk(): ClerkGlobal | undefined {
  return typeof window === 'undefined'
    ? undefined
    : (window as ClerkWindow).Clerk
}

const readClerkSnapshot = (): ClerkSnapshot => {
  const clerk = getClerk()
  return {
    isLoaded: clerk?.loaded === true,
    isSignedIn: Boolean(clerk?.user || clerk?.session),
    session: clerk?.session ?? null,
    user: clerk?.user ?? null,
  }
}

function isMissingJwtTemplateError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /No JWT template exists with name/i.test(message)
}

const CLERK_TOKEN_WAIT_MS = 15_000

async function getOptionalToken(
  options?: ClerkTokenOptions,
): Promise<string | null> {
  // A server-rendered signed-in page can call this before clerk-js loads;
  // wait for it (bounded) instead of answering "anonymous".
  if (isClerkConfigured && expectsClerkSession()) {
    await waitForClerkLoaded(CLERK_TOKEN_WAIT_MS)
  }
  const session = getClerk()?.session
  if (typeof session?.getToken !== 'function') return null

  try {
    return await session.getToken(options)
  } catch (error) {
    if (!isMissingJwtTemplateError(error)) throw error
    return await session.getToken()
  }
}

export function requestClerkSignIn(): void {
  if (!isClerkConfigured || typeof window === 'undefined') return

  const clerk = getClerk()
  if (clerk?.user || clerk?.session) return

  // Open sign-up by default — the sign-up modal includes a "Sign in" link
  // at the bottom, so existing users can switch. Falls back to openSignIn
  // if openSignUp is unavailable (older Clerk versions).
  if (typeof clerk?.openSignUp === 'function') {
    void clerk.openSignUp()
    return
  }

  if (typeof clerk?.openSignIn === 'function') {
    void clerk.openSignIn()
    return
  }

  window.dispatchEvent(new CustomEvent(openSignInEventName))
}

function requestClerkUserProfile(): void {
  if (!isClerkConfigured) return

  const clerk = getClerk()
  if (typeof clerk?.openUserProfile === 'function') {
    void clerk.openUserProfile()
    return
  }

  if (clerk?.user || clerk?.session) return

  requestClerkSignIn()
}

// ── Live clerk-js snapshot (browser only, one watcher for the whole app) ────
//
// `liveSnapshot` stays null until clerk-js reports `loaded`; until then every
// hook renders the server-verified seed (`useSsrAuthSeed`). React reads the
// seed through `getServerSnapshot` during SSR AND during hydration, so the
// server HTML and the first browser render are identical, then switches to
// the live snapshot right after hydration.

let liveSnapshot: ClerkSnapshot | null = null
const snapshotListeners = new Set<() => void>()
let watchingClerk = false

const CLERK_WATCH_POLL_MS = 100
const CLERK_WATCH_MAX_ATTEMPTS = 300

function syncLiveSnapshot() {
  const clerk = getClerk()
  if (clerk?.loaded !== true) return
  const next = readClerkSnapshot()
  if (
    liveSnapshot !== null &&
    liveSnapshot.isSignedIn === next.isSignedIn &&
    liveSnapshot.session === next.session &&
    liveSnapshot.user === next.user
  ) {
    return
  }
  liveSnapshot = next
  for (const listener of snapshotListeners) listener()
}

function watchClerk() {
  if (watchingClerk || !isClerkConfigured || typeof window === 'undefined') {
    return
  }
  watchingClerk = true

  // `window.Clerk` appears when the clerk-js script has executed and only
  // turns `loaded` after `Clerk.load()` resolves. Subscribe its listener as
  // soon as the global exists (it emits every later auth transition, e.g.
  // sign-out without a reload), and keep polling until `loaded` so the first
  // live snapshot is taken from a loaded client — a not-yet-loaded clerk-js
  // reports user=null even for a signed-in visitor.
  let subscribed = false
  const poll = (attempt: number) => {
    const clerk = getClerk()
    if (clerk && !subscribed && typeof clerk.addListener === 'function') {
      subscribed = true
      clerk.addListener(syncLiveSnapshot)
    }
    syncLiveSnapshot()
    if (liveSnapshot !== null && subscribed) return
    if (attempt < CLERK_WATCH_MAX_ATTEMPTS) {
      window.setTimeout(() => poll(attempt + 1), CLERK_WATCH_POLL_MS)
    }
  }
  poll(0)
  window.addEventListener('focus', syncLiveSnapshot)
  window.addEventListener(openSignInEventName, syncLiveSnapshot)
}

function subscribeClerkSnapshot(listener: () => void) {
  watchClerk()
  snapshotListeners.add(listener)
  return () => {
    snapshotListeners.delete(listener)
  }
}

function snapshotFromSeed(
  seed: SsrAuthSeed,
  details: SsrAuthDetails | null,
): ClerkSnapshot {
  if (seed.status !== 'signed-in') return unresolvedClerkSnapshot
  // The profile arrives with the streamed details (after hydration in this
  // non-suspending view); the admin role is in the verified session token.
  const profile = details?.profile ?? null
  const systemRole = seed.systemRole ?? profile?.systemRole ?? null
  return {
    // `isLoaded` keeps meaning "clerk-js is ready": consumers that call into
    // window.Clerk gate on it. The seed only decides what is RENDERED.
    isLoaded: false,
    isSignedIn: true,
    session: null,
    user: {
      id: seed.userId,
      imageUrl: profile?.imageUrl ?? null,
      firstName: profile?.firstName ?? null,
      lastName: profile?.lastName ?? null,
      username: profile?.username ?? null,
      primaryEmailAddress:
        profile?.email == null ? null : { emailAddress: profile.email },
      publicMetadata: systemRole === null ? {} : { system_role: systemRole },
    },
  }
}

/**
 * The auth snapshot every hook renders from: the live clerk-js snapshot once
 * clerk-js has loaded, else the server-verified seed (plus the streamed
 * profile once it has arrived). During SSR and hydration React uses the
 * server snapshots — seed only — so both renders are identical.
 */
export const useClerkReady = (): ClerkSnapshot => {
  const seed = useSsrAuthSeed()
  const details = useStreamedSsrAuthDetails()
  const seedSnapshot = useMemo(
    () => snapshotFromSeed(seed, details),
    [seed, details],
  )
  const live = useSyncExternalStore(
    subscribeClerkSnapshot,
    () => liveSnapshot,
    () => null,
  )
  return live ?? seedSnapshot
}

const useClerkSnapshot = useClerkReady

/** Anonymous routes must not import Clerk React hooks until sign-in is explicit. */
export function useOptionalAuth(): OptionalAuth {
  const snapshot = useClerkSnapshot()

  return useMemo(
    () =>
      isClerkConfigured
        ? {
            getToken: getOptionalToken,
            isSignedIn: snapshot.isSignedIn,
            isLoaded: snapshot.isLoaded,
          }
        : anonymousAuth,
    [snapshot.isLoaded, snapshot.isSignedIn],
  )
}

export function useOptionalClerk(): OptionalClerk {
  const snapshot = useClerkSnapshot()

  return useMemo(
    () =>
      isClerkConfigured
        ? {
            openSignIn: requestClerkSignIn,
            openUserProfile: requestClerkUserProfile,
            session: snapshot.session,
            user: snapshot.user,
          }
        : anonymousClerk,
    [snapshot.session, snapshot.user],
  )
}

/**
 * Synchronous, non-hook variant of {@link useIsAdmin}. Reads the current
 * Clerk snapshot from `window.Clerk` and returns `true` when the signed-in
 * user has an admin role in their `publicMetadata` (checked as both
 * `system_role` and `systemRole`). Safe to call from `beforeLoad` route
 * guards, server-side renders, and any non-React code path.
 */
export function isCurrentUserAdmin(): boolean {
  const metadata = readClerkSnapshot().user?.publicMetadata
  if (metadata === undefined) return false
  return metadata.system_role === 'admin' || metadata.systemRole === 'admin'
}

/**
 * Returns `true` when the signed-in Clerk user has an admin role in their
 * `publicMetadata` (checked as both `system_role` and `systemRole`). Admins
 * bypass sign-in gates (e.g. SignInGate) so internal tools keep working
 * without the Clerk sign-in flow.
 */
export function useIsAdmin(): boolean {
  const snapshot = useClerkSnapshot()

  return useMemo(() => {
    const metadata = snapshot.user?.publicMetadata
    if (metadata === undefined) return false
    return metadata.system_role === 'admin' || metadata.systemRole === 'admin'
  }, [snapshot.user])
}
