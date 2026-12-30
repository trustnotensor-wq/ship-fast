import { ConvexQueryClient } from '@convex-dev/react-query'
import { isServer, QueryClient } from '@tanstack/react-query'
import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import { ConvexReactClient } from 'convex/react'

import { subdomainRewrite } from '@/features/deployments/server/subdomain-rewrite'
import { CSP_NONCE_HEADER } from '@/lib/csp-nonce'
import { fetchConvexTokenAfterClerkLoads } from '@/shared/auth/clerk-loaded'
import { SSR_SIGNED_IN_FLAG } from '@/shared/auth/ssr-auth'
import { routeTree } from './routeTree.gen'

const readSsrSignedInFlag = (): boolean =>
  Reflect.get(window, SSR_SIGNED_IN_FLAG) === 1

type StartEventStorage = {
  getStore: () => { h3Event: { req: { headers: Headers } } } | undefined
}

/**
 * Router context shared by every route. `convexQueryClient` is absent when the
 * build has no Convex URL (anonymous/static mode); routes that prefetch must
 * treat it as optional.
 */
export type RouterContext = {
  queryClient: QueryClient
  convexQueryClient: ConvexQueryClient | undefined
}

const getCspNonce = (): string | undefined => {
  if (typeof window !== 'undefined') return undefined
  const storage = (
    globalThis as unknown as Record<symbol, StartEventStorage | undefined>
  )[Symbol.for('tanstack-start:event-storage')]
  const nonce = storage?.getStore()?.h3Event.req.headers.get(CSP_NONCE_HEADER)
  return nonce ?? undefined
}

const getConfiguredConvexUrl = (): string | undefined => {
  const url = import.meta.env.VITE_CONVEX_URL
  return typeof url === 'string' && url.trim().length > 0 ? url : undefined
}

/**
 * Convex + TanStack Query wiring, per Convex's TanStack Start guide: one
 * ConvexReactClient per router (so per SSR request, and once in the browser),
 * bridged into a QueryClient. `setupRouterSsrQueryIntegration` dehydrates
 * whatever loaders put in the cache into the SSR HTML and hydrates it in the
 * browser, where `convexQuery` keys resume as live websocket subscriptions.
 */
const createQueryClients = (): RouterContext => {
  const convexUrl = getConfiguredConvexUrl()
  const convexQueryClient = convexUrl
    ? new ConvexQueryClient(
        new ConvexReactClient(convexUrl, {
          logger: false,
          unsavedChangesWarning: false,
        }),
        {
          // Server reads use Convex's plain query endpoint. The default
          // ("consistent") first asks Convex for a snapshot timestamp
          // (`/api/query_ts`) and only then reads at it (`/api/query_at_ts`):
          // a second SERIAL round trip — ~110 ms from the app host to
          // Convex — before the dashboard can render. The reads are already
          // made in parallel, so each costs one round trip instead; they are
          // no longer pinned to one snapshot, which cannot show: the browser
          // resumes every one as a live subscription right after hydration.
          dangerouslyUseInconsistentQueriesDuringSSR: true,
        },
      )
    : undefined

  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Never on the server: a failed render-time read would hold the page
        // ~1 s for a retry (up to the dashboard's 2.5 s deadline) — the
        // browser's live subscription fetches it again anyway.
        retry: isServer ? false : 1,
        refetchOnWindowFocus: false,
        staleTime: 5 * 60 * 1000,
        gcTime: 10 * 60 * 1000,
        ...(convexQueryClient
          ? {
              queryKeyHashFn: convexQueryClient.hashFn(),
              queryFn: convexQueryClient.queryFn(),
            }
          : {}),
      },
    },
  })
  convexQueryClient?.connect(queryClient)

  // Server-rendered signed-in document (flag from SsrSignedInFlagScript):
  // authenticate the websocket before anything subscribes. ConvexReactClient
  // pauses the socket until this first token fetch resolves, so no query ever
  // runs anonymously while clerk-js loads — the server/streamed values stay
  // until the authenticated live results arrive. ConvexProviderWithClerk
  // later installs its own fetcher (setAuth again); that hand-over keeps the
  // socket paused until the new token is in, without clearing auth.
  if (
    typeof window !== 'undefined' &&
    convexQueryClient !== undefined &&
    readSsrSignedInFlag()
  ) {
    convexQueryClient.convexClient.setAuth(fetchConvexTokenAfterClerkLoads)
  }

  return { queryClient, convexQueryClient }
}

export function getRouter() {
  const nonce = getCspNonce()
  const context = createQueryClients()
  const router = createTanStackRouter({
    routeTree,
    context,
    rewrite: subdomainRewrite,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    ssr: { nonce },
  })
  // Also mounts the QueryClientProvider around the whole app.
  setupRouterSsrQueryIntegration({ router, queryClient: context.queryClient })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}

declare module '@tanstack/react-start' {
  interface Register {
    ssr: true
    router: Awaited<ReturnType<typeof getRouter>>
  }
}
