import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      ...init?.headers,
    },
  })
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

/**
 * Returns the caller's proof event count and remaining allowance.
 *
 * For authenticated callers, forwards the Clerk bearer token so Convex
 * can resolve the userId. For anonymous callers, derives the clientIpHash
 * server-side from request headers (unforgeable) and optionally accepts
 * an anonymousClientId from the request body.
 */
async function getProofEventsResponse(request: Request) {
  const token = getBearerToken(request)
  const clientIpHash = hashClientIp(getClientIp(request))

  let body: { anonymousClientId?: string } = {}
  if (request.method === 'POST') {
    try {
      body = (await request.json()) as { anonymousClientId?: string }
    } catch {
      // Empty or invalid body — proceed with defaults
    }
  }

  const client = createRuntimeConvexHttpClient()
  if (token !== null) client.setAuth?.(token)

  const emptyResult = {
    completedProofEvents: 0,
    remaining: 2,
    hasProof1: false,
    hasProof2: false,
  }

  let result: unknown
  try {
    result = await client.query(api.proofEvents.getMyProofEvents, {
      anonymousClientId: body.anonymousClientId,
      clientIpHash,
    })
  } catch (error) {
    if (token !== null && isInvalidBearerTokenError(error)) {
      return json({ error: 'Authentication required.' }, { status: 401 })
    }
    // Return empty state instead of 500 — the proof journey UI
    // degrades gracefully when the backend is unavailable.
    return json(emptyResult)
  }

  return json(result)
}

export const Route = createFileRoute('/api/conversion/proof-events')({
  server: {
    handlers: {
      GET: async ({ request }) => getProofEventsResponse(request),
      POST: async ({ request }) => getProofEventsResponse(request),
    },
  },
})
