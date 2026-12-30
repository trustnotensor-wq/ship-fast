import { createFileRoute } from '@tanstack/react-router'

import { createWhopAffiliateAttributionApiResponse } from '@/features/partners/server/whop-affiliate-api-response'

export const Route = createFileRoute('/api/whop/affiliate-attribution')({
  server: {
    handlers: {
      POST: async ({ request }) =>
        await createWhopAffiliateAttributionApiResponse(request),
    },
  },
})
