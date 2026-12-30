import { createFileRoute } from '@tanstack/react-router'

import { previewDocMissingPage } from '@/features/generation/lib/preview-doc-missing'
import { loadPreviewDocument } from '@/features/session/server/durable-preview-documents'
import {
  type PreviewDocumentBody,
  decompressPreviewDocument,
  getHotPreviewDocument,
  isPreviewDocumentId,
  previewDocumentCount,
  rememberPreviewDocument,
} from '@/features/session/server/preview-document-store'
import { previewDocDurableReadHits, rateLimitByIp } from '@/lib/rate-limit'
import { createLogger } from '@/lib/logger'

const logger = createLogger('preview-doc')

const DOCUMENT_CSP = [
  'sandbox allow-scripts allow-forms allow-popups allow-modals',
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ')

const DOCUMENT_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': DOCUMENT_CSP,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex',
  // The frame guard depends on Sec-Fetch-Dest: a cached frame response must
  // never be reused for a top-level navigation.
  Vary: 'Sec-Fetch-Dest, Accept-Encoding',
}

/** Browsers that send `Sec-Fetch-Dest` say how the document will be used. */
const FRAME_DESTINATIONS = new Set(['iframe', 'frame'])

const isFrameRequest = (request: Request): boolean => {
  const dest = request.headers.get('sec-fetch-dest')
  return dest === null || FRAME_DESTINATIONS.has(dest)
}

const acceptsBrotli = (request: Request): boolean =>
  /\bbr\b/.test(request.headers.get('accept-encoding') ?? '')

/**
 * The stored brotli bytes go out untouched (every current browser accepts
 * `br`), so serving a document costs no compression CPU on the app host; the
 * proxy leaves already-encoded responses alone.
 */
const documentResponse = async (
  request: Request,
  body: PreviewDocumentBody,
) => {
  const brotli = acceptsBrotli(request)
  const bytes = brotli ? body : await decompressPreviewDocument(body)
  return new Response(bytes, {
    status: 200,
    headers: {
      ...DOCUMENT_HEADERS,
      ...(brotli ? { 'Content-Encoding': 'br' } : {}),
      // Content-addressed: this address never names other content.
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  })
}

const missingResponse = (docId: string, reason: string) => {
  // Not stored anywhere (or the durable store is unreachable). The page
  // reports itself to the dashboard, which re-registers the document.
  logger.warn('preview_doc_missing', {
    docId,
    reason,
    storedDocuments: previewDocumentCount(),
    processUptimeSeconds: Math.round(process.uptime()),
  })
  return new Response(previewDocMissingPage(docId), {
    status: 404,
    headers: { ...DOCUMENT_HEADERS, 'Cache-Control': 'no-store' },
  })
}

/**
 * GET /api/preview-doc/:docId — serves a registered preview document: from
 * this process's hot copy, else from the durable Convex copy (after a
 * deploy, restart, the hot copy's expiry, or a restored frame URL).
 *
 * Served only into frames: a top-level navigation is refused, so the address
 * cannot be used to host a page on our origin. `sandbox` in the CSP (no
 * allow-same-origin) drops the document into an opaque origin: scripts run,
 * but the doc cannot read cookies, storage, or make credentialed same-origin
 * requests — the same isolation the iframe `sandbox` attribute gave the old
 * data: URL. `frame-ancestors 'self'` keeps it embeddable only by the app
 * itself. No script/style restrictions — the client pipeline deliberately
 * runs the model's inline handlers unmodified.
 */
export const Route = createFileRoute('/api/preview-doc/$docId')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const { docId } = params
        if (!isFrameRequest(request)) {
          return new Response(
            'Preview documents only load inside the editor.',
            {
              status: 403,
              headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'X-Robots-Tag': 'noindex',
                Vary: 'Sec-Fetch-Dest',
              },
            },
          )
        }

        const hot = getHotPreviewDocument(docId)
        if (hot !== null) return await documentResponse(request, hot)
        // Pre-hash (random UUID) addresses only ever lived in memory.
        if (!isPreviewDocumentId(docId))
          return missingResponse(docId, 'legacy-id')

        const limited = rateLimitByIp(request, previewDocDurableReadHits, 600)
        if (limited) return limited
        try {
          const startedAt = Date.now()
          const body = await loadPreviewDocument(docId)
          if (body === null) return missingResponse(docId, 'not-stored')
          rememberPreviewDocument(docId, body)
          logger.info('preview_doc_durable_hit', {
            docId,
            ms: Date.now() - startedAt,
          })
          return await documentResponse(request, body)
        } catch (error) {
          return missingResponse(
            docId,
            `durable-error: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      },
    },
  },
})
