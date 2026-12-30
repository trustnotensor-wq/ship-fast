import { getRouteApi, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { SessionPreviewPage } from '@/features/dashboard/components/SessionPreviewPage'
import {
  extractPreviewPageSlugFromPath,
  handlePreviewPageMessage,
} from '@/lib/preview-page-navigation'
import {
  PreviewUrlBridgeContext,
  type PreviewUrlBridgeValue,
} from '@/lib/preview-url-bridge'

const previewRouteApi = getRouteApi('/preview/$slug')

export { extractPreviewPageSlugFromPath } from '@/lib/preview-page-navigation'

export const PreviewRoute = () => {
  const { slug } = previewRouteApi.useParams()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  // The router pathname is the same on the server and in the browser, so the
  // first page (and its server-document frame) matches the server render.
  const [pageFromUrl, setPageFromUrl] = useState<string | null>(() =>
    extractPreviewPageSlugFromPath(pathname, slug),
  )

  useEffect(() => {
    const onPopState = () => {
      setPageFromUrl(
        extractPreviewPageSlugFromPath(window.location.pathname, slug),
      )
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [slug])

  useEffect(() => {
    setPageFromUrl(extractPreviewPageSlugFromPath(pathname, slug))
  }, [pathname, slug])

  const navigateToPage = useCallback(
    (pageSlug: string | null) => {
      const baseUrl = `/preview/${slug}`
      const targetUrl = pageSlug ? `${baseUrl}/${pageSlug}` : baseUrl
      window.history.replaceState(null, '', targetUrl)
      setPageFromUrl(pageSlug)
    },
    [slug],
  )

  // Listen for navigation messages from the generated HTML iframe — mirrors
  // the Dashboard's 'ship-fast-nav' listener so the /preview/$slug route
  // behaves identically (PRODUCT-SPEC: no preview/deploy divergence).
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
  }, [navigateToPage, pageFromUrl, slug])

  const bridgeValue = useMemo<PreviewUrlBridgeValue>(
    () => ({
      navigateToPage,
      pageFromUrl,
    }),
    [navigateToPage, pageFromUrl],
  )

  return (
    <PreviewUrlBridgeContext.Provider value={bridgeValue}>
      {/* The page's frame is in the first HTML chunk: its document URL comes
          from the slug and path alone (`/api/site-doc`), so nothing waits on
          Convex before the site starts loading — same as the subdomain. */}
      <SessionPreviewPage
        key={`${slug}:${pageFromUrl ?? 'home'}`}
        sessionId={slug}
        serverDocument
      />
    </PreviewUrlBridgeContext.Provider>
  )
}
