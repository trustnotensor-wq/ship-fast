import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { brotliCompressSync, brotliDecompress, constants } from 'node:zlib'

const brotliDecompressAsync = promisify(brotliDecompress)

/**
 * Hot copy of fully-transformed preview documents, in front of the durable
 * Convex store (`durable-preview-documents.ts`).
 *
 * The dashboard preview used to load its iframe from a `data:` URL so the
 * generated document ran in an opaque origin without inheriting the app's
 * CSP. Chrome 153 stopped rendering opaque-origin documents inside sandboxed
 * iframes (data: AND blob: both paint blank), so the client now POSTs the
 * transformed HTML here and loads it back over HTTP — same document, real
 * transport, and the response CSP `sandbox` directive re-establishes the
 * opaque origin the iframe sandbox attribute used to provide on its own.
 *
 * A document's id is the sha256 of its HTML: the same document always has
 * the same address, so the durable copy answers when this process no longer
 * holds it (deploy, restart, expiry, a browser restoring an old frame URL).
 *
 * Kept as brotli bytes, compressed ONCE per document: ~3.4x less memory than
 * the HTML string, and every response ships these bytes as-is, so no
 * per-request compression runs on the app host. Quality 5 measured on a
 * real 112 KB generated page: 2.1 ms once, 33 KB (gzip-6 34 KB, 2 ms on
 * every request; q11 saves 3 KB more for 100 ms of CPU).
 */
/** Long: memory is bounded by `HOT_MAX_BYTES`, and a hit avoids Convex. */
const HOT_TTL_MS = 24 * 60 * 60 * 1000
/** Total compressed bytes held; oldest documents are dropped beyond it. */
const HOT_MAX_BYTES = 16 * 1024 * 1024
export const PREVIEW_DOC_MAX_BYTES = 2_000_000
const BROTLI_QUALITY = 5

/** Encoded bytes, typed as a fetch/Response body (no per-response copy). */
export type PreviewDocumentBody = Uint8Array<ArrayBuffer>

type HotDocument = { body: PreviewDocumentBody; expiresAt: number }

const documents = new Map<string, HotDocument>()
let heldBytes = 0

const drop = (id: string, doc: HotDocument) => {
  documents.delete(id)
  heldBytes -= doc.body.length
}

const sweep = () => {
  const now = Date.now()
  for (const [id, doc] of documents) {
    if (doc.expiresAt <= now) drop(id, doc)
  }
  // LRU eviction — Map iterates in insertion order, oldest first.
  for (const [id, doc] of documents) {
    if (heldBytes <= HOT_MAX_BYTES) break
    drop(id, doc)
  }
}

/** The document's address: lowercase hex sha256 of its HTML. */
export const previewDocumentId = (html: Buffer): string =>
  createHash('sha256').update(html).digest('hex')

export const isPreviewDocumentId = (id: string): boolean =>
  /^[0-9a-f]{64}$/.test(id)

export const compressPreviewDocument = (html: Buffer): PreviewDocumentBody =>
  // One copy per document into a plain ArrayBuffer-backed body.
  new Uint8Array(
    brotliCompressSync(html, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_SIZE_HINT]: html.length,
      },
    }),
  )

/**
 * For the rare client that does not accept brotli. Async: decoding runs on
 * the libuv pool, never on the event loop serving other requests.
 */
export const decompressPreviewDocument = async (
  body: PreviewDocumentBody,
): Promise<PreviewDocumentBody> =>
  new Uint8Array(
    await brotliDecompressAsync(body, {
      maxOutputLength: PREVIEW_DOC_MAX_BYTES,
    }),
  )

/** Keeps a document's brotli body hot (re-inserted, so it counts as recent). */
export const rememberPreviewDocument = (
  id: string,
  body: PreviewDocumentBody,
): void => {
  const previous = documents.get(id)
  if (previous) drop(id, previous)
  documents.set(id, { body, expiresAt: Date.now() + HOT_TTL_MS })
  heldBytes += body.length
  sweep()
}

/** The hot brotli body of a document, or null. */
export const getHotPreviewDocument = (
  id: string,
): PreviewDocumentBody | null => {
  const doc = documents.get(id)
  if (doc === undefined) return null
  if (doc.expiresAt <= Date.now()) {
    drop(id, doc)
    return null
  }
  return doc.body
}

/** Documents currently held by this process (diagnostics). */
export const previewDocumentCount = (): number => documents.size
