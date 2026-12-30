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

function getToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function getBearerToken(request: Request): string | null {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || null
}

function isInvalidBearerTokenError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /InvalidAuthHeader|could not parse JWT payload|invalid jwt/i.test(
    message,
  )
}

async function getQuotaStatusResponse(request: Request) {
  const token = getBearerToken(request)
  // Anonymous calls are allowed — the server-side IP hash is the identity
  // for anonymous quota. The server mutation secret is still accepted for
  // internal calls.
  const clientIpHash = hashClientIp(getClientIp(request))
  const client = createRuntimeConvexHttpClient()

  // When the caller is authenticated, forward the bearer token so the Convex
  // query can resolve the userId via ctx.auth.getUserIdentity().
  if (token !== null) client.setAuth?.(token)

  let result: unknown
  try {
    result = await client.query(api.quotaStatus.getQuotaStatus, {
      clientIpHash,
      date: getToday(),
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
    })
  } catch (error) {
    if (token !== null && isInvalidBearerTokenError(error)) {
      return json({ error: 'Authentication required.' }, { status: 401 })
    }
    throw error
  }

  // Inject the server-computed IP hash so the client can subscribe to a
  // live Convex query for anonymous quota updates without re-fetching.
  if (
    result !== null &&
    typeof result === 'object' &&
    'isAnonymous' in result
  ) {
    return json({ ...(result as Record<string, unknown>), clientIpHash })
  }

  return json(result)
}

export const Route = createFileRoute('/api/quota-status')({
  server: {
    handlers: {
      GET: async ({ request }) => getQuotaStatusResponse(request),
    },
  },
})
