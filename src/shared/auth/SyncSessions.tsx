import { useEffect, useRef } from 'react'

import { getReferralAuthToken } from '@/features/referrals/lib/referral-client'
import { readAnonymousClientId } from '@/features/session/services/session-create-payload'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

// Renders nothing. When mounted and the user is authenticated, fires the claim
// API so this browser's pre-login guest sessions (same anonymous client id AND
// same server-derived IP) get linked to the signed-in userId. Strangers on a
// shared carrier IP are never claimed. Convex subscriptions then auto-refresh with the newly
// claimed sessions. Idempotent server-side, so repeated mounts are safe.
//
// Mounted inside ClerkConvexProvider so it runs app-wide whenever Clerk + Convex
// are active. Fires once per signed-in session (resets on sign-out).
export const SyncSessions = () => {
  const { isSignedIn, isLoaded } = useOptionalAuth()
  const firedRef = useRef(false)

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      if (!isSignedIn) firedRef.current = false
      return
    }
    if (firedRef.current) return
    firedRef.current = true

    void (async () => {
      try {
        const token = await getReferralAuthToken()
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        }
        if (token) headers.Authorization = `Bearer ${token}`
        let anonymousClientId: string | undefined
        try {
          anonymousClientId = readAnonymousClientId(window.localStorage)
        } catch {
          // Storage blocked (private mode): nothing to claim, still record signup.
        }
        await fetch('/api/claim-anon-sessions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ anonymousClientId }),
        })
      } catch (error) {
        // Best-effort: quota uses the IP+userId union directly, so a failed
        // claim never grants extra quota. /my-sites just shows fewer sessions.
        // Log the error so failures are visible in dev tools and LogRocket
        // instead of being silently swallowed.
        console.error(
          '[SyncSessions] Failed to claim anonymous sessions:',
          error,
        )
      }
    })()
  }, [isLoaded, isSignedIn])

  return null
}
