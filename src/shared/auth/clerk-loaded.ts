/**
 * Minimal view of the clerk-js global. `loaded` flips true once clerk-js has
 * finished `Clerk.load()` — before that `user`/`session` are null even for a
 * signed-in visitor, so a null `session` only means "signed out" when loaded.
 */
type ClerkLoadState = {
  Clerk?: {
    loaded?: boolean
    session?: {
      getToken?: (options?: {
        template?: string
        skipCache?: boolean
      }) => Promise<string | null>
    } | null
  }
}

const CLERK_LOAD_POLL_MS = 50

export function isClerkLoaded(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window as Window & ClerkLoadState).Clerk?.loaded === true
  )
}

/** Resolves true once clerk-js has loaded, false after `timeoutMs`. */
export function waitForClerkLoaded(timeoutMs: number): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (isClerkLoaded()) return Promise.resolve(true)
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve) => {
    const poll = () => {
      if (isClerkLoaded()) {
        resolve(true)
        return
      }
      if (Date.now() >= deadline) {
        resolve(false)
        return
      }
      window.setTimeout(poll, CLERK_LOAD_POLL_MS)
    }
    poll()
  })
}

let ssrSignedIn = false

/** Recorded once in the browser from the hydrated SSR auth seed. */
export function setSsrSignedInHint(signedIn: boolean): void {
  ssrSignedIn = signedIn
}

/**
 * The server rendered this page for a signed-in user, so callers that need
 * a token before clerk-js has loaded should wait for it instead of treating
 * the visitor as anonymous.
 */
export function expectsClerkSession(): boolean {
  return ssrSignedIn
}

const CLERK_WAIT_FOR_TOKEN_MS = 15_000

/**
 * On a page the server rendered as signed in, wait (bounded) for clerk-js
 * before an API call reads the session, so the call is not sent anonymously
 * while clerk-js is still loading. Resolves immediately once clerk-js has
 * loaded or on pages without a server-verified session.
 */
export async function waitForClerkOnSignedInPage(): Promise<void> {
  if (isClerkLoaded() || !expectsClerkSession()) return
  await waitForClerkLoaded(CLERK_WAIT_FOR_TOKEN_MS)
}

const CLERK_WAIT_FOR_CONVEX_TOKEN_MS = 20_000

/**
 * Convex `setAuth` fetcher installed by `getRouter` on server-rendered
 * signed-in pages, before any query subscribes: waits for clerk-js, then
 * returns the session's Convex-template token (null when clerk-js finds no
 * session after all, or never loads within the bound — Convex then continues
 * anonymously). While it is pending, ConvexReactClient keeps the websocket
 * paused, so no query runs anonymously in the meantime.
 */
export async function fetchConvexTokenAfterClerkLoads({
  forceRefreshToken,
}: {
  forceRefreshToken: boolean
}): Promise<string | null> {
  if (typeof window === 'undefined') return null
  const loaded = await waitForClerkLoaded(CLERK_WAIT_FOR_CONVEX_TOKEN_MS)
  if (!loaded) return null
  const session = (window as Window & ClerkLoadState).Clerk?.session
  if (typeof session?.getToken !== 'function') return null
  try {
    return await session.getToken({
      template: 'convex',
      skipCache: forceRefreshToken,
    })
  } catch {
    return null
  }
}
