import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { AboutPage } from './about/-AboutPage'
import '@/styles/pricing-card.css'
import '@/styles/pricing-page.css'

export const Route = createFileRoute('/about')({
  head: () => marketingHead('/about', 'About — Ship Fast'),
  component: AboutPage,
})
