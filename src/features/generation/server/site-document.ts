import { api } from '@/../convex/_generated/api'
import {
  buildPreviewDocument,
  isStandaloneHtmlDocument,
  toPreviewSource,
} from '@/features/generation/components/GeneratedModulePreview'
import {
  cyrb53,
  emptyPreviewStorage,
  previewBridgeIdFor,
} from '@/features/generation/lib/preview-document-query'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { injectPrecompiledTailwind } from '@/features/generation/server/site-css/inject-precompiled-tailwind'
import type { PreviewRecorder } from '@/features/generation/lib/preview-recorder-runtime'

export type SiteDocument =
  | { ready: true; html: string; etag: string; serverTiming: string }
  | { ready: false }

/**
 * Reads a finished site page and builds its preview document exactly like the
 * browser's first build of it (same bridge id, no restored storage). `page`
 * is the subpage slug, `null` for home.
 */
const loadSiteDocument = async (
  lookup: string,
  page: string | null,
  reportHealth: boolean,
  recorder: PreviewRecorder | null,
): Promise<SiteDocument> => {
  const startedAt = performance.now()
  let site: {
    logoSrc: string | null
    source: string
    // Stored by Convex's compile action; `null` until it ran (a miss).
    siteCss: { css: string | null } | null
  } | null
  try {
    site = await createRuntimeConvexHttpClient().query(
      api.sessions.getSiteDocumentSource,
      { lookup, moduleKey: page || 'home' },
    )
  } catch {
    return { ready: false }
  }
  if (site === null) return { ready: false }
  const readAt = performance.now()

  const bridgeId = previewBridgeIdFor(lookup)
  const input = {
    previewSource: toPreviewSource(site.source, site.logoSrc),
    bridgeId,
    storage: emptyPreviewStorage(bridgeId),
    // Exactly what the dashboard's first client build uses (see
    // `PreviewDocumentInput.reportHealth`), so it adopts this document.
    ...(reportHealth ? { reportHealth: true } : {}),
    ...(recorder ? { recorder } : {}),
  }
  if (!isStandaloneHtmlDocument(input.previewSource)) return { ready: false }
  // The page's Tailwind CSS, compiled ahead of time by Convex (scheduled when
  // the source was written) and read with the source, so the frame paints
  // styled the moment it arrives. This server never compiles and never waits
  // for a compile: a miss (not compiled yet, or unsupported) serves the Play
  // CDN + paint-gate document at once.
  const css = site.siteCss?.css ?? null
  const html = buildPreviewDocument(
    input,
    css === null ? null : (doc) => injectPrecompiledTailwind(doc, css),
  )
  const builtAt = performance.now()
  return {
    ready: true,
    html,
    // Hash of the built document: changes with the source, the logo, or a
    // deploy that changes how documents are built.
    etag: `"${cyrb53(html)}"`,
    // Where a slow document's time went: the Convex read and the build, and
    // whether the stored CSS was served (`css;desc="stored"`) or not.
    serverTiming: `convex;dur=${(readAt - startedAt).toFixed(1)}, css;desc="${css === null ? 'none' : 'stored'}", build;dur=${(builtAt - readAt).toFixed(1)}`,
  }
}

/**
 * Reads started by a page request, waiting for that page's own document
 * request (which the browser sends a few hundred ms later, once it parses
 * the frame). Each entry is taken once and expires quickly: this overlaps the
 * read with the page load for every visitor — it is not a shared cache.
 */
const PREFETCH_TTL_MS = 15_000
const PREFETCH_MAX_ENTRIES = 200
const prefetched = new Map<
  string,
  { document: Promise<SiteDocument>; expiresAt: number }
>()

const prefetchKey = (
  lookup: string,
  page: string | null,
  reportHealth: boolean,
  recorder: PreviewRecorder | null,
) =>
  `${lookup}\n${page ?? ''}\n${reportHealth ? 'health' : ''}\n${recorder?.parentOrigin ?? ''}`

/** Start reading a page's document while its HTML is being served. */
export const startSiteDocumentRead = (
  lookup: string,
  page: string | null,
  reportHealth: boolean,
  recorder: PreviewRecorder | null,
): void => {
  const now = Date.now()
  for (const [key, entry] of prefetched) {
    if (entry.expiresAt > now && prefetched.size < PREFETCH_MAX_ENTRIES) {
      break
    }
    prefetched.delete(key)
  }
  const document = loadSiteDocument(lookup, page, reportHealth, recorder)
  // Never an unhandled rejection if nobody comes to take it.
  document.catch(() => undefined)
  prefetched.set(prefetchKey(lookup, page, reportHealth, recorder), {
    document,
    expiresAt: now + PREFETCH_TTL_MS,
  })
}

/** The page's document: the read its page request started, else a new one. */
export const getSiteDocument = (
  lookup: string,
  page: string | null,
  reportHealth: boolean,
  recorder: PreviewRecorder | null,
): Promise<SiteDocument> => {
  const key = prefetchKey(lookup, page, reportHealth, recorder)
  const entry = prefetched.get(key)
  prefetched.delete(key)
  if (entry && entry.expiresAt > Date.now()) return entry.document
  return loadSiteDocument(lookup, page, reportHealth, recorder)
}
