import type { PreviewDocumentBody } from '@/features/session/server/preview-document-store'
import { createLogger } from '@/lib/logger'
import { getRuntimeConvexUrl } from '@/shared/env/convex-runtime'

const logger = createLogger('preview-doc')

/**
 * Durable copy of preview documents, via the Convex HTTP actions in
 * `convex/preview_documents.ts`: one request per store or load, carrying the
 * brotli body the app serves — never re-encoded on the app host.
 */
const DURABLE_TIMEOUT_MS = 4000
const SECRET_HEADER = 'x-ship-fast-server-secret'
const DAY_MS = 24 * 60 * 60 * 1000
/** Recently-stored ids remembered (64-char keys: ~1.5 MB at the cap). */
const STORED_MEMO_MAX = 20_000

/** `https://<name>.convex.cloud` serves HTTP actions at `<name>.convex.site`. */
const endpoint = (): string | null => {
  try {
    const url = new URL(getRuntimeConvexUrl())
    if (!url.hostname.endsWith('.convex.cloud')) return null
    url.hostname = url.hostname.replace(/\.convex\.cloud$/, '.convex.site')
    url.pathname = '/preview-documents'
    return url.toString()
  } catch {
    return null
  }
}

const serverSecret = (): string | null => {
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET
  return typeof secret === 'string' && secret.length > 0 ? secret : null
}

/**
 * Ids this process stored (or saw stored) recently. Re-registering the same
 * document — every re-render of an unchanged preview — then costs no network
 * at all; the retention clock is refreshed at most daily.
 */
const storedAt = new Map<string, number>()
const markStored = (id: string) => {
  storedAt.delete(id)
  storedAt.set(id, Date.now())
  if (storedAt.size > STORED_MEMO_MAX) {
    const oldest = storedAt.keys().next().value
    if (oldest !== undefined) storedAt.delete(oldest)
  }
}

/** Writes in flight, so a read racing its own registration can wait for it. */
const pending = new Map<string, Promise<void>>()

/**
 * Stores a document's brotli body durably (once per content hash).
 * Fire-and-forget: the hot copy serves it meanwhile. Never throws.
 */
export const persistPreviewDocument = (
  id: string,
  body: PreviewDocumentBody,
): void => {
  const at = storedAt.get(id)
  if ((at !== undefined && Date.now() - at < DAY_MS) || pending.has(id)) return
  const base = endpoint()
  const secret = serverSecret()
  if (base === null || secret === null) {
    logger.warn('preview_doc_persist_skipped', {
      reason: base === null ? 'no convex.site endpoint' : 'no server secret',
    })
    return
  }
  const startedAt = Date.now()
  const write = fetch(`${base}?hash=${id}`, {
    method: 'POST',
    headers: {
      [SECRET_HEADER]: secret,
      'Content-Type': 'application/octet-stream',
    },
    body,
    signal: AbortSignal.timeout(DURABLE_TIMEOUT_MS),
  })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      markStored(id)
    })
    .catch((error: unknown) => {
      logger.warn('preview_doc_persist_failed', {
        docId: id,
        error: error instanceof Error ? error.message : String(error),
        ms: Date.now() - startedAt,
      })
    })
    .finally(() => pending.delete(id))
  pending.set(id, write)
}

/** The durable brotli body of a document, or null when it is not stored. */
export const loadPreviewDocument = async (
  id: string,
): Promise<PreviewDocumentBody | null> => {
  const base = endpoint()
  const secret = serverSecret()
  if (base === null || secret === null) return null
  await pending.get(id)
  const response = await fetch(`${base}?hash=${id}`, {
    headers: { [SECRET_HEADER]: secret },
    signal: AbortSignal.timeout(DURABLE_TIMEOUT_MS),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  markStored(id)
  return new Uint8Array(await response.arrayBuffer())
}
