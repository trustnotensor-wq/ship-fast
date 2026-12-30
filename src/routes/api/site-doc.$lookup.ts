import { createFileRoute } from '@tanstack/react-router'

import { getSiteDocument } from '@/features/generation/server/site-document'
import { isCustomerSiteRequest } from '@/shared/auth/ssr-auth-scope'
import { previewRecorderForRequest } from '@/features/generation/server/preview-recorder-request'

/** Same isolation as `/api/preview-doc/:docId` (see that route). */
const DOCUMENT_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': [
    'sandbox allow-scripts allow-forms allow-popups allow-modals',
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex',
}

/**
 * A page with nothing to show yet: a blank in the app's dark loading color
 * (never a white flash), until the app's own state takes over.
 */
const notReady = () =>
  new Response(
    '<!doctype html><html style="background:#09090b"><title></title></html>',
    {
      status: 404,
      headers: { ...DOCUMENT_HEADERS, 'Cache-Control': 'no-store' },
    },
  )

/**
 * GET /api/site-doc/:lookup[?page=<slug>] — a finished site page's preview
 * document, at a URL the page route derives from its own URL (see
 * `siteDocumentUrl`). The frame is in the route's first HTML chunk, so this
 * one Convex read runs in parallel with the app's JS instead of in front of
 * the page — and its page request already started that read (see
 * `prefetchSiteDocument`). Built exactly like the browser's first build of
 * the same page (same bridge id, no restored storage), so the browser adopts
 * it.
 *
 * Reads anonymously: a private site answers 404 here and its owner's browser
 * builds the document itself, as before. Revalidated on every load (ETag),
 * so an edited site is never served stale.
 */
export const Route = createFileRoute('/api/site-doc/$lookup')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const page = new URL(request.url).searchParams.get('page') || null
        // The dashboard's preview carries the in-frame health bridge;
        // published customer sites never do.
        const dashboard = !isCustomerSiteRequest(request)
        const document = await getSiteDocument(
          params.lookup,
          page,
          dashboard,
          // Session replay inside the owner's preview (recorded hosts only).
          dashboard ? previewRecorderForRequest(request) : null,
        )
        if (!document.ready) return notReady()
        const headers = {
          ...DOCUMENT_HEADERS,
          'Cache-Control': 'private, no-cache',
          ETag: document.etag,
          'Server-Timing': document.serverTiming,
        }
        if (request.headers.get('if-none-match') === document.etag) {
          return new Response(null, { status: 304, headers })
        }
        return new Response(document.html, { status: 200, headers })
      },
    },
  },
})
