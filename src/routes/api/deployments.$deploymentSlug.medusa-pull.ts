import { createFileRoute } from '@tanstack/react-router'

import { createDeploymentMedusaPullResponse } from '@/features/commerce/server/commerce-tenant-api-response'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'

export const Route = createFileRoute(
  '/api/deployments/$deploymentSlug/medusa-pull',
)({
  server: {
    handlers: {
      POST: async ({
        params,
        request,
      }: {
        params: { deploymentSlug: string }
        request: Request
      }) => {
        // Owner secrets travel only in the canonical header. See
        // `src/shared/http/owner-secret.ts`.
        const anonymousOwnerSecret = readOwnerSecretHeader(request)

        return await createDeploymentMedusaPullResponse(
          params.deploymentSlug,
          { anonymousOwnerSecret, fetch, source: 'manual' },
          createRuntimeConvexHttpClient(),
        )
      },
    },
  },
})
