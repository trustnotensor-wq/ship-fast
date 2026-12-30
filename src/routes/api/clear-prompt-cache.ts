import { createFileRoute } from '@tanstack/react-router'

import { isAllowedAppOrigin } from '@/shared/http/cors'
import { requireServerCaller } from '@/lib/serverMutationSecret'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export const Route = createFileRoute('/api/clear-prompt-cache')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = requireServerCaller(request)
        if (denied) return denied

        // A `no-cors` cross-site POST can use a text/plain JSON body and still
        // cause the browser to honor Clear-Site-Data. Reject it before parsing
        // the body so another origin cannot erase this app's browser storage.
        if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
          return Response.json(
            { error: 'Origin is not allowed.' },
            { status: 403 },
          )
        }

        const body: unknown = await request.json().catch(() => null)

        if (
          !isRecord(body) ||
          typeof body.prompt !== 'string' ||
          body.prompt.trim().length === 0
        ) {
          return Response.json({ error: 'Missing prompt' }, { status: 400 })
        }

        // Browser storage is unavailable on the server. This response asks the
        // requesting browser to clear its own origin storage instead.
        return Response.json(
          { success: true },
          {
            headers: {
              'Clear-Site-Data': '"storage"',
            },
          },
        )
      },
    },
  },
})
