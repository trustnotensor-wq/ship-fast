import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi, useRouterState } from '@tanstack/react-router'
import {
  Suspense,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

import { Dashboard } from '@/features/dashboard/components/Dashboard'
import type { DashboardServerData } from '@/features/dashboard/lib/dashboard-server-data'
import { waitForPageInBrowser } from '@/features/generation/lib/wait-for-session-page'
import type { SessionPageOutcome } from '@/features/generation/server/session-page-waiter'
import { DeterministicSessionPage } from '@/features/generation/components/DeterministicSessionPage'
import { GenerateLoader } from '@/features/generation/components/genui/GenerateLoader'
import { isDeterministicSessionId } from '@/shared/deterministic-fixture'
import {
  PreviewUrlBridgeContext,
  type PreviewUrlBridgeValue,
} from '@/lib/preview-url-bridge'

const generateRouteApi = getRouteApi('/generate/$sessionId/$')

/**
 * Extract the page slug from the URL path after the session base.
 * `/generate/<sessionId>` → null (home)
 * `/generate/<sessionId>/pricing` → 'pricing'
 * `/generate/<sessionId>/blog/post-1` → 'blog' (first segment only)
 */
export function extractSlugFromPath(
  pathname: string,
  sessionId: string,
): string | null {
  const prefix = `/generate/${sessionId}/`
  if (!pathname.startsWith(prefix)) return null
  const rest = pathname.slice(prefix.length)
  if (!rest) return null
  // Take the first segment only — the slug is a single path segment
  // matching the export builder's `/${slugifyRoute(label)}` convention.
  const firstSegment = rest.split('/')[0]
  return firstSegment || null
}

/** What the route's `ready` promise settles with (see the route loader). */
export type PageReady = {
  /** How the wait for the session's page ended. */
  page: SessionPageOutcome
  /** Server-rendered entry: the identity the server rendered with. */
  serverData: DashboardServerData | undefined
  /** Settled in the browser after a held document's stream ended. */
  continued?: boolean
}

type RenderContent = (settled: PageReady) => ReactNode

/**
 * Renders the dashboard once the route's `ready` promise settled — the
 * session's page exists (see the route loader) — so on a document request it
 * is server-rendered with that data and hydrated with it. Until then the
 * boundary shows the loader.
 *
 * A document's wait can reach its per-call limit while the page is still
 * being built (`page: 'building'`): the server must end the stream before
 * TanStack Start's 120 s lifetime, and the boundary's content arrives. That
 * content is the same loader, at rest (`ContinuedWait`), while the browser
 * calls again; the dashboard replaces it when the page exists.
 */
function PageReadyGate({
  ready,
  sessionId,
  children,
}: {
  ready: Promise<PageReady>
  sessionId: string
  children: RenderContent
}) {
  const settled = use(ready)
  const { page, serverData } = settled
  if (page !== 'building') return children(settled)
  return (
    <ContinuedWait sessionId={sessionId} serverData={serverData}>
      {children}
    </ContinuedWait>
  )
}

/**
 * The browser's continuation of a document whose server wait hit its limit.
 * Server and hydration render the loader at rest; after hydration the
 * browser waits on (`waitForPageInBrowser`, one held call at a time) in a
 * boundary whose fallback is that same loader.
 */
function ContinuedWait({
  sessionId,
  serverData,
  children,
}: {
  sessionId: string
  serverData: DashboardServerData | undefined
  children: RenderContent
}) {
  const queryClient = useQueryClient()
  const [settled, setSettled] = useState<Promise<PageReady> | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    setSettled(
      waitForPageInBrowser(queryClient, sessionId, controller.signal).then(
        (page) => ({ page, serverData, continued: true }),
      ),
    )
    return () => controller.abort()
  }, [queryClient, sessionId, serverData])
  const loader = <GenerateLoader sessionId={sessionId} resumed />
  if (settled === null) return loader
  return (
    <Suspense fallback={loader}>
      <PageReadyGate ready={settled} sessionId={sessionId}>
        {children}
      </PageReadyGate>
    </Suspense>
  )
}

export const GenerateRoute = () => {
  const { sessionId } = generateRouteApi.useParams()
  const { serverDocument, ready } = generateRouteApi.useLoaderData()
  // The first promise this mount saw for the session is the one the boundary
  // waits on. A loader re-run for the same session (an invalidation, a
  // preload) hands over a new, pending promise: switching to it would put the
  // loader back over a page that already exists.
  const [heldReady, setHeldReady] = useState({ sessionId, ready })
  if (heldReady.sessionId !== sessionId) setHeldReady({ sessionId, ready })
  const pageReady = heldReady.sessionId === sessionId ? heldReady.ready : ready
  // When this session's fallback loader was first painted, so the loader the
  // dashboard holds while its frame paints continues the same timeline (see
  // `holdsLoaderForFrame` in Dashboard).
  const [loaderShown, setLoaderShown] = useState<{
    sessionId: string
    mountedAt: number
  } | null>(null)
  const markLoaderShown = useCallback(
    (mountedAt: number) => setLoaderShown({ sessionId, mountedAt }),
    [sessionId],
  )
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  // Track the current page slug in local state. Initialized from the URL
  // on mount, updated on pushState (in-app navigation) and popstate
  // (browser back/forward). This avoids TanStack Router route transitions
  // for page changes — matching the Lakebed deployment's pushState pattern.
  const [pageFromUrl, setPageFromUrl] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? extractSlugFromPath(window.location.pathname, sessionId)
      : null,
  )

  // Sync state when the URL changes via browser back/forward.
  useEffect(() => {
    const onPopState = () => {
      setPageFromUrl(extractSlugFromPath(window.location.pathname, sessionId))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [sessionId])

  useEffect(() => {
    setPageFromUrl(extractSlugFromPath(pathname, sessionId))
  }, [pathname, sessionId])

  const navigateToPage = useCallback(
    (pageSlug: string | null) => {
      const baseUrl = `/generate/${sessionId}`
      const targetUrl = pageSlug ? `${baseUrl}/${pageSlug}` : baseUrl
      // replaceState does NOT fire popstate — TanStack Router won't intervene,
      // so this is instant with no route transition overhead. Using replaceState
      // (not pushState) avoids polluting the browser history stack: in-app page
      // switches within the dashboard should NOT create back-button entries, so
      // the browser back button / router.history.back() returns to wherever the
      // user came from (homepage, gallery, my-sites) instead of cycling through
      // intermediate in-app pages.
      window.history.replaceState(null, '', targetUrl)
      setPageFromUrl(pageSlug)
    },
    [sessionId],
  )

  const bridgeValue = useMemo<PreviewUrlBridgeValue>(
    () => ({
      navigateToPage,
      pageFromUrl,
    }),
    [navigateToPage, pageFromUrl],
  )

  // `det-` ids are synthetic deterministic sessions: nothing was persisted,
  // so the Convex-backed Dashboard can never resolve them. The fixture page
  // renders the same loader/flyout choreography with a fixed document.
  if (isDeterministicSessionId(sessionId)) {
    return <DeterministicSessionPage sessionId={sessionId} />
  }

  return (
    <PreviewUrlBridgeContext.Provider value={bridgeValue}>
      {pageReady === undefined ? (
        <Dashboard sessionId={sessionId} serverDocument={serverDocument} />
      ) : (
        <Suspense
          key={sessionId}
          fallback={
            <GenerateLoader sessionId={sessionId} onShown={markLoaderShown} />
          }
        >
          <PageReadyGate ready={pageReady} sessionId={sessionId}>
            {({ page, serverData, continued }) => (
              <Dashboard
                sessionId={sessionId}
                // A finished page's frame shows the server's document (read
                // on the server when the wait answered) on an in-app
                // navigation too, instead of building it in the browser.
                serverDocument={serverDocument || page === 'ready'}
                serverRendered={serverDocument && !continued}
                serverData={serverData}
                openedFromLoader
                loaderStartedAt={
                  loaderShown?.sessionId === sessionId
                    ? loaderShown.mountedAt
                    : undefined
                }
              />
            )}
          </PageReadyGate>
        </Suspense>
      )}
    </PreviewUrlBridgeContext.Provider>
  )
}
