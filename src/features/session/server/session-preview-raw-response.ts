import { api } from '../../../../convex/_generated/api'
import type { PublicGallerySession } from '../../../../convex/lib/session/session_gallery_helpers'
import { stripUnapprovedRemoteImageMedia } from '@/features/generation/server/generation-image-media'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { prepareSessionRender } from '@/shared/prepare-session-render'
import { buildHtmlAppHtml, resolveFormatContract } from '@/shared/html-shell'

/**
 * This document is generated from user-influenced input and served from the
 * app's own origin, so it is treated as untrusted.
 *
 * `sandbox allow-scripts` (deliberately WITHOUT `allow-same-origin`) drops the
 * document into a unique opaque origin: its inline scripts still run but they
 * cannot read `document.cookie`, touch the app's storage, or make credentialed
 * same-origin requests.
 */
/** Build the CSP for the raw preview. The document is sandboxed
 *  (`allow-scripts` WITHOUT `allow-same-origin`) so it gets an opaque
 *  origin — `'self'` won't match anything. The self-hosted Tailwind
 *  script is served from the app's own origin, so that origin must be
 *  listed explicitly in `script-src`. */
const buildRawPreviewCsp = (requestOrigin: string): string =>
  [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    // requestOrigin is listed so same-origin /api/* media rewrites
    // (rewriteImageUrls) keep working when the app is served over plain http
    // (dev). On https deployments `https:` already covers the origin.
    `img-src data: blob: https:${requestOrigin ? ` ${requestOrigin}` : ''}`,
    // Retrieved stock video is currently supplied by this exact Pexels CDN.
    'media-src https://videos.pexels.com',
    'font-src data: https:',
    "style-src 'unsafe-inline' https:",
    `script-src 'unsafe-inline' https://esm.sh ${requestOrigin} https://unpkg.com https://shooauth.com https://cdn.jsdelivr.net https://shoo.dev`,
    "object-src 'none'",
    'sandbox allow-scripts allow-popups',
  ].join('; ')

const buildRawPreviewSecurityHeaders = (
  requestOrigin: string,
): Record<string, string> => ({
  'Content-Security-Policy': buildRawPreviewCsp(requestOrigin),
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Robots-Tag': 'noindex',
})

/** Error bodies must carry the same headers — a 404 is still attacker-reachable. */
const errorResponse = (
  body: string,
  status: number,
  requestOrigin: string,
): Response =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildRawPreviewSecurityHeaders(requestOrigin),
    },
  })

/**
 * The gallery always appends `?v=<updatedAt>` to the preview-raw URL. That
 * versioned URL is immutable per version — the document for a given
 * `(sessionId, updatedAt)` pair never changes — so it can be cached
 * aggressively (1 year, `immutable`) by every layer (browser, CDN, shared
 * caches). The unversioned URL (no `?v=`) is only hit when a session has no
 * valid `updatedAt`; its content can change between edits, so it stays on a
 * short max-age.
 */
const VERSIONED_PREVIEW_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const UNVERSIONED_PREVIEW_CACHE_CONTROL = 'public, max-age=60'

const cacheControlForVersion = (cacheVersion: string | null): string =>
  cacheVersion === null
    ? UNVERSIONED_PREVIEW_CACHE_CONTROL
    : VERSIONED_PREVIEW_CACHE_CONTROL

const normalizeCacheVersion = (value: string | null | undefined) => {
  const normalized = value?.trim()
  if (!normalized) return null
  return /^[A-Za-z0-9._~-]{1,80}$/.test(normalized) ? normalized : null
}

/**
 * Serve a public session's preview as a standalone HTML document.
 * Used as the screenshot target for gallery thumbnail capture.
 *
 * When `cacheVersion` (the `?v=<updatedAt>` query value) is present, the
 * response is marked immutable and cached for a year — the versioned URL
 * never serves stale content because a new edit mints a new version.
 */
export async function createSessionPreviewRawResponse(
  sessionId: string,
  cacheVersion?: string | null,
  requestOrigin?: string,
): Promise<Response> {
  const normalizedCacheVersion = normalizeCacheVersion(cacheVersion)
  const origin = requestOrigin ?? ''
  try {
    const client = createRuntimeConvexHttpClient()
    const session: PublicGallerySession | null = await client.query(
      api.sessions.getPublicGallerySession,
      { sessionId },
    )

    if (session === null) {
      return errorResponse('Preview not found or not public', 404, origin)
    }

    const source =
      session.moduleSource ?? session.generatedSource ?? session.html
    if (source === null || source.trim().length === 0) {
      return errorResponse('Preview not found or not public', 404, origin)
    }

    // Strip before baking the render: stored HTML from before the media
    // provider policy can reference memorized remote image hosts that client
    // blockers reject, and later steps (logo bake, edits) must paint over
    // sanitized ground, not re-introduce or depend on stripped tags.
    const sanitizedSource = stripUnapprovedRemoteImageMedia(source)

    // Prepare the session render data — ONE function bakes edits,
    // translations, and logo into the source.
    const prepared = prepareSessionRender({
      htmlSource: sanitizedSource,
      edits: session.edits ?? undefined,
      translations: session.translations ?? undefined,
      selectedBrandLogo: session.selectedBrandLogo,
      themeOverride: session.themeOverride,
      siteSpecJson: session.siteSpecJson,
      isDark: session.themeMode !== 'light',
      prompt: session.prompt,
    })

    const html = buildHtmlAppHtml({
      source: prepared.htmlSource,
      themeStyles: prepared.themeStyles,
      isDark: prepared.isDark,
      assetBaseUrl: origin || undefined,
      includeThemeListener: false,
      formatContract: resolveFormatContract(session.compositionSpecJson),
      title: prepared.projectName,
    })

    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': cacheControlForVersion(normalizedCacheVersion),
        Vary: 'Accept-Encoding',
        ...buildRawPreviewSecurityHeaders(origin),
      },
    })
  } catch {
    return errorResponse('Preview temporarily unavailable', 503, origin)
  }
}
