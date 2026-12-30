import { useEffect, useRef } from 'react'

import { readAnonymousOwnerSecret } from '@/features/session/services/anonymous-owner-secret'

type GalleryThumbnailRegenerationArgs = {
  isPreviewReady: boolean
  revision: string | undefined
  sessionId: string | undefined
}

const regenerationDelayMs = 350

/**
 * Module-level in-flight guard, keyed by `${sessionId}:${revision}`.
 *
 * The per-instance `useRef` below only prevents a duplicate request from the
 * *same* component instance. If the component hosting this hook remounts
 * (e.g. a parent re-render loop, a hydration-mismatch recovery, or an error
 * boundary retry) while the previous POST/GET pair for the same revision is
 * still in flight, the ref resets and a fresh remount fires an overlapping
 * duplicate request. Each attempt re-triggers a real ~4-6s server-side
 * screenshot capture (Browserless), so overlapping duplicates contend for
 * the same capture resources and can turn one slow request into several
 * failing ones — the exact "requests looping and never loading" pattern.
 * This map dedupes concurrent in-flight attempts across remounts; it is
 * cleared as soon as the attempt settles, so a genuinely new revision or a
 * retried later attempt is never blocked.
 */
const inFlightThumbnailRequests = new Map<string, Promise<void>>()

/**
 * Schedule a task using requestIdleCallback when available, falling back to setTimeout.
 * This ensures non-critical work doesn't compete with main-thread rendering.
 */
const scheduleIdleTask = (
  callback: () => void,
  delayMs: number,
): (() => void) => {
  if (typeof requestIdleCallback !== 'undefined') {
    const idleId = requestIdleCallback(
      () => {
        const timeoutId = window.setTimeout(callback, delayMs)
        return () => window.clearTimeout(timeoutId)
      },
      { timeout: delayMs * 2 },
    )
    return () => cancelIdleCallback(idleId)
  }

  const timeoutId = window.setTimeout(callback, delayMs)
  return () => window.clearTimeout(timeoutId)
}

type ClerkWindow = {
  Clerk?: {
    session?: {
      getToken?: (options: { template: string }) => Promise<string | null>
    }
  }
}

const getDashboardBearerToken = async (): Promise<string | undefined> => {
  const clerk = (window as Window & ClerkWindow).Clerk
  const token = await clerk?.session
    ?.getToken?.({ template: 'convex' })
    .catch(() => null)
  return token ?? undefined
}

/**
 * Starts a best-effort thumbnail build after a durable preview revision is
 * available. Gallery image reads remain cache-only: the work belongs to the
 * save/generation path, not to a visitor opening a gallery card.
 *
 * The client-side `html-to-image` path was removed — it could not capture
 * sandboxed iframe content (no `allow-same-origin` → `contentDocument` is
 * null → blank thumbnails uploaded as "success"). All capture is now
 * server-side via Browserless (see
 * `html-ssr-capture.ts`)).
 *
 * The hook simply POSTs to the server, which:
 * 1. Fetches the session HTML source from Convex
 * 2. Prepares it server-side
 * 3. Screenshots via Browserless (warm Chrome pool)
 * 4. Stores the PNG in Convex storage
 */
export const useGalleryThumbnailRegeneration = ({
  isPreviewReady,
  revision,
  sessionId,
}: GalleryThumbnailRegenerationArgs) => {
  const requestedRevision = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!isPreviewReady || !revision || !sessionId) return
    if (requestedRevision.current === revision) return

    const abortController = new AbortController()
    const requestKey = `${sessionId}:${revision}`
    const unschedule = scheduleIdleTask(() => {
      requestedRevision.current = revision

      // A remount (hydration-mismatch recovery, parent re-render loop, error
      // boundary retry, etc.) resets `requestedRevision` above but not this
      // module-level map. If the same session+revision is still mid-flight
      // from an earlier mount, skip firing a second overlapping request.
      if (inFlightThumbnailRequests.has(requestKey)) return

      const attempt = (async () => {
        const [anonymousOwnerSecret, bearerToken] = await Promise.all([
          Promise.resolve(
            readAnonymousOwnerSecret(window.localStorage, sessionId),
          ),
          getDashboardBearerToken(),
        ])
        if (!anonymousOwnerSecret && !bearerToken) return

        await fetch(
          `/api/images/${encodeURIComponent(sessionId)}?v=${encodeURIComponent(revision)}`,
          {
            body: anonymousOwnerSecret
              ? JSON.stringify({ anonymousOwnerSecret })
              : undefined,
            headers: {
              ...(anonymousOwnerSecret
                ? { 'Content-Type': 'application/json' }
                : {}),
              ...(bearerToken
                ? { Authorization: `Bearer ${bearerToken}` }
                : {}),
            },
            method: 'POST',
            signal: abortController.signal,
          },
        )
        // The thumbnail now exists server-side (it's also what Slack
        // unfurls). Warm the browser cache on the same versioned URL the
        // homepage gallery requests, so returning to the homepage shows the
        // thumbnail immediately instead of waiting for the image to load.
        if (!abortController.signal.aborted) {
          await fetch(
            `/api/images/${encodeURIComponent(sessionId)}?v=${encodeURIComponent(revision)}`,
            {
              method: 'GET',
              // The versioned image is immutable per version; caching it here
              // is safe and makes the homepage render it instantly.
              cache: 'force-cache',
              signal: abortController.signal,
            },
          ).catch(() => {
            // Prefetch is derived cache work — a failure must never look like
            // a generation failure.
          })
        }
      })().catch(() => {
        // Thumbnail builds are derived cache work. A transient failure must
        // never make a completed website or saved edit look failed.
      })

      inFlightThumbnailRequests.set(requestKey, attempt)
      void attempt.finally(() => {
        if (inFlightThumbnailRequests.get(requestKey) === attempt) {
          inFlightThumbnailRequests.delete(requestKey)
        }
      })
    }, regenerationDelayMs)

    return () => {
      unschedule()
      abortController.abort()
    }
  }, [isPreviewReady, revision, sessionId])
}
