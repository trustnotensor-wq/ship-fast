import { EraserIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'

import type { MaintenanceRunState } from '../hooks/useAdminMaintenance'
import { MaintenanceRunAlert } from './MaintenanceRunAlert'

/**
 * Non-destructive operation: everything it clears is regenerated on demand, so
 * it runs on a single click with no confirmation step.
 */
export const PurgeCachesCard = ({
  state,
  isRunning,
  onRun,
}: {
  state: MaintenanceRunState
  isRunning: boolean
  onRun: () => void
}) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <EraserIcon className="size-4" />
        Purge caches
      </CardTitle>
      <CardDescription>
        Clears section content, translations, and gallery preview images along
        with their stored blobs. All of it is regenerated on demand, so this is
        safe to run at any time.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <Button onClick={onRun} disabled={isRunning}>
        {isRunning && <Spinner />}
        {isRunning ? 'Purging…' : 'Purge caches'}
      </Button>
      <MaintenanceRunAlert state={state} />
    </CardContent>
  </Card>
)
