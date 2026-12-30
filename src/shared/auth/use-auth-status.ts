import { useIsAdmin, useOptionalAuth } from './use-optional-auth'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'

export function useAuthStatus() {
  const { getToken, isSignedIn } = useOptionalAuth()
  const isAdmin = useIsAdmin()
  const { hasPro } = useProStatus({ enabled: isSignedIn })
  return { getToken, isSignedIn, isAdmin, hasPro }
}
