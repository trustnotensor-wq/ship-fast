import { injectShipFastBadge } from './html-export-builder'
import type { BuiltExport } from './export-types'
import type { StableExportInput } from './stable-artifact-contract'
import { rewriteTailwindCdn } from '@/shared/html-shell'

/** Ship Fast server base URL for rewriting relative /api/ image URLs. */
const SHIP_FAST_BASE_URL =
  process.env.VITE_PUBLIC_URL ||
  process.env.PUBLIC_URL ||
  process.env.SHIP_FAST_URL ||
  'https://ship-fast.ai'

/** Rewrite relative /api/ image URLs to absolute so the exported file
 *  can resolve images when opened outside the Ship Fast origin. */
function rewriteRelativeImageUrls(html: string, baseUrl: string): string {
  const base = baseUrl.replace(/\/$/, '')
  return html
    .replace(/src="\/api\//g, `src="${base}/api/`)
    .replace(/src='\/api\//g, `src='${base}/api/`)
}

/**
 * Build a portable HTML document from the session's rendered HTML.
 *
 * The input `artifact.html` is the complete, self-contained HTML document
 * produced by the engine. Theme vars, locale/dir, translations, edits, and
 * logo are already baked in at generation time (or by `prepareSessionRender`).
 * This function serves it verbatim — only rewriting relative image URLs to
 * absolute and injecting the export badge for free users.
 */
export const buildStableHtmlExport = async (
  input: StableExportInput,
): Promise<BuiltExport> => {
  const html = input.artifact.html ?? ''

  // Resolve project name from siteSpecJson or fall back to session ID
  let projectName: string | undefined
  if (input.artifact.siteSpecJson) {
    try {
      const parsed = JSON.parse(input.artifact.siteSpecJson) as {
        projectName?: string
        brand?: string
      }
      projectName = parsed.projectName ?? parsed.brand
    } catch {
      // ignore parse errors
    }
  }
  projectName = projectName || input.prompt || input.sessionId

  const slug =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'website'

  // Rewrite relative /api/ image URLs to absolute so the exported file
  // can resolve images when opened outside the Ship Fast origin.
  const absoluteHtml = rewriteRelativeImageUrls(html, SHIP_FAST_BASE_URL)
  // Replace the Tailwind Play CDN with the self-hosted browser engine so
  // exported HTML doesn't hit cdn.tailwindcss.com (production warning + dependency on a third-party CDN).
  const tailwindRewritten = rewriteTailwindCdn(
    absoluteHtml,
    `${SHIP_FAST_BASE_URL.replace(/\/$/, '')}/scripts/tailwind-browser.js`,
  )

  // Inject the "Built with Ship Fast" badge for free users
  let finalHtml = tailwindRewritten
  if (input.includeBadge) {
    finalHtml = injectShipFastBadge(finalHtml, input.buildDurationMs)
  }

  return {
    body: finalHtml,
    contentType: 'text/html; charset=utf-8',
    filename: `${slug}.html`,
    fileCount: 1,
  }
}

export const isUsableStableHtml = (html: string): boolean => {
  const trimmed = html.trim()
  return Boolean(trimmed)
}
