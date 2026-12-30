import {
  HeadContent,
  Outlet,
  Link,
  Scripts,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { lazy, Suspense, type ReactNode, useState, useEffect } from 'react'
import { GitCompare, Shuffle, Wand2, ShieldCheck } from 'lucide-react'
import { Toaster } from 'sonner'

import { AppErrorBoundary } from '@/app/AppErrorBoundary'
import { SharedBrandLogo } from '@/features/brand/components/SharedBrandLogo'
import { TopActions } from '@/components/TopActions'
import { LaunchBackdrop } from '@/components/launch-backdrop'
import { AppProviders } from '@/app/providers/AppProviders'
import type { RouterContext } from '@/router'
import { MaintenanceBanner } from '@/features/admin/components/MaintenanceBanner'
import { shouldShowLaunchBackdrop } from '@/app/providers/provider-config'
import { useAcquisitionCapture } from '@/features/partners/hooks/useAcquisitionCapture'
import { installDynamicImportRecovery } from '@/lib/chunk-load-recovery'
import {
  initLogRocket,
  isLogRocketEnabled,
} from '@/features/logrocket/client/logrocket-init'
import { useLogRocketIdentify } from '@/features/logrocket/client/use-logrocket-identify'
import { useShouldShowDevTools } from '@/features/dev-tools/lib/dev-tools-visibility'
import {
  resolveRootSsrAuth,
  SsrAuthRoot,
  SsrSignedInFlagScript,
} from '@/shared/auth/ssr-auth-root'

import appCss from '../styles.css?url'

// Lazy load dev panels to prevent SSR hydration issues
const LazyDevDockCombined = lazy(() =>
  import('@/features/dev-tools/components/DevDockCombined').then((m) => ({
    default: m.DevDockCombined,
  })),
)
const LazyDevResetJourneyButton = lazy(() =>
  import('@/features/dev-tools/components/DevResetJourneyButton').then((m) => ({
    default: m.DevResetJourneyButton,
  })),
)

const DevRandomGenerationButton = () => {
  const [isLaunching, setIsLaunching] = useState(false)
  // Same gate as the rest of the dev dock: localhost, staging admins only,
  // never production. Was a bare hostname check, which showed the Playground
  // and Admin links to every staging visitor, signed in or not (#311).
  const visible = useShouldShowDevTools()

  useEffect(() => {
    const handleState = (event: Event) => {
      setIsLaunching((event as CustomEvent<'busy' | 'idle'>).detail === 'busy')
    }
    window.addEventListener('ship-fast:random-generation-state', handleState)
    return () =>
      window.removeEventListener(
        'ship-fast:random-generation-state',
        handleState,
      )
  }, [])

  // On the home page, pick up the ?random=1 flag after navigation
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('random') === '1') {
      // Clean the URL
      const url = new URL(window.location.href)
      url.searchParams.delete('random')
      window.history.replaceState({}, '', url.toString())
      // Wait for HomePage's listener to mount
      const timer = window.setTimeout(() => {
        window.dispatchEvent(new Event('ship-fast:random-generation'))
      }, 500)
      return () => window.clearTimeout(timer)
    }
  }, [])

  if (!visible) return null

  const handleRandomClick = () => {
    const pathname = window.location.pathname
    // The random generation listener lives in HomePage and Dashboard.
    // If we're not on one of those pages, navigate home first, then
    // dispatch the event after a short delay for the listener to mount.
    if (pathname !== '/' && pathname !== '/my-sites') {
      window.location.href = '/?random=1'
      return
    }
    window.dispatchEvent(new Event('ship-fast:random-generation'))
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={handleRandomClick}
        disabled={isLaunching}
        className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl hover:text-white disabled:cursor-wait disabled:opacity-70"
        aria-label="Generate with a random prompt"
        aria-busy={isLaunching}
      >
        {isLaunching ? (
          <span className="size-3 animate-spin rounded-full border-2 border-white/20 border-t-white" />
        ) : (
          <Shuffle className="size-3" aria-hidden="true" />
        )}
        Random
      </button>
      <Link
        to="/playground"
        preload="render"
        viewTransition
        className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl transition-colors hover:text-white"
        aria-label="Open playground"
      >
        <Wand2 className="size-3" aria-hidden="true" />
        Playground
      </Link>
      <Link
        to="/admin-flags"
        preload="render"
        viewTransition
        className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl transition-colors hover:text-white"
        aria-label="Open admin flags"
      >
        <ShieldCheck className="size-3" aria-hidden="true" />
        Admin
      </Link>
      <Link
        to="/admin-prompt-history"
        preload="render"
        viewTransition
        className="flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl transition-colors hover:text-white"
        aria-label="Open prompt history"
      >
        <GitCompare className="size-3" aria-hidden="true" />
        Prompts
      </Link>
    </div>
  )
}

/** Renders children only after hydration — prevents SSR crashes in dev-only
 *  components that call Convex/browser hooks unconditionally. */
function ClientOnly({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? <>{children}</> : null
}

const PLAUSIBLE_SCRIPT_SRC = 'https://plausible.ship-fast.ai/js/script.js'
const PRODUCTION_HOST = 'ship-fast.ai'
const STAGING_HOST = 'staging.ship-fast.ai'

/**
 * Plausible tracks both production (ship-fast.ai) and staging
 * (staging.ship-fast.ai), each as its own site so traffic stays separate
 * in the dashboard. LogRocket is also enabled on both — the App ID is
 * env-specific so staging sessions route to the staging LogRocket project.
 * Both check the hostname at runtime so localhost and preview deployments
 * never load tracking scripts.
 */
function plausibleTrackedDomain(): string | null {
  if (typeof window === 'undefined') return null
  const host = window.location.hostname
  if (host === PRODUCTION_HOST) return PRODUCTION_HOST
  if (host === STAGING_HOST) return STAGING_HOST
  return null
}

/**
 * LogRocket async script URL — served from our first-party proxy so ad
 * blockers never see a request to cdn.logrocket.com. This MUST be set
 * before the LogRocket npm module is imported (see logrocket-init.ts).
 */
const LOGROCKET_ASYNC_SCRIPT = '/api/logrocket/cdn/logger.min.js'

/**
 * Third-party browser extensions (MetaMask, ad blockers, …) inject
 * inpage.js into every page under a `chrome-extension://` (Firefox:
 * `moz-extension://`) origin. Exceptions thrown by that code surface on
 * our window as uncaught errors and unhandled rejections and would
 * otherwise be captured as LogRocket issue groups we cannot act on —
 * e.g. "Failed to connect to MetaMask" from MetaMask's inpage.js
 * (prod EXCEPTION group 65fa56e8, 2026-11-05/06). Treat an error as
 * extension noise when its filename or stack frames come from an
 * extension origin.
 */
const EXTENSION_ORIGIN_PATTERN = /(?:chrome|moz)-extension:\/\//
function isFromBrowserExtension(...sources: ReadonlyArray<unknown>): boolean {
  for (const source of sources) {
    const text =
      typeof source === 'string'
        ? source
        : source instanceof Error
          ? source.stack
          : undefined
    if (text !== undefined && EXTENSION_ORIGIN_PATTERN.test(text)) return true
  }
  return false
}

function RootDocument({ children }: { children: ReactNode }) {
  // The router context can be transiently null during dev/HMR remounts when
  // Vite re-optimizes deps or a duplicate @tanstack/react-router copy is
  // cached. Rendering `children` in that state would still mount the <Outlet />
  // — and Outlet's own useRouter() dereferences null. Render only the shell
  // until a router context is available.
  const router = useRouter({ warn: false })
  if (router === null) {
    return (
      <html lang="en" suppressHydrationWarning>
        <head>
          <HeadContent />
        </head>
        <body suppressHydrationWarning>{null}</body>
      </html>
    )
  }

  const nonce = router.options.ssr?.nonce
  return <RootDocumentShell nonce={nonce}>{children}</RootDocumentShell>
}

function RootDocumentShell({
  children,
  nonce,
}: {
  children: ReactNode
  nonce?: string
}) {
  useAcquisitionCapture()
  const ssrAuth = Route.useRouteContext({
    select: (context) => context.ssrAuth,
  })
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const showLaunchBackdrop = shouldShowLaunchBackdrop(pathname)

  useEffect(() => {
    try {
      const storedTheme =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('theme')
          : null
      const isDark =
        storedTheme === 'dark' ||
        (!storedTheme &&
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches)
      document.documentElement.classList.toggle('dark', isDark)
    } catch {
      // Theme detection is best-effort; ignore errors when storage/media
      // APIs are unavailable so the app shell stays mounted.
    }
  }, [])

  useEffect(() => installDynamicImportRecovery(window), [])

  useEffect(() => {
    // LogRocket pulls ~440KB (async loader + ui/vendor/framework chunks)
    // through the first-party proxy. Starting it during hydration put all of
    // that on the critical path, competing with the route chunks for a link
    // that measures 320KB/s — worth ~1s of first-contentful-paint. Session
    // replay is observability; the first paint must never wait on it. Start
    // it once the page has loaded AND the browser reports idle, so it costs
    // bandwidth only after the user can see and use the page. The cost is
    // that replay begins a beat late; that is the intended trade.
    let cancelled = false
    let idleId: number | undefined
    let timeoutId: number | undefined

    const start = () => {
      if (cancelled) return
      try {
        if (isLogRocketEnabled()) initLogRocket()
      } catch {
        // Session replay is observability, never a dependency. A throw here —
        // a blocked or 500ing proxy, a rejected app id — would otherwise escape
        // the effect and unmount the tree, taking generation, preview and export
        // down with it. Same contract as the theme effect above.
      }
    }

    const schedule = () => {
      if (cancelled) return
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(start, { timeout: 3000 })
        return
      }
      timeoutId = window.setTimeout(start, 1500)
    }

    if (document.readyState === 'complete') {
      schedule()
    } else {
      window.addEventListener('load', schedule, { once: true })
    }

    return () => {
      cancelled = true
      window.removeEventListener('load', schedule)
      if (
        idleId !== undefined &&
        typeof window.cancelIdleCallback === 'function'
      )
        window.cancelIdleCallback(idleId)
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [])

  useEffect(() => {
    const domain = plausibleTrackedDomain()
    if (domain === null) return
    const script = document.createElement('script')
    script.defer = true
    script.setAttribute('data-domain', domain)
    script.src = PLAUSIBLE_SCRIPT_SRC
    document.head.appendChild(script)
    return () => {
      script.remove()
    }
  }, [])

  useEffect(() => {
    // Global error handler for uncaught errors
    const handleError = (event: ErrorEvent) => {
      // Extension-injected inpage.js code is not ours; skip both the
      // console noise and the LogRocket capture for it.
      if (isFromBrowserExtension(event.filename, event.error)) return
      console.error('[Global error handler]', event.error)
      if (isLogRocketEnabled()) {
        try {
          const LogRocket = (window as any).LogRocket
          if (LogRocket) {
            LogRocket.captureException(event.error, {
              tags: {
                filename: event.filename,
                lineno: event.lineno,
                colno: event.colno,
              },
            })
          }
        } catch {
          // LogRocket error tracking is best-effort
        }
      }
    }

    // Global handler for unhandled promise rejections
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isFromBrowserExtension(event.reason)) return
      console.error('[Global unhandled rejection]', event.reason)
      if (isLogRocketEnabled()) {
        try {
          const LogRocket = (window as any).LogRocket
          if (LogRocket) {
            LogRocket.captureException(event.reason, {
              tags: {
                type: 'unhandledRejection',
                promise: event.promise,
              },
            })
          }
        } catch {
          // LogRocket error tracking is best-effort
        }
      }
    }

    window.addEventListener('error', handleError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      window.removeEventListener('error', handleError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  useLogRocketIdentify()

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* LogRocket: set async script URL before any JS imports so the
            SDK fetches from our first-party proxy, not cdn.logrocket.com. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `window._lrAsyncScript="${LOGROCKET_ASYNC_SCRIPT}"`,
          }}
        />
        {/* Signed-in documents only: lets getRouter hold the Convex
            websocket until the user's token is ready (no token inside). */}
        <SsrSignedInFlagScript ssrAuth={ssrAuth} />
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        <noscript>
          <div
            style={{
              padding: '16px',
              textAlign: 'center',
              fontFamily: 'system-ui, sans-serif',
            }}
          >
            Ship Fast needs JavaScript to generate and preview websites. Please
            enable JavaScript in your browser settings.
          </div>
        </noscript>
        {showLaunchBackdrop ? <LaunchBackdrop /> : null}
        <SsrAuthRoot ssrAuth={ssrAuth}>{children}</SsrAuthRoot>
        <Toaster richColors />
        <Scripts />
      </body>
    </html>
  )
}

// Full-screen surfaces must never have the marketing top nav overlaid on
// them: the dashboard/editing workspace (/generate/$sessionId/...) renders its
// own chrome, /preview/$slug and /deployed/$slug render generated customer
// sites, and /playground is a full-screen internal tool that
// never carried the nav before it moved to the root.
const NO_NAV_PATH_PREFIXES = [
  '/generate/',
  '/preview/',
  '/deployed/',
  '/playground',
  '/admin-prompt-history',
]

function RootNav() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  if (NO_NAV_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null
  }
  return <TopActions />
}

const PREVIEW_PATH_PREFIXES = ['/generate/', '/preview/', '/deployed/']

function RootDevTools() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const [isMarketingPage, setIsMarketingPage] = useState(false)

  // Marketing pages (pricing, about, partners, privacy, referrals, terms) are
  // wrapped in MarketingShell, which adds `sf-marketing-page` to the body.
  // The fixed dev-tools stack would overlap their content — on /pricing it
  // sat between FAQ questions — so it must not render there. Keyed on
  // pathname so the check re-runs after client-side navigation.
  useEffect(() => {
    setIsMarketingPage(
      typeof document !== 'undefined' &&
        document.body.classList.contains('sf-marketing-page'),
    )
  }, [pathname])

  if (
    isMarketingPage ||
    pathname.startsWith('/admin-prompt-history') ||
    PREVIEW_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return null
  }

  return (
    <ClientOnly>
      <Suspense fallback={null}>
        {/* Fixed bottom-left stack, restored from the pre-#245 markup
            (`fixed bottom-12 left-10 z-[900] flex flex-col items-start gap-2`).
            #245 moved it into normal flow below each page's own footer so it
            could never overlap the homepage gallery card — but that put the
            admin entry points below the fold, where nobody looked for them.
            Fixed again, with the admin gate in dev-tools-visibility deciding
            whether it renders at all: localhost always, staging admins only,
            never in production (admin-route-guard.ts blocks internal tools on
            production even for admins). */}
        <div className="fixed bottom-12 left-10 z-[900] flex flex-col items-start gap-2">
          <LazyDevDockCombined />
          <DevRandomGenerationButton />
          <LazyDevResetJourneyButton />
        </div>
      </Suspense>
    </ClientOnly>
  )
}

const RootComponent = () => (
  <RootDocument>
    <MaintenanceBanner />
    <AppErrorBoundary>
      <AppProviders>
        <SharedBrandLogo />
        {/* Server-rendered with the request's verified auth state (see
            src/start.ts), so the signed-in header is in the first HTML. */}
        <RootNav />
        <Outlet />
        <RootDevTools />
      </AppProviders>
    </AppErrorBoundary>
  </RootDocument>
)

// Rendered inside RootComponent's Outlet, which is already wrapped by
// RootDocument > AppProviders. Re-wrapping here would mount a second <html>,
// so this renders only the 404 content.
const NotFoundComponent = () => (
  <main className="grid min-h-screen w-screen place-items-center bg-background px-6 text-center text-foreground">
    <div className="max-w-md space-y-3">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        404
      </p>
      <h1 className="text-3xl font-bold">Page not found</h1>
      <p className="text-muted-foreground">
        The page you are looking for does not exist.
      </p>
      <Link
        to="/"
        className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
      >
        Go home
      </Link>
    </div>
  </main>
)

export const rootHead = () => ({
  meta: [
    {
      charSet: 'utf-8',
    },
    {
      name: 'viewport',
      content: 'width=device-width, initial-scale=1',
    },
    {
      title: 'Ship Fast',
    },
  ],
  links: [
    {
      rel: 'icon',
      type: 'image/x-icon',
      href: '/favicon.ico',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '16x16',
      href: '/favicon-16x16.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '32x32',
      href: '/favicon-32x32.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '48x48',
      href: '/favicon-48x48.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '64x64',
      href: '/favicon-64x64.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '128x128',
      href: '/favicon-128x128.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '180x180',
      href: '/favicon-180x180.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '192x192',
      href: '/favicon-192x192.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '256x256',
      href: '/favicon-256x256.png',
    },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '512x512',
      href: '/favicon-512x512.png',
    },
    {
      rel: 'apple-touch-icon',
      sizes: '180x180',
      href: '/favicon-180x180.png',
    },
    {
      rel: 'apple-touch-icon',
      sizes: '192x192',
      href: '/favicon-192x192.png',
    },
    {
      rel: 'apple-touch-icon',
      sizes: '256x256',
      href: '/favicon-256x256.png',
    },
    {
      rel: 'apple-touch-icon',
      sizes: '512x512',
      href: '/favicon-512x512.png',
    },
    {
      rel: 'preconnect',
      href: 'https://fonts.googleapis.com',
    },
    {
      rel: 'preconnect',
      href: 'https://fonts.gstatic.com',
      crossOrigin: 'anonymous' as const,
    },
    {
      rel: 'preload',
      as: 'style',
      href: 'https://fonts.googleapis.com/css2?family=Archivo+Black&family=JetBrains+Mono:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap',
    },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Archivo+Black&family=JetBrains+Mono:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap',
    },
    {
      rel: 'stylesheet',
      href: appCss,
    },
  ],
  scripts: [],
})

export const Route = createRootRouteWithContext<RouterContext>()({
  head: rootHead,
  // Synchronous: the seed is decided locally by the request middleware and
  // the per-user details are an unawaited promise streamed with the root
  // match — the document never waits on the network for auth.
  beforeLoad: () => ({ ssrAuth: resolveRootSsrAuth() }),
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
})
