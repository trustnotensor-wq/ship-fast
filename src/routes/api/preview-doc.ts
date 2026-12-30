import { gunzipSync } from 'node:zlib'

import { createFileRoute } from '@tanstack/react-router'

import { previewDocHits, rateLimitByIp } from '@/lib/rate-limit'
import { persistPreviewDocument } from '@/features/session/server/durable-preview-documents'
import {
  compressPreviewDocument,
  getHotPreviewDocument,
  PREVIEW_DOC_MAX_BYTES,
  previewDocumentId,
  rememberPreviewDocument,
} from '@/features/session/server/preview-document-store'
import { isAllowedAppOrigin, isSameOriginRequest } from '@/shared/http/cors'

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })

/**
 * POST /api/preview-doc — registers a fully-transformed preview document and
 * returns its URL. The dashboard iframe then loads it over HTTP (sandboxed
 * data:/blob: documents render blank on Chrome 153+).
 *
 * The address is the document's sha256, so it stays valid: the hot copy in
 * this process answers at once and a durable copy (written in the
 * background, once per distinct document) answers after a deploy, restart or
 * browser restore. The stored doc is arbitrary HTML reachable on our origin,
 * so it is served only into frames, with a `sandbox` CSP (opaque origin — no
 * cookies/storage) and `frame-ancestors 'self'`. Size-capped and rate-limited
 * per IP to bound storage churn; unused documents are deleted after 30 days.
 */
/**
 * The request's HTML bytes. The dashboard gzips the body (`Content-Encoding:
 * gzip`, ~3x fewer bytes on the user's uplink); decompression is capped at
 * the document limit, so a small body cannot expand into a large one.
 */
async function readDocument(
  request: Request,
): Promise<Buffer | 'too-large' | null> {
  // Refuse before buffering when the declared size is already over.
  if (Number(request.headers.get('content-length')) > PREVIEW_DOC_MAX_BYTES) {
    return 'too-large'
  }
  const raw = Buffer.from(await request.arrayBuffer())
  const encoding = request.headers.get('content-encoding')?.trim().toLowerCase()
  if (!encoding || encoding === 'identity') {
    return raw.length > PREVIEW_DOC_MAX_BYTES ? 'too-large' : raw
  }
  if (encoding !== 'gzip') return null
  try {
    return gunzipSync(raw, { maxOutputLength: PREVIEW_DOC_MAX_BYTES })
  } catch (error) {
    return error instanceof RangeError ? 'too-large' : null
  }
}

async function createPreviewDocument(request: Request) {
  // Published sites call this from their own subdomain, which is never in
  // the configured app-origin list; rejecting them left every deployed site
  // stuck on "Generating preview…" (#310). Same-origin is the boundary here.
  if (
    request.headers.has('origin') &&
    !isAllowedAppOrigin(request) &&
    !isSameOriginRequest(request)
  ) {
    return json({ error: 'Origin is not allowed.' }, { status: 403 })
  }
  const limited = rateLimitByIp(request, previewDocHits, 600)
  if (limited) return limited

  const html = await readDocument(request)
  if (html === 'too-large') {
    return json({ error: 'Document is too large.' }, { status: 413 })
  }
  if (html === null || html.length === 0) {
    return json({ error: 'Empty document.' }, { status: 400 })
  }

  const id = previewDocumentId(html)
  // Re-registering a document this process already holds (an unchanged
  // preview re-rendering) costs a hash and a map lookup — nothing else.
  const body = getHotPreviewDocument(id) ?? compressPreviewDocument(html)
  rememberPreviewDocument(id, body)
  persistPreviewDocument(id, body)
  return json({ url: `/api/preview-doc/${id}` })
}

export const Route = createFileRoute('/api/preview-doc')({
  server: {
    handlers: {
      POST: async ({ request }) => createPreviewDocument(request),
    },
  },
})
