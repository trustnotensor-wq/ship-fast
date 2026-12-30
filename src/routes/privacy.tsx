import { createFileRoute } from '@tanstack/react-router'

import { marketingHead } from '@/features/shared/marketing-head'
import { PrivacyPage } from './privacy/-PrivacyPage'

export const Route = createFileRoute('/privacy')({
  head: () => marketingHead('/privacy', 'Privacy policy — Ship Fast'),
  component: PrivacyPage,
})
