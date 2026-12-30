import { MailPlusIcon, ShieldPlusIcon, UserMinusIcon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'

import type { AdminUser, RoleActionState } from '../hooks/useAdminRoles'

type AdminRolesCardProps = {
  admins: AdminUser[] | null
  loadError: string | null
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

function stateTone(state: RoleActionState): 'destructive' | 'default' {
  return state.status === 'error' ? 'destructive' : 'default'
}

/**
 * Who holds the admin role, and how to change it.
 *
 * The row for the signed-in admin has no Revoke button: the server refuses
 * self-revocation anyway, and offering a control that can only fail is worse
 * than not offering it. The last remaining admin is likewise protected
 * server-side, so a revoke here can still come back refused.
 */
export const AdminRolesCard = ({
  admins,
  loadError,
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
}: AdminRolesCardProps) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <ShieldPlusIcon className="size-4" />
        Administrators
      </CardTitle>
      <CardDescription>
        Admins bypass ownership checks across the product and can run every
        operation on this page. Grant the role deliberately.
      </CardDescription>
    </CardHeader>

    <CardContent className="space-y-6">
      {loadError !== null ? (
        <Alert variant="destructive">
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : admins === null ? (
        <div className="space-y-2">
          <Skeleton className="h-12 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
        </div>
      ) : (
        <ul className="divide-border divide-y">
          {admins.map((admin) => {
            const isSelf = admin.userId === currentUserId
            return (
              <li
                key={admin.userId}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {admin.email ?? admin.userId}
                    {isSelf && (
                      <Badge variant="secondary" className="ml-2">
                        You
                      </Badge>
                    )}
                  </p>
                  <p className="text-muted-foreground truncate font-mono text-xs">
                    {admin.userId}
                  </p>
                </div>
                {!isSelf && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onRevoke(admin.userId)}
                    disabled={revoking === admin.userId}
                  >
                    {revoking === admin.userId ? (
                      <Spinner />
                    ) : (
                      <UserMinusIcon className="size-4" />
                    )}
                    Revoke
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <Separator />

      <div className="space-y-2">
        <Label htmlFor="grant-target">Promote an existing account</Label>
        <div className="flex gap-2">
          <Input
            id="grant-target"
            value={grantTarget}
            placeholder="email or user_…"
            autoComplete="off"
            onChange={(event) => onGrantTargetChange(event.target.value)}
          />
          <Button
            onClick={onGrant}
            disabled={grantState.status === 'running' || !grantTarget.trim()}
          >
            {grantState.status === 'running' && <Spinner />}
            Grant
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          An email must match exactly one account and be verified on it.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="invite-email">Invite a new admin</Label>
        <div className="flex gap-2">
          <Input
            id="invite-email"
            type="email"
            value={inviteEmail}
            placeholder="person@example.com"
            autoComplete="off"
            onChange={(event) => onInviteEmailChange(event.target.value)}
          />
          <Button
            variant="secondary"
            onClick={onInvite}
            disabled={inviteState.status === 'running' || !inviteEmail.trim()}
          >
            {inviteState.status === 'running' ? (
              <Spinner />
            ) : (
              <MailPlusIcon className="size-4" />
            )}
            Invite
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          Sends a Clerk invitation. The role applies once it is accepted.
        </p>
      </div>

      {grantState.status !== 'idle' && grantState.message !== undefined && (
        <Alert variant={stateTone(grantState)}>
          <AlertDescription>{grantState.message}</AlertDescription>
        </Alert>
      )}
      {inviteState.status !== 'idle' && inviteState.message !== undefined && (
        <Alert variant={stateTone(inviteState)}>
          <AlertDescription>{inviteState.message}</AlertDescription>
        </Alert>
      )}
    </CardContent>
  </Card>
)
