import { createFileRoute } from '@tanstack/react-router'

import { createApplyReferralRewardApiResponse } from '@/features/referrals/server/apply-reward-api-response'

export const Route = createFileRoute('/api/referrals/apply-reward')({
  server: {
    handlers: {
      POST: async ({ request }) =>
        await createApplyReferralRewardApiResponse(request),
    },
  },
})
