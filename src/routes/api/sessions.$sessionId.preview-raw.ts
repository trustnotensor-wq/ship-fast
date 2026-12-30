import { createFileRoute } from '@tanstack/react-router'

import { createSessionPreviewRawResponse } from '@/features/session/server/session-preview-raw-response'

/**
 * `request.url`'s scheme reflects the connection the app server actually
 * received, not what the browser used. Behind the Dokploy/Traefik reverse
 * proxy, TLS is terminated at the edge and the app is reached over plain
 * HTTP, so `new URL(request.url).origin` resolves to `http://` even for an
 * HTTPS visitor — an absolute URL built from it (e.g. the self-hosted
 * Tailwind script src) then gets blocked as mixed content on the HTTPS page.
 * Trust the standard `X-Forwarded-Proto` header the proxy sets; only fall
 * back to the request's own protocol when it's absent (local dev, no proxy).
 */
function resolvePublicOrigin(request: Request, requestUrl: URL): string {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
  const scheme = forwardedProto || requestUrl.protocol.replace(/:$/, '')
  return `${scheme}://${requestUrl.host}`
}

export const Route = createFileRoute('/api/sessions/$sessionId/preview-raw')({
  server: {
    handlers: {
      GET: async ({
        params,
        request,
      }: {
        params: { sessionId: string }
        request: Request
      }) => {
        const requestUrl = new URL(request.url)
        const cacheVersion = requestUrl.searchParams.get('v')
        return await createSessionPreviewRawResponse(
          params.sessionId,
          cacheVersion,
          resolvePublicOrigin(request, requestUrl),
        )
      },
    },
  },
})
