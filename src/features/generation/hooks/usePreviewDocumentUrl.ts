import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'

import {
  emptyPreviewStorage,
  previewDocumentQueryKey,
  type PreviewDocumentInput,
} from '@/features/generation/lib/preview-document-query'

/** Attempts per document: the first POST plus retries for transient failures. */
const MAX_ATTEMPTS = 3
const RETRY_DELAY_MS = 1_000
/**
 * Registered documents are content-addressed and durable server-side (kept
 * 30 days after last use), so a cached URL stays valid: keep unused entries
 * long enough that revisiting a page, language or edit never re-uploads it.
 */
const PREVIEW_DOC_GC_MS = 30 * 60_000

/**
 * The document gzipped for upload (~3x fewer bytes on the user's uplink,
 * which is usually the slow direction), or the plain text where the browser
 * lacks `CompressionStream`.
 */
const uploadBody = async (
  html: string,
): Promise<{ body: BodyInit; headers: Record<string, string> }> => {
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
  }
  if (typeof CompressionStream === 'undefined') return { body: html, headers }
  try {
    const gzipped = await new Response(
      new Blob([html]).stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer()
    return {
      body: gzipped,
      headers: { ...headers, 'Content-Encoding': 'gzip' },
    }
  } catch {
    return { body: html, headers }
  }
}

export type PreviewDocumentState = {
  url: string | null
  /** Registration gave up — render an error, not "Generating preview…". */
  failed: boolean
  retry: () => void
}

class PreviewDocumentError extends Error {
  constructor(readonly transient: boolean) {
    super('Preview document registration failed')
  }
}

/** 429 and 5xx (and network errors) are worth retrying; other 4xx are not. */
const isTransientStatus = (status: number) => status === 429 || status >= 500

const registerPreviewDocument = async (html: string): Promise<string> => {
  let res: Response
  try {
    const { body, headers } = await uploadBody(html)
    res = await fetch('/api/preview-doc', { method: 'POST', body, headers })
  } catch {
    throw new PreviewDocumentError(true)
  }
  if (!res.ok) throw new PreviewDocumentError(isTransientStatus(res.status))
  const body = (await res.json()) as { url?: unknown }
  if (typeof body.url !== 'string') throw new PreviewDocumentError(false)
  return body.url
}

/**
 * Resolves the HTTP URL of a fully-transformed preview document for the
 * sandboxed iframe (sandboxed data:/blob: documents paint blank on Chrome
 * 153+, so the iframe loads the doc back from /api/preview-doc; the response
 * CSP `sandbox` directive restores the opaque origin).
 *
 * A TanStack query keyed on the document's *inputs*: on a server render the
 * generate route loader registers the document and seeds this key, so the
 * iframe `src` is in the SSR HTML and the browser reuses it without building
 * or POSTing anything. On a cache miss the query builds the document and
 * registers it. While a new document registers, the previous URL stays in
 * `url` so the consumer keeps the old frame on screen and swaps seamlessly;
 * on the first (hydrating) render that "previous" URL is the server's, which
 * keeps the markup identical even when this tab restores saved storage.
 *
 * Failures end in `failed: true` (not "Generating preview…", see #310).
 *
 * `serverDocumentUrl` is where the server serves this frame's document with
 * no restored storage (see `siteDocumentUrl`): the frame shows it before the
 * source reaches the browser, and the browser adopts it for the first source
 * it gets (the one that document was built from) instead of registering the
 * same document again. Any later source (a subpage, an edit, a translation)
 * registers its own document as usual.
 */
export const usePreviewDocumentUrl = (
  input: PreviewDocumentInput | null,
  buildHtml: (input: PreviewDocumentInput) => string,
  serverDocumentUrl: string | null = null,
): PreviewDocumentState => {
  const queryClient = useQueryClient()
  const queryKey = useMemo(
    () => (input ? previewDocumentQueryKey(input) : null),
    [input],
  )
  const serverRenderKey = useMemo(
    () =>
      input
        ? previewDocumentQueryKey({
            ...input,
            storage: emptyPreviewStorage(input.bridgeId),
          })
        : null,
    [input],
  )
  const serverRenderHash = serverRenderKey
    ? JSON.stringify(serverRenderKey)
    : null
  const [adoptedHash, setAdoptedHash] = useState<string | null>(null)
  if (serverDocumentUrl && serverRenderHash && adoptedHash === null) {
    setAdoptedHash(serverRenderHash)
  }
  const adoptsServerDocument =
    serverDocumentUrl !== null &&
    serverRenderHash !== null &&
    serverRenderHash === (adoptedHash ?? serverRenderHash)

  const query = useQuery({
    queryKey: queryKey ?? ['preview-doc', 'none'],
    enabled: input !== null,
    // No abort signal on purpose: registration is idempotent and cheap, and
    // an unconsumed signal lets an in-flight request survive the preview's
    // remount (its `key` changes as the session resolves) so the remounted
    // observer reuses it instead of POSTing the same document again.
    queryFn: () => {
      if (!input) throw new PreviewDocumentError(false)
      const isServerRender =
        queryKey !== null &&
        serverRenderKey !== null &&
        queryKey.every((part, index) => part === serverRenderKey[index])
      if (adoptsServerDocument && serverDocumentUrl && isServerRender) {
        return serverDocumentUrl
      }
      return registerPreviewDocument(buildHtml(input))
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: PREVIEW_DOC_GC_MS,
    retry: (failureCount, error) =>
      error instanceof PreviewDocumentError &&
      error.transient &&
      failureCount < MAX_ATTEMPTS - 1,
    retryDelay: (failureCount) => RETRY_DELAY_MS * (failureCount + 1),
    placeholderData: (previous) =>
      previous ??
      (serverRenderKey
        ? queryClient.getQueryData<string>(serverRenderKey)
        : undefined) ??
      (adoptsServerDocument ? (serverDocumentUrl ?? undefined) : undefined),
  })

  const { refetch } = query
  const retry = useCallback(() => void refetch(), [refetch])

  return {
    url: input ? (query.data ?? null) : serverDocumentUrl,
    failed: input !== null && query.isError,
    retry,
  }
}
