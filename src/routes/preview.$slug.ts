import { createFileRoute } from '@tanstack/react-router'

import { noindexMeta } from '@/features/deployments/server/app-robots-policy'
import { prefetchSiteDocument } from '@/features/generation/server/prefetch-site-document'
import { extractPreviewPageSlugFromPath } from '@/lib/preview-page-navigation'
import { isDeterministicSessionId } from '@/shared/deterministic-fixture'

import { PreviewRoute } from './-session-preview-route'

export const Route = createFileRoute('/preview/$slug')({
  // Transient session preview on the main origin. The canonical customer site
  // lives on its own subdomain — this path is a duplicate-content source.
  head: () => ({ meta: [noindexMeta()] }),
  // Same fast path as the subdomain (`/deployed/$slug`): the page's document
  // URL derives from the URL alone, so the server render flushes the site's
  // frame at once (see `/api/site-doc`), and on the server the loader starts
  // that document's read with the page request. Never awaited.
  loader: ({ params, location }) => {
    if (typeof window !== 'undefined') return
    if (isDeterministicSessionId(params.slug)) return
    // On the main origin `/api/site-doc` serves the health-bridge build (it
    // is not a customer-site request), so the read is keyed the same way.
    prefetchSiteDocument(
      params.slug,
      extractPreviewPageSlugFromPath(location.pathname, params.slug),
      true,
    )
  },
  // Static import: automatic code splitting keeps the site viewer in its own
  // chunk, listed in the route manifest so SSR preloads it — no lazy
  // component suspending the first render behind a loader.
  component: PreviewRoute,
})
