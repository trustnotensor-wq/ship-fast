import type { GeneratedStorageRuntimeOptions } from '@/shared/generated-storage-runtime'
import type { PreviewRecorder } from '@/features/generation/lib/preview-recorder-runtime'

/**
 * Everything the standalone preview document is built from. The build
 * (`buildPreviewDocumentHtml`) is deterministic in these inputs, so the cache
 * key below can be derived from them instead of from the (much larger, and
 * expensive to produce) built document.
 */
export type PreviewDocumentInput = {
  /** Model source after logo baking + Tailwind CDN rewrite. */
  previewSource: string
  bridgeId: string
  storage: GeneratedStorageRuntimeOptions
  /**
   * Dashboard previews carry the in-frame health bridge
   * (`preview-health-runtime.ts`); published sites never do.
   */
  reportHealth?: boolean
  /** Dashboard previews on recorded hosts: session replay inside the frame. */
  recorder?: PreviewRecorder | null
}

/**
 * Bridge id for a session's main dashboard preview frame. Deterministic (not
 * `useId()`) so the route loader can build the exact same document on the
 * server. The id only scopes postMessage traffic between the dashboard and its
 * own frame — it is not a secret: the generated page can read it anyway.
 */
export const previewBridgeIdFor = (sessionId: string): string =>
  `sf-preview-${sessionId}`

/** The storage seed a server render produces: nothing restored yet. */
export const emptyPreviewStorage = (
  bridgeId: string,
): GeneratedStorageRuntimeOptions => ({
  bridgeId,
  localStorage: {},
  sessionStorage: {},
})

/**
 * cyrb53 — a fast, well-distributed 53-bit string hash. Used only to build a
 * client-side cache key (collisions would show a stale preview, never cross a
 * security boundary: the document id itself is a server-issued random UUID).
 */
export const cyrb53 = (value: string): string => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}.${value.length}`
}

export const previewDocumentQueryKey = (input: PreviewDocumentInput) =>
  [
    'preview-doc',
    input.bridgeId,
    cyrb53(input.previewSource),
    cyrb53(JSON.stringify(input.storage)),
    input.reportHealth === true,
    input.recorder
      ? `${input.recorder.appId}@${input.recorder.parentOrigin}`
      : '',
  ] as const

/**
 * Where the server serves a finished site page's preview document, derived
 * from the page URL alone (`lookup` = session id or deployment slug, `page`
 * = subpage slug, `null` = home). A route can put it in its very first HTML
 * so the frame starts loading before any data reaches the browser; see
 * `/api/site-doc`. The document is the one this frame would build with no
 * restored storage, so the browser adopts it instead of registering its own.
 */
export const siteDocumentUrl = (lookup: string, page: string | null): string =>
  `/api/site-doc/${encodeURIComponent(lookup)}${
    page ? `?page=${encodeURIComponent(page)}` : ''
  }`
