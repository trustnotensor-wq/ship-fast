import { createFileRoute } from '@tanstack/react-router'

import { createConvexProxyResponse } from '@/features/media/server/convex-proxy-response'

export const Route = createFileRoute('/api/convex-proxy')({
  server: {
    handlers: {
      POST: async ({ request }) => await createConvexProxyResponse(request),
    },
  },
})
