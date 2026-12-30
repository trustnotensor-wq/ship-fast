import { useEffect, useState } from 'react'

/**
 * Controller for the /launch internal plan page.
 *
 * Fetches the plan document from `/api/launch-plan?token=<token>` using
 * the token from the URL path (if provided). The API route verifies the
 * token server-side against LAUNCH_PLAN_TOKEN env var and returns a stealth
 * 404 for mismatches. No Clerk auth needed — the token IS the auth.
 *
 * On localhost the token may be omitted — the API allows tokenless access
 * for developer convenience (`http://localhost:3000/launch`).
 */

export type LaunchPlanState =
  | { status: 'loading' }
  | { status: 'denied' }
  | { status: 'error' }
  | { status: 'ready'; html: string }

const MAX_RETRIES = 3
const RETRY_DELAY_MS = 1000

export const useLaunchPlan = (token?: string): LaunchPlanState => {
  const [state, setState] = useState<LaunchPlanState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false

    const load = async (retriesLeft: number) => {
      try {
        const origin = window.location.origin
        const query = token ? `?token=${encodeURIComponent(token)}` : ''
        const response = await fetch(`${origin}/api/launch-plan${query}`)
        if (!response.ok) {
          if (!cancelled) setState({ status: 'denied' })
          return
        }
        const html = await response.text()
        if (!cancelled) setState({ status: 'ready', html })
      } catch {
        if (cancelled) return
        if (retriesLeft > 0) {
          setTimeout(() => void load(retriesLeft - 1), RETRY_DELAY_MS)
        } else {
          setState({ status: 'error' })
        }
      }
    }

    void load(MAX_RETRIES)
    return () => {
      cancelled = true
    }
  }, [token])

  return state
}
