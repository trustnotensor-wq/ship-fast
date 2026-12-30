import { createFileRoute } from '@tanstack/react-router'

import { FeedbackPage } from '@/features/notifications/components/FeedbackPage'

export const Route = createFileRoute('/feedback')({
  component: FeedbackPage,
})
