import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'
import { readBoundedJson } from '@/lib/bounded-body'
import { bannerDismissalHits, checkRateLimit } from '@/lib/rate-limit'
import { isAllowedAppOrigin } from '@/shared/http/cors'

/** `{ "bannerKey": "..." }` is all this route ever legitimately receives. */
const MAX_DISMISSAL_BODY_BYTES = 2_000

function json(body: unknown, init?: ResponseInit) {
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
 * Banner keys are a closed set owned by the UI, not user data. Accepting an
 * arbitrary string let any anonymous caller mint unbounded rows in the
 * `dismissedBanners` table through a route that carries a server secret.
 * Add a key here when a new banner ships.
 */
const ALLOWED_BANNER_KEYS = new Set(['share-bonus-panel'])

function isAllowedBannerKey(value: string): boolean {
  return value.length <= 64 && ALLOWED_BANNER_KEYS.has(value)
}

/**
 * Both verbs hit Convex with a server secret on every call, so an
 * unauthenticated caller could otherwise use this route to burn our Convex
 * function budget. The budget is generous: a page can legitimately check a
 * handful of banners on load.
 */
const MAX_BANNER_CALLS_PER_WINDOW = 60

function bannerRateLimited(request: Request): Response | null {
  const ipHash = hashClientIp(getClientIp(request))
  return checkRateLimit(
    ipHash,
    bannerDismissalHits,
    MAX_BANNER_CALLS_PER_WINDOW,
  )
    ? null
    : json(
        { error: 'Too many requests. Please wait a few minutes.' },
        { status: 429 },
      )
}

/**
 * GET /api/banner-dismissal?bannerKey=share-bonus-panel
 * Returns { dismissed: boolean }.
 * For authenticated users, forward the bearer token so Convex resolves the
 * userId from auth context. For anonymous users, the clientIpHash (computed
 * server-side) is used.
 */
async function getBannerDismissal(request: Request) {
  if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
    return json({ error: 'Origin is not allowed.' }, { status: 403 })
  }
  const limited = bannerRateLimited(request)
  if (limited !== null) return limited

  const url = new URL(request.url)
  const bannerKey = url.searchParams.get('bannerKey')
  if (!bannerKey) {
    return json({ error: 'bannerKey is required.' }, { status: 400 })
  }
  if (!isAllowedBannerKey(bannerKey)) {
    return json({ error: 'Unknown bannerKey.' }, { status: 400 })
  }

  const clientIpHash = hashClientIp(getClientIp(request))
  const token = getBearerToken(request)
  const client = createRuntimeConvexHttpClient()
  if (token !== null) client.setAuth?.(token)

  const dismissed = await client.query(
    api.dismissedBanners.getDismissedBanner,
    {
      bannerKey,
      clientIpHash,
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
    },
  )

  return json({ dismissed })
}

/**
 * POST /api/banner-dismissal
 * Body: { bannerKey: string }
 * Persists dismissal. For authenticated users, userId is resolved from the
 * bearer token in Convex. For anonymous users, clientIpHash is used.
 */
async function dismissBanner(request: Request) {
  if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
    return json({ error: 'Origin is not allowed.' }, { status: 403 })
  }
  const limited = bannerRateLimited(request)
  if (limited !== null) return limited

  const parsed = await readBoundedJson(request, MAX_DISMISSAL_BODY_BYTES)
  if (!parsed.ok) {
    return parsed.reason === 'too_large'
      ? json({ error: 'Request body is too large.' }, { status: 413 })
      : json({ error: 'Invalid JSON body.' }, { status: 400 })
  }
  const body = parsed.value

  if (
    typeof body !== 'object' ||
    body === null ||
    typeof (body as Record<string, unknown>).bannerKey !== 'string'
  ) {
    return json({ error: 'bannerKey is required.' }, { status: 400 })
  }

  const bannerKey = (body as Record<string, string>).bannerKey
  if (!isAllowedBannerKey(bannerKey)) {
    return json({ error: 'Unknown bannerKey.' }, { status: 400 })
  }
  const clientIpHash = hashClientIp(getClientIp(request))
  const token = getBearerToken(request)
  const client = createRuntimeConvexHttpClient()
  if (token !== null) client.setAuth?.(token)

  const result = await client.mutation(api.dismissedBanners.dismissBanner, {
    bannerKey,
    clientIpHash,
    secret: process.env.SHARE_BONUS_MUTATION_SECRET,
  })

  return json(result)
}

export const Route = createFileRoute('/api/banner-dismissal')({
  server: {
    handlers: {
      GET: async ({ request }) => getBannerDismissal(request),
      POST: async ({ request }) => dismissBanner(request),
    },
  },
})
