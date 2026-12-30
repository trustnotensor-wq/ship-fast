import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { homeStructuredDataMeta } from '@/lib/structured-data'

export const Route = createFileRoute('/')({
  head: () => {
    const base = marketingHead(
      '/',
      'Ship Fast — build a real website from one prompt',
    )
    // JSON-LD (SoftwareApplication, WebSite, Organization, FAQPage) is only
    // emitted on the homepage — it describes the product as a whole, not each
    // marketing page.
    return {
      ...base,
      meta: [...base.meta, ...homeStructuredDataMeta()],
    }
  },
  component: lazyRouteComponent(
    () => import('@/features/home/components/HomePage'),
    'HomePage',
  ),
})
