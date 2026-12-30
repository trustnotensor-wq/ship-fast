/**
 * Dwell-time + active-engagement telemetry beacon.
 *
 * Lightweight, anonymous, fire-and-forget. Tracks how long a visitor stays
 * on a generated site (dwell) and how much of that time they were actively
 * interacting (scrolling, moving mouse, touching). No PII, no cookies that
 * identify individuals. The signal feeds the auto-promote video flywheel:
 * sessions with high median dwell AND active engagement get "validated as
 * good" and become candidates for video generation + social posting.
 *
 * Dwell is the primary signal — it's consent (the visitor stayed). The
 * active-engagement ratio (activeEngagementMs / dwellMs) filters idle-tab
 * noise: a tab left open for 5 minutes with no interaction won't validate,
 * even though dwell is high. Unlike raw scroll depth, active engagement
 * can't be gamed by hitting the End key — you'd have to script realistic
 * human-like interaction over 30+ seconds, which costs the same as a real
 * visitor.
 *
 * Usage:
 *   import { initDwellBeacon } from '@/features/telemetry/client/dwell-beacon'
 *   initDwellBeacon(sessionId, { isOwner: false })
 */

type DwellBeaconOptions = {
  isOwner?: boolean
  // Minimum dwell to report (avoids noise from instant bounces)
  minDwellMs?: number
}

const DEFAULT_MIN_DWELL_MS = 2_000 // 2s — ignore sub-2s bounces
// If no interaction event fires within this window, consider the visitor
// idle until the next event. Prevents counting time as "active" when the
// user stepped away mid-session.
const IDLE_TIMEOUT_MS = 5_000 // 5s — after this with no events, not active

export function initDwellBeacon(
  sessionId: string,
  options: DwellBeaconOptions = {},
): () => void {
  const minDwellMs = options.minDwellMs ?? DEFAULT_MIN_DWELL_MS
  const startMs = Date.now()

  // Anonymous visitor hash — not PII. Just a random per-session identifier
  // stored in sessionStorage so repeat views from the same browser tab
  // don't double-count.
  const visitorHash = getOrCreateVisitorHash()

  // Track active engagement time. A visitor is "active" from an interaction
  // event until IDLE_TIMEOUT_MS passes with no further events. This captures
  // reading + scrolling + mouse movement without requiring continuous input.
  let activeEngagementMs = 0
  let lastActiveAt = 0
  let isActive = false

  const markActive = () => {
    const now = Date.now()
    if (isActive) {
      // Extend the active window — cap the increment to avoid counting
      // more than the idle timeout since the last event
      const elapsed = Math.min(now - lastActiveAt, IDLE_TIMEOUT_MS)
      activeEngagementMs += elapsed
    }
    // Start a new active window
    isActive = true
    lastActiveAt = now
  }

  const finalizeActiveTime = () => {
    if (isActive) {
      const now = Date.now()
      const elapsed = Math.min(now - lastActiveAt, IDLE_TIMEOUT_MS)
      activeEngagementMs += elapsed
      isActive = false
    }
  }

  let sent = false

  const sendDwell = () => {
    if (sent) return
    const dwellMs = Date.now() - startMs
    if (dwellMs < minDwellMs) return

    sent = true
    finalizeActiveTime()

    // Cap activeEngagementMs to dwellMs — can't be active longer than you
    // were on the page
    const cappedActiveMs = Math.min(activeEngagementMs, dwellMs)

    const payload = JSON.stringify({
      sessionId,
      dwellMs,
      activeEngagementMs: cappedActiveMs,
      visitorHash,
      isOwner: options.isOwner ?? false,
    })

    // sendBeacon is the right API here — it survives page unload
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' })
      navigator.sendBeacon('/api/telemetry/dwell', blob)
    } else if (typeof fetch !== 'undefined') {
      // Fallback for browsers without sendBeacon
      void fetch('/api/telemetry/dwell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {
        // Silent — telemetry must never break UX
      })
    }
  }

  // Fire on page hide / unload
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      sendDwell()
    }
  }

  const onPageHide = () => sendDwell()
  const onBeforeUnload = () => sendDwell()

  // Interaction events that indicate the visitor is present and engaging.
  // All passive — never block scrolling or input.
  const interactionEvents: Array<[keyof WindowEventMap, EventListener]> = [
    ['scroll', markActive],
    ['mousemove', markActive],
    ['touchstart', markActive],
    ['touchmove', markActive],
    ['keydown', markActive],
    ['click', markActive],
  ]

  for (const [event, handler] of interactionEvents) {
    window.addEventListener(event, handler, { passive: true })
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('beforeunload', onBeforeUnload)

  // Return a cleanup function (useful for SPA route changes)
  return () => {
    sendDwell() // Send dwell on cleanup too (SPA navigation)
    for (const [event, handler] of interactionEvents) {
      window.removeEventListener(event, handler)
    }
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('beforeunload', onBeforeUnload)
  }
}

function getOrCreateVisitorHash(): string {
  if (typeof sessionStorage === 'undefined') return randomHash()
  const key = '__sf_dwell_vh'
  let hash = sessionStorage.getItem(key)
  if (!hash) {
    hash = randomHash()
    sessionStorage.setItem(key, hash)
  }
  return hash
}

function randomHash(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}
