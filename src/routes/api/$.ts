import { createFileRoute } from '@tanstack/react-router'

/**
 * Catch-all for unknown `/api/*` routes. Without this, TanStack Router's SPA
 * fallback returns the full HTML page for any unrecognized `/api/*` path,
 * which confuses API clients expecting JSON and can mask misconfigured
 * integrations. Returns a JSON 404 instead.
 */
export const Route = createFileRoute('/api/$')({
  server: {
    handlers: {
      GET: () =>
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
      POST: () =>
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
      PUT: () =>
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
      DELETE: () =>
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
      PATCH: () =>
        new Response(JSON.stringify({ error: 'Not found.' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
    },
  },
})
