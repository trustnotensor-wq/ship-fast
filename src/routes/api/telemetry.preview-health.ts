import { createFileRoute } from '@tanstack/react-router'

import {
  isPreviewHealthEvent,
  PREVIEW_HEALTH_MAX_EVENTS,
} from '@/features/generation/lib/preview-health-runtime'
import { createLogger } from '@/lib/logger'

const logger = createLogger('preview-health')
/** A full batch is ~25 short events; anything larger is not ours. */
const MAX_BODY_BYTES = 32_000

const noContent = () => new Response(null, { status: 204 })

/**
 * POST /api/telemetry/preview-health — health reports from the dashboard's
 * preview of a generated page (see `preview-health-runtime.ts`), logged so
 * they are searchable without a replay. Best-effort and silent: malformed
 * input is dropped, never echoed.
 */
export const Route = createFileRoute('/api/telemetry/preview-health')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const text = await request.text().catch(() => '')
        if (!text || text.length > MAX_BODY_BYTES) return noContent()
        let body: unknown
        try {
          body = JSON.parse(text)
        } catch {
          return noContent()
        }
        if (typeof body !== 'object' || body === null) return noContent()
        const events =
          'events' in body && Array.isArray(body.events)
            ? body.events
                .slice(0, PREVIEW_HEALTH_MAX_EVENTS)
                .filter(isPreviewHealthEvent)
            : []
        if (events.length === 0) return noContent()
        const sessionId =
          'sessionId' in body && typeof body.sessionId === 'string'
            ? body.sessionId.slice(0, 64)
            : null
        const page =
          'page' in body && typeof body.page === 'string'
            ? body.page.slice(0, 200)
            : null
        logger.warn('preview_health', {
          sessionId,
          page,
          kinds: [...new Set(events.map((event) => event.kind))].join(','),
          events: events
            .map((event) => `${event.kind}@${event.at}ms: ${event.detail}`)
            .join(' | ')
            .slice(0, 4000),
        })
        return noContent()
      },
    },
  },
})
