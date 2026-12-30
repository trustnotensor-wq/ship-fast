import { createFileRoute } from '@tanstack/react-router'

import { noindexMeta } from '@/features/deployments/server/app-robots-policy'
import { MySitesPage } from '@/features/gallery/components/MySitesPage'

export const Route = createFileRoute('/my-sites')({
  // Auth-gated: shows only the signed-in user's own sessions. Never indexed,
  // but still carries its own document title.
  head: () => ({
    meta: [{ title: 'Your Sites — Ship Fast' }, noindexMeta()],
  }),
  component: MySitesPage,
})
