import type { PreviewHealthEvent } from '@/features/generation/lib/preview-health-runtime'
import { trackLogRocketEvent } from '@/features/logrocket/client/logrocket-init'

export const PREVIEW_HEALTH_ENDPOINT = '/api/telemetry/preview-health'

/**
 * Files a batch of in-frame health reports from a dashboard preview:
 * one LogRocket event each (they land on the owner's replay timeline, next
 * to what the dashboard was doing), and one beacon to the server logs so
 * they are searchable without a replay. Best-effort: never throws.
 */
export function reportPreviewHealth(
  sessionId: string | undefined,
  events: PreviewHealthEvent[],
): void {
  if (events.length === 0) return
  for (const event of events) {
    trackLogRocketEvent('preview_health', {
      kind: event.kind,
      detail: event.detail,
      atMs: event.at,
      ...(sessionId ? { sessionId } : {}),
    })
  }
  try {
    const body = JSON.stringify({
      sessionId: sessionId ?? null,
      page: window.location.pathname,
      events,
    })
    if (!navigator.sendBeacon?.(PREVIEW_HEALTH_ENDPOINT, body)) {
      void fetch(PREVIEW_HEALTH_ENDPOINT, {
        method: 'POST',
        body,
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => undefined)
    }
  } catch {
    // Observability must never break the preview.
  }
}
