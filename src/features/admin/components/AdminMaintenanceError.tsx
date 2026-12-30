import { isNotFound, type ErrorComponentProps } from '@tanstack/react-router'
import { AlertTriangleIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { adminErrorMessage } from '../hooks/useAdminMaintenance'

/**
 * Scoped failure state for the maintenance panel.
 *
 * Without a route-level error component, a failure in the panel's Convex
 * queries propagates to `AppErrorBoundary`, which wraps the root `<Outlet />`
 * and replaces the entire application shell with "Unexpected error". That is
 * what a stale Convex deployment looked like to an admin: the whole app
 * appeared broken, with nothing naming the page or the cause.
 *
 * The error is shown rather than swallowed into a 404, because a query that
 * fails is a different fact from a caller who is not allowed to see it, and
 * hiding the difference is what made the stale deployment hard to diagnose.
 *
 * A `notFound()` is re-thrown rather than rendered. Declaring `errorComponent`
 * on a route puts this boundary between the page and the router's not-found
 * boundary, and it otherwise swallows the 404 a non-admin is supposed to get,
 * rendering an error panel instead — verified in a browser, not assumed.
 *
 * The failing error is logged in full rather than rendered. A Convex route
 * error is a transport envelope (`[CONVEXQO(...)] [Request ID: ...] Server
 * Error`), and printing it handed the operator an internal function id instead
 * of a sentence. `adminErrorMessage` keeps the diagnosability this panel was
 * built for — the untouched error goes to the console, and a thrown
 * `ConvexError`'s own human `message` is still shown when there is one — while
 * rendering copy that was written to be read.
 */
export const AdminMaintenanceError = ({
  error,
  reset,
}: ErrorComponentProps) => {
  if (isNotFound(error)) throw error
  const message = adminErrorMessage(error, 'Could not read this deployment.')

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12 lg:py-16">
      <Alert variant="destructive">
        <AlertTriangleIcon />
        <AlertTitle>Maintenance panel unavailable</AlertTitle>
        <AlertDescription>
          <p>
            The panel could not read this deployment. If the Convex functions
            were deployed after this build, they may not be live on this
            deployment yet.
          </p>
          <p className="font-mono text-xs break-all">{message}</p>
        </AlertDescription>
      </Alert>
      <Button variant="outline" onClick={reset} className="mt-4">
        Try again
      </Button>
    </main>
  )
}
