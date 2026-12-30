import { useCallback, useEffect, useRef, useState } from 'react'

import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

type DismissalState = {
  dismissed: boolean
  hydrated: boolean
  dismiss: () => Promise<void>
}

/**
 * Tracks whether a UI banner has been dismissed, persisted server-side so it
 * never reappears for the same user (authed by userId, anonymous by IP hash).
 *
 * On mount, hydrates from the server. `dismiss` fires a POST that persists the
 * dismissal. The local state flips immediately for instant UI feedback; the
 * server call is fire-and-forget with a ref guard to avoid duplicate calls.
 */
export const useBannerDismissal = (bannerKey: string): DismissalState => {
  const { getToken, isSignedIn } = useOptionalAuth()
  const [dismissed, setDismissed] = useState(false)
  const [hydrated, setHydrated] = useState(false)
  const dismissInFlightRef = useRef<Promise<void> | null>(null)
  const hydratedRef = useRef(false)

  // Hydrate dismissal status from server on mount.
  useEffect(() => {
    if (hydratedRef.current) return
    hydratedRef.current = true

    void (async () => {
      try {
        const headers: Record<string, string> = {}
        if (isSignedIn) {
          const token = await getToken({ template: 'convex' }).catch(() => null)
          if (token) headers.Authorization = `Bearer ${token}`
        }
        const resp = await fetch(
          `/api/banner-dismissal?bannerKey=${encodeURIComponent(bannerKey)}`,
          { headers },
        )
        if (!resp.ok) return
        const data: unknown = await resp.json()
        if (
          typeof data === 'object' &&
          data !== null &&
          (data as Record<string, unknown>).dismissed === true
        ) {
          setDismissed(true)
        }
      } catch {
        // Keep hydration retryable after network failures.
      } finally {
        setHydrated(true)
      }
    })()
  }, [bannerKey, getToken, isSignedIn])

  const dismiss = useCallback(async () => {
    // Optimistic local update for instant feedback.
    setDismissed(true)

    if (dismissInFlightRef.current) return dismissInFlightRef.current

    const request = (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        }
        if (isSignedIn) {
          const token = await getToken({ template: 'convex' }).catch(() => null)
          if (token) headers.Authorization = `Bearer ${token}`
        }
        await fetch('/api/banner-dismissal', {
          method: 'POST',
          headers,
          body: JSON.stringify({ bannerKey }),
        })
      } catch {
        // Local state already flipped; server will catch up on next hydrate.
      } finally {
        dismissInFlightRef.current = null
      }
    })()

    dismissInFlightRef.current = request
    return request
  }, [bannerKey, getToken, isSignedIn])

  return { dismissed, hydrated, dismiss }
}
