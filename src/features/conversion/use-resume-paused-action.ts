import { useCallback, useEffect, useState } from 'react'

const RESUME_STORAGE_KEY = 'ship-fast:paused-action'

export type PausedAction = {
  type: 'generation' | 'refinement' | 'paid-intent'
  sessionId?: string
  prompt?: string
  paidIntent?: string
  timestamp: number
}

/**
 * Persist the user's paused action across the claim/checkout flow so it
 * can be resumed immediately after payment succeeds.
 *
 * The action is stored in localStorage so it survives redirects and
 * page reloads during the Razorpay checkout flow.
 */
export function useResumePausedAction() {
  const [pausedAction, setPausedAction] = useState<PausedAction | null>(null)

  useEffect(() => {
    try {
      const stored = localStorage.getItem(RESUME_STORAGE_KEY)
      if (stored !== null) {
        setPausedAction(JSON.parse(stored) as PausedAction)
      }
    } catch {
      // localStorage unavailable — skip silently
    }
  }, [])

  const pause = useCallback((action: PausedAction) => {
    setPausedAction(action)
    try {
      localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(action))
    } catch {
      // localStorage unavailable — skip silently
    }
  }, [])

  const resume = useCallback((): PausedAction | null => {
    const stored = pausedAction
    if (stored === null) return null
    try {
      localStorage.removeItem(RESUME_STORAGE_KEY)
    } catch {
      // localStorage unavailable
    }
    setPausedAction(null)
    return stored
  }, [pausedAction])

  const clear = useCallback(() => {
    setPausedAction(null)
    try {
      localStorage.removeItem(RESUME_STORAGE_KEY)
    } catch {
      // localStorage unavailable
    }
  }, [])

  return { pausedAction, pause, resume, clear }
}
