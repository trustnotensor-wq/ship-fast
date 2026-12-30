import { notFound } from '@tanstack/react-router'

import { useOptionalClerk } from '@/shared/auth/use-optional-auth'

import { useAdminMaintenance } from '../hooks/useAdminMaintenance'
import { useAdminRoles } from '../hooks/useAdminRoles'
import { AdminMaintenanceContent } from './AdminMaintenanceContent'
import { AdminMaintenanceSkeleton } from './AdminMaintenanceSkeleton'

/**
 * Admin maintenance panel — the in-app equivalent of the admin MCP server's
 * tools, for admins who would rather click than wire up an MCP client.
 *
 * This module only wires the controller hook to the view. Authorization is not
 * performed here: every query and mutation behind the panel is gated in Convex
 * against the caller's signed Clerk identity.
 *
 * A non-admin gets the router's not-found page rather than an "access denied"
 * message. Denial would confirm that `/admin` exists and that they simply lack
 * the role; a 404 is indistinguishable from the route not existing at all. The
 * throw is presentation only — it is Convex refusing every call behind this
 * page that actually protects the operations.
 *
 * Scope is the deployment this app instance is connected to. Cross-deployment
 * targeting is deliberately not exposed here — it stays with the MCP server,
 * where the shared server secret never reaches a browser.
 */
export const AdminMaintenancePage = () => {
  const {
    isLoading,
    isAdmin,
    overview,
    purgeState,
    wipeState,
    confirmation,
    setConfirmation,
    hardDelete,
    setHardDelete,
    wipeDialogOpen,
    setWipeDialogOpen,
    closeWipeDialog,
    isPurging,
    isWiping,
    canWipe,
    runPurgeCaches,
    runWipeGenerations,
  } = useAdminMaintenance()

  const {
    admins,
    loadError: rolesLoadError,
    grantTarget,
    setGrantTarget,
    inviteEmail,
    setInviteEmail,
    grantState,
    inviteState,
    revoking,
    grant,
    invite,
    revoke,
  } = useAdminRoles()

  const { user } = useOptionalClerk()

  // `overview === null` is the server declining to answer a non-admin. Only
  // decide once the query has resolved, so an admin never sees a flash of 404
  // while the identity check is still in flight.
  if (isLoading) {
    return (
      <main className="mx-auto w-full max-w-3xl px-6 py-12 lg:py-16">
        <AdminMaintenanceSkeleton />
      </main>
    )
  }

  if (!isAdmin || overview === null) {
    throw notFound()
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12 lg:py-16">
      <AdminMaintenanceContent
        overview={overview}
        purgeState={purgeState}
        wipeState={wipeState}
        confirmation={confirmation}
        onConfirmationChange={setConfirmation}
        hardDelete={hardDelete}
        onHardDeleteChange={setHardDelete}
        wipeDialogOpen={wipeDialogOpen}
        onWipeDialogOpenChange={setWipeDialogOpen}
        onCancelWipe={closeWipeDialog}
        isPurging={isPurging}
        isWiping={isWiping}
        canWipe={canWipe}
        onPurgeCaches={runPurgeCaches}
        onWipeGenerations={runWipeGenerations}
        admins={admins}
        rolesLoadError={rolesLoadError}
        grantTarget={grantTarget}
        onGrantTargetChange={setGrantTarget}
        inviteEmail={inviteEmail}
        onInviteEmailChange={setInviteEmail}
        grantState={grantState}
        inviteState={inviteState}
        revoking={revoking}
        currentUserId={user?.id}
        onGrant={grant}
        onInvite={invite}
        onRevoke={revoke}
      />
    </main>
  )
}
