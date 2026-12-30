import { useCallback, useEffect, useState } from 'react'

import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { readJsonOrThrow } from '@/lib/safe-fetch'

const ANON_CLIENT_ID_KEY = 'ship-fast-anon-client-id'

function readAnonymousClientId(): string {
  try {
    return window.localStorage.getItem(ANON_CLIENT_ID_KEY) ?? ''
  } catch {
    return ''
  }
}

export type OptionalReferralListItem = {
  status: 'pending' | 'qualified' | 'disqualified'
  email: string | null
  createdAt: number
  paidAt: number | null
}

export type OptionalReferralStatus = {
  code: string | null
  threshold: number
  discountPercent: number
  qualifiedCount: number
  pendingCount: number
  remaining: number
  unlocked: boolean
  unlockedAt: number | null
  discountApplied: boolean
  discountActive: boolean
  hasActiveSubscription: boolean
  referrals: OptionalReferralListItem[]
}

type UseOptionalReferralStatus = {
  status: OptionalReferralStatus | null
  isLoading: boolean
}

/**
 * Fetches referral status using `useOptionalAuth` instead of Clerk's `useAuth`.
 * Works on pages like /pricing where the auth state is optional (the page
 * renders for both signed-in and anonymous visitors).
 *
 * - **Signed out**: returns `null` status (anonymous users have no referrals).
 * - **Signed in**: fetches `/api/referrals/status` and returns the full state.
 */
export function useOptionalReferralStatus(): UseOptionalReferralStatus {
  const { getToken, isSignedIn } = useOptionalAuth()
  const [status, setStatus] = useState<OptionalReferralStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!isSignedIn) {
      setStatus(null)
      setIsLoading(false)
      return
    }
    try {
      const token = await getToken({ template: 'convex' })
      if (!token) {
        setStatus(null)
        setIsLoading(false)
        return
      }
      const anonClientId = readAnonymousClientId()
      const statusUrl = anonClientId
        ? `/api/referrals/status?anonClientId=${encodeURIComponent(anonClientId)}`
        : '/api/referrals/status'
      const response = await fetch(statusUrl, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await readJsonOrThrow<
        OptionalReferralStatus & {
          error?: string
        }
      >(response, 'Unable to load referrals.')
      if (!response.ok) {
        throw new Error(data?.error ?? 'Unable to load referrals.')
      }
      setStatus(data as OptionalReferralStatus)
    } catch {
      setStatus(null)
    } finally {
      setIsLoading(false)
    }
  }, [getToken, isSignedIn])

  useEffect(() => {
    void reload()
  }, [reload])

  return { status, isLoading }
}
