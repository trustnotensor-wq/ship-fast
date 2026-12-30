import { createFileRoute } from '@tanstack/react-router'

import { createHealthApiResponse } from '@/features/infra/server/health-api-response'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => await createHealthApiResponse(),
    },
  },
})
