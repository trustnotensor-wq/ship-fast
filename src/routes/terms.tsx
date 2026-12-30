import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { TermsPage } from './terms/-TermsPage'

export const Route = createFileRoute('/terms')({
  head: () => marketingHead('/terms', 'Terms — Ship Fast'),
  component: TermsPage,
})
