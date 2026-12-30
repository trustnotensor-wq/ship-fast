import { createFileRoute } from '@tanstack/react-router'

import { AdminMaintenanceError } from '@/features/admin/components/AdminMaintenanceError'
import { AdminMaintenancePage } from '@/features/admin/components/AdminMaintenancePage'

/**
 * Admin maintenance panel.
 *
 * No `beforeLoad` redirect guard on purpose. A client-side route guard reads
 * Clerk state in the browser and can be edited away, so treating one as the
 * security boundary for destructive operations would be a mistake. The real
 * gate is in Convex: every query and mutation behind this page checks the
 * signed Clerk identity for `system_role === 'admin'`, which the client cannot
 * forge. A non-admin who reaches this URL gets the application's 404 and can
 * read nothing and run nothing.
 */
export const Route = createFileRoute('/admin')({
  component: AdminMaintenancePage,
  // Keeps a panel-level failure inside the panel. Without this the nearest
  // boundary is AppErrorBoundary around the root Outlet, so one failing query
  // replaces the whole app with "Unexpected error". TanStack re-throws
  // notFound() past this boundary, so the 404 path is unaffected.
  errorComponent: AdminMaintenanceError,
})
