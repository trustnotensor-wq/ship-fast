import { createFileRoute, lazyRouteComponent } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'

export const Route = createFileRoute('/partners')({
  head: () => marketingHead('/partners', 'Partner programme — Ship Fast'),
  component: lazyRouteComponent(
    () => import('./partners/-PartnersPage'),
    'PartnersPage',
  ),
})
