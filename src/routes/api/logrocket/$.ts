import { createFileRoute } from '@tanstack/react-router'

import { proxyLogRocketRequest } from '@/features/logrocket/server/logrocket-proxy'
import { logrocketProxyHits, rateLimitByIp } from '@/lib/rate-limit'
import { isAllowedAppOriginOrReferer } from '@/shared/http/cors'

const LOGROCKET_PROXY_RATE_LIMIT_MAX = 60
const LOGROCKET_PROXY_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000

/**
 * Catch-all route that proxies all LogRocket traffic through our own domain.
 * Matches `/api/logrocket/cdn/*` and `/api/logrocket/ingest/*`.
 *
 * This is the ad-blocker bypass: the browser only sees same-origin requests
 * to `/api/logrocket/*`, never to `cdn.logrocket.com` or `r.lr-ingest.com`.
 */
export const Route = createFileRoute('/api/logrocket/$')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!isAllowedAppOriginOrReferer(request)) {
          return new Response('Forbidden', { status: 403 })
        }
        const limited = rateLimitByIp(
          request,
          logrocketProxyHits,
          LOGROCKET_PROXY_RATE_LIMIT_MAX,
          LOGROCKET_PROXY_RATE_LIMIT_WINDOW_MS,
        )
        if (limited) return limited
        return proxyLogRocketRequest(request)
      },
      POST: async ({ request }) => {
        if (!isAllowedAppOriginOrReferer(request)) {
          return new Response('Forbidden', { status: 403 })
        }
        const limited = rateLimitByIp(
          request,
          logrocketProxyHits,
          LOGROCKET_PROXY_RATE_LIMIT_MAX,
          LOGROCKET_PROXY_RATE_LIMIT_WINDOW_MS,
        )
        if (limited) return limited
        return proxyLogRocketRequest(request)
      },
    },
  },
})
