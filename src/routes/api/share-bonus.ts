import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../convex/_generated/api'
import { createLogger } from '@/lib/logger'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'

const logger = createLogger('api.share_bonus')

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

async function getShareBonusStatus(request: Request) {
  const clientIpHash = hashClientIp(getClientIp(request))
  logger.info('getShareBonusStatus', { clientIpHash })
  const client = createRuntimeConvexHttpClient()
  try {
    const claimed = await client.query(api.shareBonus.getShareBonusStatus, {
      clientIpHash,
      date: getToday(),
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
    })

    return json({ claimed })
  } catch (error) {
    logger.error('getShareBonusStatus failed', {
      clientIpHash,
      error: error instanceof Error ? error.message : String(error),
    })
    return json(
      { error: 'Unable to check share bonus status.' },
      { status: 503 },
    )
  }
}

async function claimShareBonus(request: Request) {
  const clientIpHash = hashClientIp(getClientIp(request))
  logger.info('claimShareBonus', { clientIpHash })
  const client = createRuntimeConvexHttpClient()

  // Read the platform from the request body (optional).
  let platform: string | undefined
  try {
    const body = (await request.json()) as unknown
    if (
      body !== null &&
      typeof body === 'object' &&
      'platform' in body &&
      typeof (body as Record<string, unknown>).platform === 'string'
    ) {
      platform = (body as Record<string, string>).platform
    }
  } catch {
    // No body or invalid JSON — platform stays undefined.
  }

  try {
    const result = await client.mutation(api.shareBonus.claimShareBonus, {
      clientIpHash,
      date: getToday(),
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      ...(platform !== undefined ? { platform } : {}),
    })

    return json(result)
  } catch (error) {
    logger.error('claimShareBonus failed', {
      clientIpHash,
      error: error instanceof Error ? error.message : String(error),
    })
    return json({ error: 'Unable to claim share bonus.' }, { status: 503 })
  }
}

export const Route = createFileRoute('/api/share-bonus')({
  server: {
    handlers: {
      GET: async ({ request }) => getShareBonusStatus(request),
      POST: async ({ request }) => claimShareBonus(request),
    },
  },
})
