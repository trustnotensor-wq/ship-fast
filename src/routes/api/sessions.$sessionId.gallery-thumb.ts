import { createFileRoute } from '@tanstack/react-router'

/**
 * Generate an SVG thumbnail placeholder for a gallery session card.
 *
 * This endpoint provides a lightweight, deterministic SVG representation of
 * a session's gallery thumbnail. It is intentionally a static placeholder
 * rather than a full screenshot — Browserless PNG capture is handled by
 * the separate `/api/images/:sessionId` endpoint (gallery-preview-image).
 *
 * The SVG is served as `image/svg+xml` so gallery cards can display it
 * directly as an `<img src="/api/sessions/:id/gallery-thumb">` without
 * needing JavaScript to render a canvas or DOM element.
 */
const SVG_THUMBNAIL = (sessionId: string): string => {
  // Encode a deterministic hue from the sessionId so different sessions get
  // different-looking cards (0–360).
  const hue =
    sessionId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250" width="400" height="250">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue},40%,80%)"/>
      <stop offset="100%" stop-color="#e2e8f0"/>
    </linearGradient>
  </defs>
  <rect width="400" height="250" rx="8" fill="#f8fafc"/>
  <rect x="16" y="16" width="368" height="218" rx="6" fill="url(#bg)" opacity="0.3"/>
  <rect x="16" y="16" width="368" height="218" rx="6" fill="none" stroke="#cbd5e1" stroke-width="1"/>
  <text x="200" y="130" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#94a3b8">
    ${sessionId.slice(0, 8)}
  </text>
</svg>`
}

export const Route = createFileRoute('/api/sessions/$sessionId/gallery-thumb')({
  server: {
    handlers: {
      GET: async ({
        params,
      }: {
        params: { sessionId: string }
        request: Request
      }) => {
        try {
          const svg = SVG_THUMBNAIL(params.sessionId)
          return new Response(svg, {
            status: 200,
            headers: {
              'Content-Type': 'image/svg+xml',
              'Cache-Control': 'public, max-age=86400',
            },
          })
        } catch {
          return new Response(SVG_THUMBNAIL(params.sessionId.slice(0, 32)), {
            status: 200,
            headers: {
              'Content-Type': 'image/svg+xml',
              'Cache-Control': 'public, max-age=86400',
            },
          })
        }
      },
    },
  },
})
