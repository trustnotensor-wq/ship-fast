import { createFileRoute } from '@tanstack/react-router'

import { generateGalleryPreviewImage } from '@/features/gallery/server/gallery-preview-image-generation'
import { createGalleryPreviewImageResponse } from '@/features/gallery/server/gallery-preview-image-response'

const documentIdPattern = /^[a-z0-9]{32}$/
const cacheVersionPattern = /^[A-Za-z0-9._~-]{1,80}$/

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })

const readOwnerSecret = async (
  request: Request,
): Promise<string | undefined> => {
  const header = request.headers.get('x-ship-fast-owner-secret')?.trim()
  if (header) return header
  const text = await request.text()
  if (!text.trim()) return undefined
  try {
    const body: unknown = JSON.parse(text)
    if (body === null || typeof body !== 'object' || Array.isArray(body))
      return undefined
    const secret = (body as Record<string, unknown>).anonymousOwnerSecret
    return typeof secret === 'string' && secret.trim()
      ? secret.trim()
      : undefined
  } catch {
    return undefined
  }
}

const readBearerToken = (request: Request): string | undefined => {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || undefined
}

/**
 * `failed` is the capture path's "could not produce a PNG" result
 * (`generateGalleryPreviewImage`): Browserless unreachable or slow, an empty
 * screenshot body, a rejected storage upload, or the session's htmlSource not
 * written yet. Every one of those clears on a later attempt, so 503 is the
 * right class for it — see `withRetryContract` for what that class owes the
 * caller.
 *
 * The default arm is NOT a synonym for `failed`. Reaching it means the
 * generator returned a status this route does not know, which is a bug rather
 * than a transient condition; answering 503 would advertise it as retryable
 * and hide it behind retry logic that never succeeds. 500 keeps it in the
 * "this will not fix itself" bucket where it is visible.
 */
const postStatus = (status: string): number => {
  if (status === 'stored') return 200
  if (status === 'stale') return 409
  if (status === 'not_found') return 404
  if (status === 'forbidden') return 403
  if (status === 'failed') return 503
  return 500
}

/** Seconds a caller should wait before re-attempting a not-yet-captured image. */
const RETRY_AFTER_SECONDS = '3'

/**
 * A 503 is only actionable if it says when to come back. Without
 * `Retry-After` a client has no signal to distinguish "come back in a moment"
 * from "this is gone" and settles for never showing the image; and a 503
 * without `Cache-Control: no-store` is cacheable, so a CDN or the browser can
 * pin the failure to this versioned URL for the rest of its life — the image
 * is one successful capture away from existing.
 *
 * Both handlers funnel through here so the two paths cannot drift apart
 * again: GET's 503 comes from `createGalleryPreviewImageResponse`, POST's from
 * `postStatus` above, and only one of them used to carry the retry contract.
 * Headers already present are left untouched, and non-503 responses pass
 * through by reference.
 */
const withRetryContract = (response: Response): Response => {
  if (response.status !== 503) return response

  const headers = new Headers(response.headers)
  if (!headers.has('Retry-After')) {
    headers.set('Retry-After', RETRY_AFTER_SECONDS)
  }
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store')
  }
  return new Response(response.body, { headers, status: 503 })
}

export const Route = createFileRoute('/api/images/$sessionId')({
  server: {
    handlers: {
      GET: async ({
        params,
        request,
      }: {
        params: { sessionId: string }
        request: Request
      }) => {
        const cacheVersion = new URL(request.url).searchParams.get('v')
        return withRetryContract(
          await createGalleryPreviewImageResponse(params.sessionId, {
            cacheVersion,
          }),
        )
      },
      POST: async ({
        params,
        request,
      }: {
        params: { sessionId: string }
        request: Request
      }) => {
        const cacheVersion = new URL(request.url).searchParams.get('v')?.trim()
        if (!documentIdPattern.test(params.sessionId)) {
          return json(
            { error: 'sessionId must be a valid session id.' },
            { status: 400 },
          )
        }
        if (!cacheVersion || !cacheVersionPattern.test(cacheVersion)) {
          return json(
            { error: 'Preview image version is required.' },
            { status: 400 },
          )
        }

        const [anonymousOwnerSecret, bearerToken] = await Promise.all([
          readOwnerSecret(request),
          Promise.resolve(readBearerToken(request)),
        ])
        if (!anonymousOwnerSecret && !bearerToken) {
          return json(
            { error: 'Session ownership is required.' },
            { status: 401 },
          )
        }

        const result = await generateGalleryPreviewImage({
          anonymousOwnerSecret,
          bearerToken,
          cacheVersion,
          sessionId: params.sessionId,
        })
        return withRetryContract(
          json(result, { status: postStatus(result.status) }),
        )
      },
    },
  },
})
