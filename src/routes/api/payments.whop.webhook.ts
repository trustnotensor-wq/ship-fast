import { createFileRoute } from '@tanstack/react-router'

import { createWebhookApiResponse } from '@/features/billing/server/webhook-api-response'

// Whop webhook (Standard Webhooks). Register this URL in Whop with the
// membership.*, payment.succeeded, refund.* and dispute.* events, pinned to
// api_version_date 2026-10-29-8.
export const Route = createFileRoute('/api/payments/whop/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) =>
        await createWebhookApiResponse(request, 'whop'),
    },
  },
})
