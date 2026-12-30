import { createFileRoute } from '@tanstack/react-router'

import { recordDwell } from '@/features/telemetry/server/dwell-handler'

export const Route = createFileRoute('/api/telemetry/dwell')({
  server: {
    handlers: {
      POST: async ({ request }) => await recordDwell(request),
      OPTIONS: () =>
        new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          },
        }),
    },
  },
})
