import type { Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import {
  HOME_MODULE_KEY,
  moduleKeyToRoute,
} from '@ship-fast/engine/site-model.js'
import { isUnsafePublicPreviewHtml } from '../preview_html_safety'
import { listSessionPageModules } from '../session/session_site_page_edit_helpers'
import {
  loadCachedTranslationsForSource,
  type CachedSourceTranslation,
} from '../session/session_translation_cache_helpers'
import { isHtmlDocumentSource } from './export_source.ts'

/** A non-home page of a generated site, as export/deploy inputs carry it. */
export type ExportSitePage = {
  /** Canonical route (`/about`, `/services/web`). */
  route: string
  /** Raw page source — a complete HTML document. */
  source: string
}

/**
 * Every exportable non-home page of a session (one `generatedModules` row per
 * page, `status: 'succeeded'`), sorted by route. Home keeps its own source
 * resolution (`resolveExportGeneratedSource`). A page whose source is not a
 * complete HTML document, or is a renderer-error/handoff placeholder, cannot
 * be shipped as a page and is left out.
 */
export async function loadExportSubpages(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
): Promise<ExportSitePage[]> {
  const modules = await listSessionPageModules(ctx, sessionId)
  return modules
    .filter(
      (module) =>
        module.moduleKey !== HOME_MODULE_KEY &&
        isHtmlDocumentSource(module.source) &&
        !isUnsafePublicPreviewHtml(module.source),
    )
    .map((module) => ({
      route: moduleKeyToRoute(module.moduleKey),
      source: module.source,
    }))
    .sort((left, right) => left.route.localeCompare(right.route))
}

/**
 * Cached translations for the whole site: home's (edited) source plus every
 * subpage, deduped by source text with home winning. Translations apply by
 * exact text match, so one site-wide list is safe to apply to every page.
 */
export async function loadSiteTranslations(
  ctx: Pick<QueryCtx, 'db'>,
  locale: string | undefined,
  homeSource: string,
  subpages: readonly ExportSitePage[],
  sessionId: Id<'sessions'>,
): Promise<CachedSourceTranslation[]> {
  const home = await loadCachedTranslationsForSource(
    ctx,
    locale,
    homeSource,
    sessionId,
  )
  if (subpages.length === 0) return home
  const subpageTranslations = await loadCachedTranslationsForSource(
    ctx,
    locale,
    subpages.map((page) => page.source).join('\n'),
    sessionId,
  )
  const seen = new Set(home.map((entry) => entry.sourceText))
  return [
    ...home,
    ...subpageTranslations.filter((entry) => !seen.has(entry.sourceText)),
  ]
}
