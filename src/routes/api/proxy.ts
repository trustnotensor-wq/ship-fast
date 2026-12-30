import { createFileRoute } from '@tanstack/react-router'

import { createProxyResponse } from '@/features/media/server/proxy-response'

export const Route = createFileRoute('/api/proxy')({
  server: {
    handlers: {
      POST: async ({ request }) => await createProxyResponse(request),
    },
  },
})
