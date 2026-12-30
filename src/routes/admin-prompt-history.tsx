import { createFileRoute } from '@tanstack/react-router'

import { PromptHistoryPage } from '@/features/admin/prompt-history/PromptHistoryPage'
import { adminRouteGuard } from '@/shared/auth/admin-route-guard'

/**
 * Side-by-side history of the generation prompts. Admin-only on localhost and
 * staging, blocked in production by `adminRouteGuard`; the data route enforces
 * the same rules server-side.
 */
export const Route = createFileRoute('/admin-prompt-history')({
  ssr: false,
  beforeLoad: adminRouteGuard,
  component: PromptHistoryPage,
})
