import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

/**
 * The `Host` header is client-supplied: `curl -H 'Host: localhost:3000'`
 * satisfies it on any deployment. It is therefore a convenience filter, never
 * the authorization decision — the build-time `NODE_ENV` gate below is.
 */
function isDevHostname(request: Request): boolean {
  const host = request.headers.get('host') ?? ''
  return (
    host.startsWith('localhost:') ||
    host.startsWith('127.0.0.1:') ||
    host.startsWith('[::1]:')
  )
}

/**
 * Dev-only: resets the anonymous quota for the caller's IP hash by marking
 * recent sessions as drafts. Called by the "Reset journey" dev button on
 * localhost.
 *
 * Double-gated the same way `/api/dev-logs` is: the route does not exist
 * outside a development build (stealth 404, so a probe learns nothing), and
 * within a development build the request must still look local.
 */
async function devResetQuotaResponse(request: Request) {
  if (process.env.NODE_ENV !== 'development') {
    return new Response('Not available', { status: 404 })
  }
  if (!isDevHostname(request)) {
    return json({ error: 'Dev-only endpoint.' }, { status: 403 })
  }

  const clientIpHash = hashClientIp(getClientIp(request))
  const client = createRuntimeConvexHttpClient()

  const result = await client.mutation(api.quotaStatus.devResetAnonQuota, {
    clientIpHash,
    secret: process.env.SHARE_BONUS_MUTATION_SECRET ?? '',
  })

  return json(result)
}

export const Route = createFileRoute('/api/dev-reset-quota')({
  server: {
    handlers: {
      POST: async ({ request }) => devResetQuotaResponse(request),
    },
  },
})
