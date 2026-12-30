import { AlertTriangleIcon, CheckCircle2Icon, InfoIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

import type { MaintenanceRunState } from '../hooks/useAdminMaintenance'

/**
 * Outcome of one maintenance run. Shared by both operation cards so success,
 * partial-batch, and failure always read the same way.
 */
export const MaintenanceRunAlert = ({
  state,
}: {
  state: MaintenanceRunState
}) => {
  if (state.status === 'idle' || state.status === 'running') return null

  if (state.status === 'error') {
    return (
      <Alert variant="destructive" className="mt-4">
        <AlertTriangleIcon />
        <AlertTitle>Operation failed</AlertTitle>
        <AlertDescription>{state.message}</AlertDescription>
      </Alert>
    )
  }

  const isPartial = state.tone === 'partial'

  return (
    <Alert className="mt-4">
      {isPartial ? <InfoIcon /> : <CheckCircle2Icon />}
      <AlertTitle>{state.message}</AlertTitle>
      {state.detail !== undefined && (
        <AlertDescription>{state.detail}</AlertDescription>
      )}
    </Alert>
  )
}
