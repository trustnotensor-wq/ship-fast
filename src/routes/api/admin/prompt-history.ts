import { createFileRoute } from '@tanstack/react-router'

import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import { getRuntimeConvexUrl } from '@/shared/env/convex-runtime'

const PRODUCTION_CONVEX_URL = 'https://enduring-rat-447.convex.cloud'

const notFoundResponse = (): Response =>
  new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })

const isAdminRequest = async (request: Request): Promise<boolean> => {
  const token = (request.headers.get('authorization') ?? '')
    .match(/^Bearer\s+(.+)$/i)?.[1]
    ?.trim()
  if (!token) return false
  const identity = await verifyClerkJwtAndGetAdminIdentity(token, {
    audience: 'convex',
  })
  return identity?.isAdmin === true
}

/**
 * Prompt history for the admin diff page. The route guard only stops page
 * navigation, so this route enforces the same rules itself: never on the
 * production deployment, and admins only. Both failures are a stealth 404.
 */
export const Route = createFileRoute('/api/admin/prompt-history')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (getRuntimeConvexUrl() === PRODUCTION_CONVEX_URL)
          return notFoundResponse()
        if (!(await isAdminRequest(request))) return notFoundResponse()
        const { default: history } =
          await import('@/features/admin/server/prompt-history.generated.json')
        return Response.json(history, {
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    },
  },
})
