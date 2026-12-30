import { getRouteApi, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { SessionPreviewPage } from '@/features/dashboard/components/SessionPreviewPage'
import { handlePreviewPageMessage } from '@/lib/preview-page-navigation'
import {
  PreviewUrlBridgeContext,
  type PreviewUrlBridgeValue,
} from '@/lib/preview-url-bridge'

import { deployedPageFromPathname } from './-deployed-page'

const subdomainRouteApi = getRouteApi('/deployed/$slug')

export { extractSubdomainPageSlugFromPath } from '@/lib/preview-page-navigation'

export const SubdomainPreviewRoute = () => {
  const { slug } = subdomainRouteApi.useParams()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  // The router pathname is the same on the server and in the browser, so the
  // first page matches the server render (the browser URL drops the
  // internal `/deployed/<slug>` prefix but names the same page).
  const [initialPage] = useState(() => deployedPageFromPathname(pathname))
  const [pageFromUrl, setPageFromUrl] = useState<string | null>(initialPage)

  useEffect(() => {
    const onPopState = () => {
      setPageFromUrl(deployedPageFromPathname(window.location.pathname))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    // The router's internal pathname is `/deployed/<slug>/<rest>`; the browser
    // URL is `/<rest>`. Read the page slug from the browser URL so pushState
    // nav and back/forward stay on the clean subdomain path.
    setPageFromUrl(
      deployedPageFromPathname(
        typeof window !== 'undefined' ? window.location.pathname : pathname,
      ),
    )
  }, [pathname])

  const navigateToPage = useCallback((pageSlug: string | null) => {
    // Keep the browser URL on the subdomain root (`/`) or `/<pageSlug>` — never
    // leak the internal `/deployed/<slug>` prefix or a session id.
    const targetUrl = pageSlug ? `/${pageSlug}` : '/'
    window.history.replaceState(null, '', targetUrl)
    setPageFromUrl(pageSlug)
  }, [])

  // Listen for navigation messages from the generated HTML iframe. The
  // NAVIGATION_GUARD_SCRIPT intercepts all <a> clicks inside the iframe and
  // posts 'ship-fast-nav' with the href. The Dashboard has its own listener
  // that sets subpagePath; this mirrors that for the deployed subdomain so
  // nav links work identically — no preview/deploy divergence (PRODUCT-SPEC:
  // "Canonical artifact — no preview/export divergence").
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handler = (event: MessageEvent<unknown>) =>
      handlePreviewPageMessage(
        event,
        window.location.origin,
        pageFromUrl,
        navigateToPage,
      )
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [navigateToPage, pageFromUrl])

  const bridgeValue = useMemo<PreviewUrlBridgeValue>(
    () => ({
      navigateToPage,
      pageFromUrl,
    }),
    [navigateToPage, pageFromUrl],
  )

  // The page's frame is in the first HTML chunk: its document URL comes from
  // the slug and path alone (`/api/site-doc`), so nothing waits on Convex
  // before the site starts loading; the page hydrates and takes over live.
  return (
    <PreviewUrlBridgeContext.Provider value={bridgeValue}>
      <SessionPreviewPage
        key={`${slug}:${pageFromUrl ?? 'home'}`}
        sessionId={slug}
        serverDocument
      />
    </PreviewUrlBridgeContext.Provider>
  )
}
