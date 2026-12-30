import { createFileRoute } from '@tanstack/react-router'

import { noindexMeta } from '@/features/deployments/server/app-robots-policy'
import { prefetchSiteDocument } from '@/features/generation/server/prefetch-site-document'
import { isDeterministicSessionId } from '@/shared/deterministic-fixture'

import { deployedPageFromPathname } from './-deployed-page'
import { SubdomainPreviewRoute } from './-subdomain-preview-route'

export const Route = createFileRoute('/deployed/$slug')({
  // Subdomain rewrite target on the main origin. The canonical customer site
  // is served from its own subdomain; this path must not compete with it.
  head: () => ({ meta: [noindexMeta()] }),
  // The page's document URL derives from the URL alone, so the server render
  // flushes the site's frame at once (see `/api/site-doc`). On the server the
  // loader also starts that document's read, so it overlaps the page load
  // instead of starting when the browser reaches the frame. Never awaited.
  loader: ({ params, location }) => {
    if (typeof window !== 'undefined') return
    if (isDeterministicSessionId(params.slug)) return
    // Published sites never carry the dashboard's health bridge.
    prefetchSiteDocument(
      params.slug,
      deployedPageFromPathname(location.pathname),
      false,
    )
  },
  // Static import: automatic code splitting keeps the site viewer in its own
  // chunk, now listed in the route manifest so SSR preloads it.
  component: SubdomainPreviewRoute,
})
