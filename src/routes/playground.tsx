import { createFileRoute } from '@tanstack/react-router'

import { PlaygroundPage } from '@/features/playground/components/PlaygroundPage'
import { adminRouteGuard } from '@/shared/auth/admin-route-guard'

/**
 * Engine dev tool — admin-only on localhost and staging, blocked in
 * production.
 *
 * This is NOT a separate engine. The playground calls the same production
 * endpoint as the main app: createSessionFromHttp → startVpsGeneration →
 * runPlaygroundGeneration. Sessions created here are real Convex sessions
 * (private=true) and appear in /my-sites.
 *
 * Access is controlled by the centralized `adminRouteGuard` — see
 * `src/shared/auth/admin-route-guard.ts` for the full security model.
 */
export const Route = createFileRoute('/playground')({
  // Never server-render: the admin check needs Clerk, which only the
  // browser has. See admin-route-guard.ts.
  ssr: false,
  beforeLoad: adminRouteGuard,
  component: PlaygroundPage,
})
