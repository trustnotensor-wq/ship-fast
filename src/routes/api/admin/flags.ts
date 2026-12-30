import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { api } from '../../../../convex/_generated/api'
import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import { getRuntimeConvexUrl } from '@/shared/env/convex-runtime'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

const STAGING_ORIGIN = 'https://staging.ship-fast.ai'
const PRODUCTION_CONVEX_URL = 'https://enduring-rat-447.convex.cloud'
const REQUEST_SCHEMA = z
  .object({
    key: z.string().min(1).max(200),
    value: z.unknown(),
    note: z.string().max(300).optional(),
  })
  .strict()

function corsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Origin': STAGING_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
}

function notFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
  })
}

function getBearerToken(request: Request): string | undefined {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || undefined
}

async function getAdminIdentity(request: Request) {
  if (
    request.headers.get('origin') !== STAGING_ORIGIN ||
    getRuntimeConvexUrl() !== PRODUCTION_CONVEX_URL
  ) {
    return null
  }

  const token = getBearerToken(request)
  const issuer = process.env.CLERK_JWT_STAGING_ISSUER_DOMAIN
  if (!token || !issuer) return null

  const identity = await verifyClerkJwtAndGetAdminIdentity(token, {
    issuer,
    audience: 'convex',
    resolveRoleFromClerk: false,
  })
  return identity?.isAdmin ? identity : null
}

export const Route = createFileRoute('/api/admin/flags')({
  server: {
    handlers: {
      OPTIONS: async ({ request }) =>
        request.headers.get('origin') === STAGING_ORIGIN
          ? new Response(null, { status: 204, headers: corsHeaders() })
          : notFoundResponse(),
      GET: async ({ request }) => {
        const identity = await getAdminIdentity(request)
        const secret = process.env.SHARE_BONUS_MUTATION_SECRET
        if (!identity || !secret) return notFoundResponse()

        try {
          const flags = await createRuntimeConvexHttpClient().query(
            api.featureFlags.listAllFromAdminServer,
            { secret },
          )
          return json({ flags })
        } catch {
          return json(
            { ok: false, message: 'Could not read production flags.' },
            503,
          )
        }
      },
      POST: async ({ request }) => {
        const identity = await getAdminIdentity(request)
        const secret = process.env.SHARE_BONUS_MUTATION_SECRET
        if (!identity || !secret) return notFoundResponse()

        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, message: 'Invalid JSON body.' }, 400)
        }

        const parsed = REQUEST_SCHEMA.safeParse(body)
        if (!parsed.success) {
          return json({ ok: false, message: 'Unrecognised request.' }, 400)
        }

        try {
          const result = await createRuntimeConvexHttpClient().mutation(
            api.featureFlags.setFlagFromAdminServer,
            {
              ...parsed.data,
              updatedBy: identity.email ?? identity.subject,
              secret,
            },
          )
          return json(result)
        } catch {
          return json(
            { ok: false, message: 'Could not update production flag.' },
            503,
          )
        }
      },
    },
  },
})
