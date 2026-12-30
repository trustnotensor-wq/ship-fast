import { createFileRoute } from '@tanstack/react-router'

import { createGoRedirectResponse } from '@/features/attribution/lib/go-links'

export const Route = createFileRoute('/go/$platform')({
  server: {
    handlers: {
      GET: ({ params, request }) =>
        createGoRedirectResponse(params.platform, new URL(request.url).search),
    },
  },
})
