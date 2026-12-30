import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { PricingPage } from './pricing/-PricingPage'

export const Route = createFileRoute('/pricing')({
  head: () => marketingHead('/pricing', 'Pricing — Ship Fast'),
  component: PricingPage,
})
