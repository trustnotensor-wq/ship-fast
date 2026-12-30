import { useCanGoBack, useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'

import { missingProjectCopy } from '@/features/dashboard/lib/missing-project-copy'
import { startViewTransition } from '@/lib/view-transition'
import { isClerkClientEnabled } from '@/shared/auth/clerk-runtime'
import {
  requestClerkSignIn,
  useOptionalAuth,
} from '@/shared/auth/use-optional-auth'

/**
 * Copy and recovery actions for the "project unavailable" screen: sign in
 * (an owner whose private site needs their identity), retry (a transient
 * auth/connection failure), start a new website, or go back.
 */
export const useMissingProjectActions = () => {
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  const router = useRouter()
  const { isSignedIn } = useOptionalAuth()
  const copy = useMemo(
    () => missingProjectCopy({ isSignedIn, canSignIn: isClerkClientEnabled() }),
    [isSignedIn],
  )

  const goBack = useCallback(() => {
    startViewTransition(() => {
      if (canGoBack) {
        router.history.back()
        return
      }
      void navigate({ to: '/' })
    })
  }, [canGoBack, navigate, router])

  const startNew = useCallback(() => {
    startViewTransition(() => {
      void navigate({ to: '/' })
    })
  }, [navigate])

  const retry = useCallback(() => window.location.reload(), [])

  return {
    copy,
    goBack,
    retry,
    signIn: requestClerkSignIn,
    startNew,
  }
}
