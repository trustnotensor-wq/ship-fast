import { convexQuery, type ConvexQueryClient } from '@convex-dev/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'

/** A Convex document id, as `/generate/<sessionId>` carries it. */
const CONVEX_ID = /^[a-z0-9]{31,32}$/

/**
 * Past this, the dashboard renders with whatever has arrived rather than
 * hold the response; anything late is read live in the browser.
 */
const SERVER_DATA_DEADLINE_MS = 2_500

/**
 * Starts, on the server, every Convex read a finished session's dashboard
 * renders its chrome from — the session itself (slim half of the generation
 * view), its published address, the side rail's access checks, the Ship
 * entitlement, the feature flags — all derived from the URL and run in
 * parallel. The query keys are exactly the ones the dashboard subscribes to
 * (see `useLiveQuery` / `useGenerationProgress`), so the dashboard renders
 * them into the server HTML, the results are streamed into the browser's
 * cache with it, and hydration resumes them as live subscriptions without a
 * second render.
 *
 * `convexToken`: the visitor's Convex token for this request (null when
 * signed out — resolved at once, no Clerk call). Every read runs with it, so
 * private sessions and the owner's rail checks render as the browser will
 * see them once signed in; the owner-only checks are read only for a
 * signed-in visitor (an anonymous answer would just be "not the owner").
 *
 * Anonymous owners are recognised by their session's owner secret, which
 * the browser mirrors into a path-scoped cookie (`owner-cookies.ts`): with
 * it, the owner-only checks are read with the same args the dashboard
 * subscribes with, and the secret is handed to the dashboard's first render
 * (`anonymousOwnerSecret`) so the hydration render asks the same question.
 *
 * Resolves once the page exists and every read settled (never rejects).
 */
export type DashboardServerData = {
  /** The session's owner secret from this request's cookie, if any. */
  anonymousOwnerSecret: string | undefined
  /** The anonymous client id from this request's cookie, if any. */
  anonymousClientId: string | undefined
}

export async function prefetchDashboardServerData(
  queryClient: QueryClient,
  convexQueryClient: ConvexQueryClient,
  lookup: string,
  server: {
    convexToken: Promise<string | null>
    identity: Promise<{
      ownerSecret: string | undefined
      anonymousClientId: string | undefined
    }>
    /** Settles when the session's page exists (`waitForSessionPage`). */
    pageReady: Promise<unknown>
  },
): Promise<DashboardServerData> {
  const [token, identity] = await Promise.all([
    server.convexToken.catch(() => null),
    server.identity.catch(() => ({
      ownerSecret: undefined,
      anonymousClientId: undefined,
    })),
  ])
  // Per-request router, so this identity is scoped to this document.
  if (token !== null) convexQueryClient.serverHttpClient?.setAuth(token)
  const { ownerSecret, anonymousClientId } = identity
  // The session itself is read once its page exists, so the dashboard renders
  // (and the browser hydrates) the session as it is when the page lands, not
  // as it was when the request arrived. Each query is streamed to the browser
  // once, so it must not be read before that.
  const sessionRead = server.pageReady.then(() =>
    queryClient.prefetchQuery(
      convexQuery(api.sessions.getGenerationProgress, { lookup }),
    ),
  )
  const reads: Array<Promise<void>> = [
    sessionRead,
    queryClient.prefetchQuery(
      convexQuery(api.featureFlags.getNewsletterDialogEnabled, {}),
    ),
  ]
  if (CONVEX_ID.test(lookup)) {
    const sessionId = lookup as Id<'sessions'>
    reads.push(
      queryClient.prefetchQuery(
        convexQuery(api.sessions.getDeploymentStatus, { sessionId }),
      ),
      queryClient.prefetchQuery(
        convexQuery(api.sessions.getCommerceConfig, { sessionId }),
      ),
      queryClient.prefetchQuery(
        convexQuery(api.sessions.getLakebedDeploymentEntitlementByLookup, {
          lookup: sessionId,
        }),
      ),
    )
    if (token !== null || ownerSecret !== undefined) {
      // Exactly the dashboard's owner-query args (`ownedSidePanelQueryArgs`).
      const ownedArgs =
        ownerSecret === undefined
          ? { sessionId }
          : { sessionId, anonymousOwnerSecret: ownerSecret }
      reads.push(
        queryClient.prefetchQuery(
          convexQuery(api.sessions.getEditingEntitlement, ownedArgs),
        ),
        queryClient.prefetchQuery(
          convexQuery(api.sessions.getSessionOwnership, ownedArgs),
        ),
        queryClient.prefetchQuery(
          convexQuery(api.sessions.checkTranslationEntitlementQuery, ownedArgs),
        ),
      )
    }
  }
  // The deadline covers the reads, not the wait for the page.
  await server.pageReady
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(reads),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SERVER_DATA_DEADLINE_MS)
    }),
  ]).finally(() => clearTimeout(timer))
  return { anonymousOwnerSecret: ownerSecret, anonymousClientId }
}
