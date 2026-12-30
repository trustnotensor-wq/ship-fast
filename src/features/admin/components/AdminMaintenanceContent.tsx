import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'

import type {
  MaintenanceOverview,
  MaintenanceRunState,
} from '../hooks/useAdminMaintenance'
import type { AdminUser, RoleActionState } from '../hooks/useAdminRoles'
import { AdminRolesCard } from './AdminRolesCard'
import { MaintenanceStats } from './MaintenanceStats'
import { PurgeCachesCard } from './PurgeCachesCard'
import { WipeGenerationsCard } from './WipeGenerationsCard'

export type AdminMaintenanceContentProps = {
  overview: MaintenanceOverview
  purgeState: MaintenanceRunState
  wipeState: MaintenanceRunState
  confirmation: string
  onConfirmationChange: (value: string) => void
  hardDelete: boolean
  onHardDeleteChange: (value: boolean) => void
  wipeDialogOpen: boolean
  onWipeDialogOpenChange: (open: boolean) => void
  onCancelWipe: () => void
  isPurging: boolean
  isWiping: boolean
  canWipe: boolean
  onPurgeCaches: () => void
  onWipeGenerations: () => void
  admins: AdminUser[] | null
  rolesLoadError: string | null
  grantTarget: string
  onGrantTargetChange: (value: string) => void
  inviteEmail: string
  onInviteEmailChange: (value: string) => void
  grantState: RoleActionState
  inviteState: RoleActionState
  revoking: string | null
  currentUserId: string | undefined
  onGrant: () => void
  onInvite: () => void
  onRevoke: (userId: string) => void
}

/**
 * The panel body for an authorized admin. Pure presentation over props — it
 * calls no hook and reaches for no client, so it renders identically in the app
 * and in isolation.
 */
export const AdminMaintenanceContent = ({
  overview,
  purgeState,
  wipeState,
  confirmation,
  onConfirmationChange,
  hardDelete,
  onHardDeleteChange,
  wipeDialogOpen,
  onWipeDialogOpenChange,
  onCancelWipe,
  isPurging,
  isWiping,
  canWipe,
  onPurgeCaches,
  onWipeGenerations,
  admins,
  rolesLoadError,
  grantTarget,
  onGrantTargetChange,
  inviteEmail,
  onInviteEmailChange,
  grantState,
  inviteState,
  revoking,
  currentUserId,
  onGrant,
  onInvite,
  onRevoke,
}: AdminMaintenanceContentProps) => (
  <div className="space-y-8">
    <header className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Maintenance</h1>
        <Badge variant="secondary">Admin only</Badge>
      </div>
      <p className="text-muted-foreground text-sm">
        Operations run against the deployment this app is connected to. Each run
        processes one bounded batch — repeat until nothing remains.
      </p>
    </header>

    <MaintenanceStats overview={overview} />

    <Separator />

    <div className="space-y-6">
      <AdminRolesCard
        admins={admins}
        loadError={rolesLoadError}
        grantTarget={grantTarget}
        onGrantTargetChange={onGrantTargetChange}
        inviteEmail={inviteEmail}
        onInviteEmailChange={onInviteEmailChange}
        grantState={grantState}
        inviteState={inviteState}
        revoking={revoking}
        currentUserId={currentUserId}
        onGrant={onGrant}
        onInvite={onInvite}
        onRevoke={onRevoke}
      />
      <PurgeCachesCard
        state={purgeState}
        isRunning={isPurging}
        onRun={onPurgeCaches}
      />
      <WipeGenerationsCard
        state={wipeState}
        hardDelete={hardDelete}
        onHardDeleteChange={onHardDeleteChange}
        confirmation={confirmation}
        onConfirmationChange={onConfirmationChange}
        dialogOpen={wipeDialogOpen}
        onDialogOpenChange={onWipeDialogOpenChange}
        onCancel={onCancelWipe}
        canWipe={canWipe}
        isRunning={isWiping}
        onRun={onWipeGenerations}
        activeSessions={overview.activeSessions}
      />
    </div>
  </div>
)
