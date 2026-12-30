import { createFileRoute } from '@tanstack/react-router'

import { AdminFlagsPage } from '@/features/admin/components/AdminFlagsPage'
import { adminRouteGuard } from '@/shared/auth/admin-route-guard'

/**
 * Admin feature-flags panel — admin-only on localhost and staging, blocked
 * in production. Shows all feature flags across dev/staging/prod Convex
 * deployments side-by-side with big visual switches, text inputs, and
 * copy-to-environment actions.
 *
 * Like /playground and /eval, this calls Convex directly via
 * one Convex client per directly authenticated deployment. Production reads
 * and writes use `/api/admin/flags`, which verifies the staging Clerk admin
 * token before its server-side Convex calls.
 *
 * Access is controlled by the centralized `adminRouteGuard` — see
 * `src/shared/auth/admin-route-guard.ts` for the full security model.
 */
export const Route = createFileRoute('/admin-flags')({
  // Never server-render: the admin check needs Clerk, which only the
  // browser has. See admin-route-guard.ts.
  ssr: false,
  beforeLoad: adminRouteGuard,
  component: AdminFlagsPage,
})
