import { createFileRoute } from '@tanstack/react-router'

import { EvalGalleryPage } from '@/features/dev-tools/components/EvalGalleryPage'
import { adminRouteGuard } from '@/shared/auth/admin-route-guard'

/**
 * Engine eval gallery — admin-only on localhost and staging, blocked in
 * production.
 *
 * Runs all 48 diverse prompts from random-prompts.ts through the production
 * generation runner and displays results side-by-side in scaled iframes.
 * Used to evaluate engine quality across categories before shipping to prod.
 *
 * Access is controlled by the centralized `adminRouteGuard` — see
 * `src/shared/auth/admin-route-guard.ts` for the full security model.
 */
export const Route = createFileRoute('/eval')({
  // Never server-render: the admin check needs Clerk, which only the
  // browser has. See admin-route-guard.ts.
  ssr: false,
  beforeLoad: adminRouteGuard,
  component: EvalGalleryPage,
})
