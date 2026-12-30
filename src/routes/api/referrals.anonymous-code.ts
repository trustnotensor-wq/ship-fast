import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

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
 * POST /api/referrals/anonymous-code — generate (or return) a referral code
 * for an anonymous user identified by `anonymousClientId`. No auth required;
 * the Convex mutation is gated by a server secret so clients can't call it
 * directly.
 *
 * The code is stored with a synthetic userId (`anon:<anonymousClientId>`) and
 * is migrated to the user's real account when they sign in.
 */
async function getAnonymousReferralCode(request: Request) {
  let body: { anonymousClientId?: unknown } = {}
  try {
    body = (await request.json()) as { anonymousClientId?: unknown }
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const anonymousClientId =
    typeof body.anonymousClientId === 'string'
      ? body.anonymousClientId.trim()
      : ''
  if (!anonymousClientId) {
    return json({ error: 'Missing anonymousClientId.' }, { status: 400 })
  }

  try {
    const client = createRuntimeConvexHttpClient()
    const result = (await client.mutation(
      api.referrals.getOrCreateAnonymousReferralCode,
      {
        anonymousClientId,
        secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      },
    )) as { code: string | null }

    return json(result)
  } catch {
    return json({ error: 'Unable to generate referral code.' }, { status: 503 })
  }
}

export const Route = createFileRoute('/api/referrals/anonymous-code')({
  server: {
    handlers: {
      POST: async ({ request }) => getAnonymousReferralCode(request),
    },
  },
})
