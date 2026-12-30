import { createFileRoute } from '@tanstack/react-router'

import { noindexMeta } from '@/features/deployments/server/app-robots-policy'
import { prefetchDashboardServerData } from '@/features/dashboard/lib/dashboard-server-data'
import { readServerAnonymousIdentity } from '@/features/dashboard/lib/dashboard-server-identity'
import { getServerConvexToken } from '@/shared/auth/server-convex-token'
import {
  waitForPageInBrowser,
  waitForSessionPage,
} from '@/features/generation/lib/wait-for-session-page'
import type { SessionPageOutcome } from '@/features/generation/server/session-page-waiter'
import { isDeterministicSessionId } from '@/shared/deterministic-fixture'

import { GenerateRoute, type PageReady } from './-generate-dashboard-route'

export const Route = createFileRoute('/generate/$sessionId/$')({
  preloadStaleTime: 30_000,
  // The generation dashboard renders paid and private sessions. It must never
  // be indexed, independently of the `robots.txt` disallow — that only asks a
  // well-behaved crawler not to fetch, and says nothing about a URL reached
  // from a share link or a referrer.
  head: () => ({ meta: [noindexMeta()] }),
  // One promise, one boundary: `ready` settles when the session's page exists
  // (`waitForSessionPage` — it simply does not resolve while the page is being
  // built). Until then the route renders its loader as the Suspense fallback;
  // then the dashboard and the site replace it. Same function and boundary
  // for a document request (the server holds the stream open and sends the
  // content in the same response) and an in-app navigation (the browser's
  // call stays open). Afterwards the live Convex queries carry every update.
  // A document whose wait reaches the per-call limit (`page: 'building'`)
  // ends its stream showing the same loader, and the browser waits on (see
  // `PageReadyGate`).
  loader: ({
    abortController,
    context,
    params,
  }): {
    serverDocument: boolean
    ready?: Promise<PageReady>
  } => {
    const { convexQueryClient, queryClient } = context
    if (!convexQueryClient || isDeterministicSessionId(params.sessionId)) {
      return { serverDocument: false }
    }
    const lookup = params.sessionId
    if (typeof window === 'undefined') {
      const page = waitForSessionPage({ data: lookup }).catch(
        (): SessionPageOutcome => 'deadline',
      )
      // The dashboard's chrome is read on the server too, so it is in the
      // streamed HTML (see `prefetchDashboardServerData`).
      const serverData = prefetchDashboardServerData(
        queryClient,
        convexQueryClient,
        lookup,
        {
          convexToken: getServerConvexToken(),
          identity: readServerAnonymousIdentity(),
          pageReady: page,
        },
      )
      return {
        serverDocument: true,
        ready: Promise.all([page, serverData]).then(([outcome, data]) => ({
          page: outcome,
          serverData: data,
        })),
      }
    }

    // In-app navigation: the browser's call stays open until the page exists
    // (calling again past each call's limit), then the dashboard renders from
    // the live generation view.
    return {
      serverDocument: false,
      ready: waitForPageInBrowser(
        queryClient,
        lookup,
        abortController.signal,
      ).then((outcome) => ({ page: outcome, serverData: undefined })),
    }
  },
  // Static import (not `lazyRouteComponent`): automatic code splitting still
  // gives the dashboard its own chunk, but that chunk is now in the route
  // manifest, so SSR emits `modulepreload` links for it instead of hiding
  // ~300 KB (brotli) of dashboard and preview code behind a second round trip.
  component: GenerateRoute,
})
