import { useEffect, useState } from 'react'

import {
  getReferralAuthToken,
  isClerkSignedIn,
  waitForClerkReady,
} from '@/features/referrals/lib/referral-client'
import { createAnonymousClientId } from '@/features/session/services/session-create-payload'

type UseReferralCode = {
  code: string | null
  isLoading: boolean
}

const POLL_INTERVAL_MS = 3000
const MAX_POLL_MS = 30000
const ANON_CLIENT_ID_KEY = 'ship-fast-anon-client-id'

function readAnonymousClientId(): string {
  try {
    return window.localStorage.getItem(ANON_CLIENT_ID_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * Ensures every visitor has an anonymous client ID in localStorage, creating
 * one on first visit if needed. Without this, visitors who land directly on a
 * page (e.g. /pricing) without ever generating a site would never get a
 * referral code.
 */
function ensureAnonymousClientId(): string {
  try {
    return createAnonymousClientId(window.localStorage)
  } catch {
    return ''
  }
}

/**
 * Lightweight hook that fetches the current user's referral code.
 *
 * - **Signed out**: fetches an anonymous referral code from
 *   `/api/referrals/anonymous-code` (identified by the anonymous client ID in
 *   localStorage). The code is stored with a synthetic `anon:<clientId>`
 *   userId and migrated to the real account on sign-in.
 * - **Signed in**: fetches `/api/referrals/status?anonClientId=…` so the
 *   anonymous code (if any) is migrated to the real account, then returns the
 *   real code.
 *
 * Used by share surfaces (ShareBonusPanel) to append `?ref=CODE` to shared
 * links. Silently returns `null` on failure — callers fall back to a bare URL.
 *
 * Polls for Clerk sign-in state because the global Clerk SDK doesn't trigger
 * React re-renders when a user signs in through the modal.
 */
export function useReferralCode(): UseReferralCode {
  const [code, setCode] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined
    const startedAt = Date.now()
    let firstAttemptDone = false

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer)
        timer = undefined
      }
    }

    const fetchCode = async () => {
      if (cancelled) return

      if (!isClerkSignedIn()) {
        // Anonymous: ensure every visitor has an anon client ID (creating one
        // on first visit), then fetch a referral code so the share link
        // includes ?ref=CODE even before the user signs up.
        try {
          const anonClientId = ensureAnonymousClientId()
          if (anonClientId) {
            const response = await fetch('/api/referrals/anonymous-code', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ anonymousClientId: anonClientId }),
            })
            if (cancelled) return
            if (response.ok) {
              const data = (await response.json()) as { code?: string | null }
              if (!cancelled) setCode(data.code ?? null)
            }
          }
        } catch {
          // Network error — retry on next poll.
        } finally {
          if (!firstAttemptDone) {
            firstAttemptDone = true
            if (!cancelled) setIsLoading(false)
          }
        }
        if (Date.now() - startedAt > MAX_POLL_MS) {
          stopPolling()
        }
        return
      }

      try {
        await waitForClerkReady()
        const token = await getReferralAuthToken()
        if (!token || cancelled) {
          if (!firstAttemptDone) {
            firstAttemptDone = true
            if (!cancelled) setIsLoading(false)
          }
          return
        }

        // Pass anonClientId so the server migrates any anonymous code to the
        // real account before returning the status.
        const anonClientId = readAnonymousClientId()
        const statusUrl = anonClientId
          ? `/api/referrals/status?anonClientId=${encodeURIComponent(anonClientId)}`
          : '/api/referrals/status'

        const response = await fetch(statusUrl, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (cancelled) return

        if (!response.ok) {
          if (!firstAttemptDone) {
            firstAttemptDone = true
            if (!cancelled) setIsLoading(false)
          }
          // Persistent error (4xx/5xx) — stop polling, no point retrying.
          stopPolling()
          return
        }

        const data = (await response.json()) as { code?: string | null }
        if (cancelled) return

        setCode(data.code ?? null)
        firstAttemptDone = true
        setIsLoading(false)
        stopPolling()
      } catch {
        if (!firstAttemptDone) {
          firstAttemptDone = true
          if (!cancelled) setIsLoading(false)
        }
        // Network error — could be transient, let the poll retry.
      }
    }

    void fetchCode()
    timer = setInterval(() => void fetchCode(), POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [])

  return { code, isLoading }
}
