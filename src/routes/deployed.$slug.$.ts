import { createFileRoute } from '@tanstack/react-router'

import { noindexMeta } from '@/features/deployments/server/app-robots-policy'

import { SubdomainPreviewRoute } from './-subdomain-preview-route'

export const Route = createFileRoute('/deployed/$slug/$')({
  // Subdomain rewrite target on the main origin (nested page). Duplicate of
  // the canonical customer subdomain — never indexed. The parent route's
  // loader seeds the server render for nested pages too.
  head: () => ({ meta: [noindexMeta()] }),
  component: SubdomainPreviewRoute,
})
