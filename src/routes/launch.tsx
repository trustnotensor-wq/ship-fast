import { createFileRoute, Outlet } from '@tanstack/react-router'

/**
 * Layout route for /launch — required so that child routes
 * (launch.index, launch.$token) have a parent LaunchRoute in the
 * generated route tree. Without this file, the route tree references
 * an undefined LaunchRoute variable and crashes at runtime.
 */
export const Route = createFileRoute('/launch')({
  component: () => <Outlet />,
})
