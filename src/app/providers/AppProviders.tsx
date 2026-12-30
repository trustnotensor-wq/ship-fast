import { useRouter, useRouterState } from '@tanstack/react-router'
import { Component, lazy, Suspense, useEffect, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

import { resolveProviderMode } from '@/app/providers/provider-config'
import { getClerkPublishableKey } from '@/shared/auth/clerk-runtime'
import { openSignInEventName } from '@/shared/auth/use-optional-auth'
import { MaintenanceWall } from '@/app/MaintenanceWall'
import { useQuotaSync } from '@/features/billing/hooks/use-quota-sync'

const importClerkConvexProvider = () =>
  import('@/app/providers/ClerkConvexProvider')
const importConvexAnonymousProvider = () =>
  import('@/app/providers/ConvexAnonymousProvider')

const LazyClerkConvexProvider = lazy(() =>
  importClerkConvexProvider().then((module) => ({
    default: module.ClerkConvexProvider,
  })),
)

const LazyConvexAnonymousProvider = lazy(() =>
  importConvexAnonymousProvider().then((module) => ({
    default: module.ConvexAnonymousProvider,
  })),
)

const LazySignInModalHost = lazy(() =>
  import('@/app/providers/SignInModalHost').then((module) => ({
    default: module.SignInModalHost,
  })),
)

type AppProvidersProps = {
  children: ReactNode
}

const PUBLIC_LAUNCH_BACKDROP_PATHS = new Set([
  '/',
  '/pricing',
  '/about',
  '/gallery',
  '/my-sites',
  '/privacy',
  '/terms',
  '/referrals',
])

// The QueryClient (and its QueryClientProvider) and the single
// ConvexReactClient live in the router context (`src/router.tsx`), so loaders
// can prefetch Convex queries for SSR and the hydrated app reuses the same
// cache and websocket.

const clerkPublishableKey = getClerkPublishableKey()
const convexUrl = import.meta.env.VITE_CONVEX_URL

// Start fetching whichever provider chunk this build will actually mount,
// immediately and in parallel with Clerk/Convex's own script loads. Otherwise
// the Suspense below blocks the entire app behind <ProviderFallback /> (a
// blank screen) for as long as the chunk takes to download on a hard reload.
if (typeof window !== 'undefined') {
  const configuredConvexUrl =
    typeof convexUrl === 'string' && convexUrl.trim().length > 0
      ? convexUrl
      : undefined
  const preloadMode = resolveProviderMode({
    clerkPublishableKey,
    convexUrl: configuredConvexUrl,
  })
  if (
    preloadMode === 'clerk_convex' &&
    configuredConvexUrl !== undefined &&
    typeof clerkPublishableKey === 'string'
  ) {
    void importClerkConvexProvider()
  } else if (preloadMode !== 'anonymous' && configuredConvexUrl !== undefined) {
    void importConvexAnonymousProvider()
  }
}

const ProviderFallback = () => (
  <div
    className="min-h-screen bg-[#06070d]"
    aria-label="Loading secure workspace"
  />
)

function shouldShowPublicLaunchBackdrop(pathname: string): boolean {
  return PUBLIC_LAUNCH_BACKDROP_PATHS.has(pathname)
}

function WithSignInHost({
  children,
  signInRequestId,
  clerkMounted,
}: AppProvidersProps & {
  showLaunchBackdrop: boolean
  signInRequestId: number
  clerkMounted: boolean
}) {
  return (
    <>
      <div className="contents" id="ship-fast-app-content">
        {children}
      </div>
      {signInRequestId > 0 ? (
        <Suspense fallback={null}>
          <LazySignInModalHost
            requestId={signInRequestId}
            clerkMounted={clerkMounted}
          />
        </Suspense>
      ) : null}
    </>
  )
}

/**
 * Local error boundary around the quota/pro-status Convex subscriptions.
 *
 * A Convex `useQuery` throws synchronously during render for as long as its
 * server query is in an error state (e.g. an expired JWT → UNAUTHENTICATED,
 * or a transient backend error). This boundary must own *only* that
 * subscription: it must not also own the rest of the app as its child. If it
 * did, catching the error and re-rendering its children would re-run the
 * still-throwing subscription, the throw would escape the boundary again,
 * and it would escalate to `AppErrorBoundary` — tearing down the whole app
 * (the "Unexpected error / Reload" screen). The boundary therefore renders
 * *nothing* for its child subtree when the subscription has errored; the app
 * renders as a sibling of the boundary (see `QuotaSyncMount`) and is never
 * affected. The quota store keeps its last known value and the server remains
 * the authoritative gate for generation limits, so the app works without the
 * live subscription.
 */
class QuotaSyncErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    // Log but don't crash — the quota sync is best-effort. The server remains
    // the authoritative gate for actual generation limits.
    console.warn(
      '[QuotaSyncErrorBoundary] Swallowed non-fatal quota/billing error:',
      error.message,
    )
  }

  render() {
    // When the subscription has errored, render nothing for the subscription
    // itself. The app is a sibling of this boundary, not its child, so it
    // keeps rendering. (Rendering `this.props.children` here is the original
    // bug: it re-runs the throwing subscription and escalates to
    // AppErrorBoundary.)
    return this.state.hasError ? null : this.props.children
  }
}

/**
 * Mounts the single live-quota Convex subscription that feeds the quota
 * store (`authUserStore$`). Lives inside the Convex provider so the
 * `useQuery` calls have a Convex client. Rendered once per app — every
 * consumer reads from `useAuthUserStore()` instead of opening its own
 * subscription. (Pro status is a TanStack `convexQuery` read where it is
 * rendered — `useProStatus` — seeded by the server for signed-in requests.)
 *
 * Wrapped in QuotaSyncErrorBoundary so a transient auth error (expired JWT)
 * doesn't crash the whole app.
 */
function QuotaSyncMount({ children }: { children: ReactNode }) {
  return (
    <>
      <QuotaSyncErrorBoundary>
        <QuotaSyncInner />
      </QuotaSyncErrorBoundary>
      {children}
    </>
  )
}

/**
 * The isolated quota/pro-status subscription. It is the boundary's *only*
 * child and renders none of the app, so a render-phase Convex error is
 * contained to this leaf instead of tearing down the app (the app is a
 * sibling of the boundary). When the subscription errors, the boundary drops
 * this leaf and the store keeps its last known value; the server remains the
 * authoritative generation gate, so the app is unaffected either way.
 */
function QuotaSyncInner() {
  useQuotaSync()
  return null
}

export function AppProviders({ children }: AppProvidersProps) {
  const [signInRequestId, setSignInRequestId] = useState(0)
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const mode = resolveProviderMode({ clerkPublishableKey, convexUrl })
  const configuredConvexUrl =
    typeof convexUrl === 'string' && convexUrl.trim().length > 0
      ? convexUrl
      : undefined
  const shouldLoadConvex =
    mode !== 'anonymous' && configuredConvexUrl !== undefined
  const shouldLoadClerk =
    mode === 'clerk_convex' &&
    shouldLoadConvex &&
    typeof clerkPublishableKey === 'string'
  const showLaunchBackdrop = shouldShowPublicLaunchBackdrop(pathname)
  const convexClient =
    useRouter().options.context.convexQueryClient?.convexClient

  useEffect(() => {
    if (typeof window === 'undefined') return

    const openSignIn = () => setSignInRequestId((current) => current + 1)
    window.addEventListener(openSignInEventName, openSignIn)
    return () => window.removeEventListener(openSignInEventName, openSignIn)
  }, [])

  if (shouldLoadClerk && convexClient) {
    return (
      <Suspense fallback={<ProviderFallback />}>
        <LazyClerkConvexProvider
          clerkPublishableKey={clerkPublishableKey}
          convexClient={convexClient}
        >
          <QuotaSyncMount>
            <WithSignInHost
              showLaunchBackdrop={showLaunchBackdrop}
              signInRequestId={signInRequestId}
              clerkMounted
            >
              {children}
            </WithSignInHost>
          </QuotaSyncMount>
          <MaintenanceWall />
        </LazyClerkConvexProvider>
      </Suspense>
    )
  }

  if (shouldLoadConvex && convexClient) {
    return (
      <Suspense fallback={<ProviderFallback />}>
        <LazyConvexAnonymousProvider convexClient={convexClient}>
          <QuotaSyncMount>
            <WithSignInHost
              showLaunchBackdrop={showLaunchBackdrop}
              signInRequestId={signInRequestId}
              clerkMounted={false}
            >
              {children}
            </WithSignInHost>
          </QuotaSyncMount>
          <MaintenanceWall />
        </LazyConvexAnonymousProvider>
      </Suspense>
    )
  }

  return (
    <WithSignInHost
      showLaunchBackdrop={showLaunchBackdrop}
      signInRequestId={signInRequestId}
      clerkMounted={false}
    >
      <ProviderFallback />
    </WithSignInHost>
  )
}
