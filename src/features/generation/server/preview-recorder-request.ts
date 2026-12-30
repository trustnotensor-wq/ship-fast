import type { PreviewRecorder } from '@/features/generation/lib/preview-recorder-runtime'
import { previewRecorderFor } from '@/features/logrocket/lib/preview-recorder-config'
import { requestHostHeader } from '@/shared/auth/ssr-auth-scope'

/**
 * Server-only. The recorder for a dashboard preview served for this request:
 * the dashboard's own origin (proxy-forwarded host and protocol), the same
 * value the browser derives from `window.location.origin`.
 */
export const previewRecorderForRequest = (
  request: Request,
): PreviewRecorder | null => {
  const host = requestHostHeader(request.headers)
  if (!host) return null
  const protocol =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    new URL(request.url).protocol.replace(/:$/, '')
  return previewRecorderFor(`${protocol}://${host}`)
}
