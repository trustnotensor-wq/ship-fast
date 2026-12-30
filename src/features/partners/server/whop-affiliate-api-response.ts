import type { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { normalizeWhopAffiliateCode } from '../../../../convex/lib/whop_affiliate'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

type WhopAffiliateConvexClient = Pick<ConvexHttpClient, 'mutation' | 'setAuth'>

function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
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

/**
 * Records the signed-in user's first-touch Whop affiliate code
 * (`acquisitionAttributions{source:'whop_affiliate', sourceKey:<code>}`).
 */
export async function createWhopAffiliateAttributionApiResponse(
  request: Request,
  convexClient?: WhopAffiliateConvexClient,
): Promise<Response> {
  const token = getBearerToken(request)
  if (!token) {
    return json(
      { error: 'Sign in to record affiliate attribution.' },
      { status: 401 },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 })
  }
  const raw =
    body !== null && typeof body === 'object' && 'code' in body
      ? body.code
      : undefined
  const code = normalizeWhopAffiliateCode(
    typeof raw === 'string' ? raw : undefined,
  )
  if (code === null) {
    return json({ error: 'Invalid affiliate code.' }, { status: 400 })
  }

  try {
    const client = convexClient ?? createRuntimeConvexHttpClient()
    client.setAuth(token)
    const result = await client.mutation(
      api.whop.claimWhopAffiliateAttribution,
      { code },
    )
    return json(result)
  } catch {
    return json(
      { error: 'Unable to record affiliate attribution.' },
      { status: 503 },
    )
  }
}
