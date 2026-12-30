import { Trash2Icon, TriangleAlertIcon } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'

import {
  WIPE_CONFIRMATION,
  type MaintenanceRunState,
} from '../hooks/useAdminMaintenance'
import { MaintenanceRunAlert } from './MaintenanceRunAlert'

type WipeGenerationsCardProps = {
  state: MaintenanceRunState
  hardDelete: boolean
  onHardDeleteChange: (value: boolean) => void
  confirmation: string
  onConfirmationChange: (value: string) => void
  dialogOpen: boolean
  onDialogOpenChange: (open: boolean) => void
  onCancel: () => void
  canWipe: boolean
  isRunning: boolean
  onRun: () => void
  activeSessions: number
}

/**
 * Destructive operation. Two things stand between a click and data loss, and
 * only one of them is UI: the typed confirmation below is re-checked in Convex,
 * and the operation itself is refused outright for any caller who is not a
 * signed admin.
 */
export const WipeGenerationsCard = ({
  state,
  hardDelete,
  onHardDeleteChange,
  confirmation,
  onConfirmationChange,
  dialogOpen,
  onDialogOpenChange,
  onCancel,
  canWipe,
  isRunning,
  onRun,
  activeSessions,
}: WipeGenerationsCardProps) => (
  <Card className="border-destructive/30">
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <Trash2Icon className="text-destructive size-4" />
        Wipe generations
      </CardTitle>
      <CardDescription>
        Deletes generation sessions and their entire dependency graph — clone
        pages, exports, uploaded images, previews, edits, deployments, and
        stored files. Processes one bounded batch per run.
      </CardDescription>
    </CardHeader>

    <CardContent className="space-y-5">
      <div className="border-border flex items-start justify-between gap-6 rounded-lg border p-4">
        <div className="space-y-1">
          <Label htmlFor="hard-delete" className="text-sm font-medium">
            Hard delete session rows
          </Label>
          <p className="text-muted-foreground text-sm">
            Off, sessions are soft-deleted and keep quota-bypass protection. On,
            the rows are removed outright.
          </p>
        </div>
        <Switch
          id="hard-delete"
          checked={hardDelete}
          onCheckedChange={onHardDeleteChange}
        />
      </div>

      <Button
        variant="destructive"
        onClick={() => onDialogOpenChange(true)}
        disabled={isRunning}
      >
        {isRunning && <Spinner />}
        {isRunning ? 'Wiping…' : 'Wipe generations'}
      </Button>

      <MaintenanceRunAlert state={state} />
    </CardContent>

    <AlertDialog open={dialogOpen} onOpenChange={onDialogOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <TriangleAlertIcon className="text-destructive size-4" />
            This cannot be undone
          </AlertDialogTitle>
          <AlertDialogDescription>
            About to {hardDelete ? 'hard delete' : 'soft delete'} up to one
            batch of the {activeSessions.toLocaleString()} active sessions on
            this deployment, along with everything attached to them.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2">
          <Label htmlFor="wipe-confirmation">
            Type {WIPE_CONFIRMATION} to confirm
          </Label>
          <Input
            id="wipe-confirmation"
            value={confirmation}
            autoComplete="off"
            placeholder={WIPE_CONFIRMATION}
            onChange={(event) => onConfirmationChange(event.target.value)}
            className="font-mono"
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={!canWipe} onClick={onRun}>
            {isRunning && <Spinner />}
            Wipe generations
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Card>
)
