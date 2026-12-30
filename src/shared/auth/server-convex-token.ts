import { createServerOnlyFn } from '@tanstack/react-start'

/**
 * Server-only (SSR route loaders): the signed-in user's Convex token for the
 * current document request, e.g. to `setAuth` a Convex HTTP client and read
 * the user's own data during SSR. Null for signed-out/unknown visitors or
 * when Clerk could not mint one (deadline ~1.2 s).
 *
 * Reuses the request middleware's mint — at most one Clerk API call per
 * request, shared with the streamed header details; no cross-request cache.
 * Awaiting it in a loader makes THAT route's SSR wait for the mint, so prefer
 * starting it without blocking the first chunk where possible.
 *
 * `createServerOnlyFn` throws when called in the browser: loaders also run
 * on client navigations, so guard the call (`typeof window === 'undefined'`
 * / `isServer`). The dynamic import keeps the Start request-context reader
 * out of the client bundle.
 */
export const getServerConvexToken = createServerOnlyFn(
  async (): Promise<string | null> => {
    const { readRequestConvexToken } =
      await import('./server/request-convex-token')
    return await readRequestConvexToken()
  },
)
