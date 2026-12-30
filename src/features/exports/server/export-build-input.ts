/**
 * Export build input (from `getOwnedExportBuildInputByLookup`) -> stable
 * export input, for every server-side export/deploy target.
 *
 * Every page goes through `prepareSessionRender` — the one function that bakes
 * edits, translations, logo, and theme. Edits carry no page key and target
 * home only (the dashboard applies persisted edits to home only too);
 * translations, logo, and theme apply to every page.
 */

import type { ExportTarget } from '../services/export-types'
import type {
  BrandLogoSelection,
  StableExportInput,
} from '../services/stable-artifact-contract'
import {
  prepareSessionRender,
  type SessionEdit,
} from '@/shared/prepare-session-render'
import type { CachedSourceTranslation } from '../../../../convex/lib/session/session_translation_cache_helpers'

export type ExportBuildInputPage = {
  route: string
  source: string
}

export type ExportBuildInputPayload = {
  sessionId: string
  target: ExportTarget
  source: string
  html?: string
  pages?: ExportBuildInputPage[]
  edits?: SessionEdit[]
  translations?: CachedSourceTranslation[]
  siteSpecJson?: string
  compositionSpecJson?: string
  themeName?: string
  isDark?: boolean
  locale?: string
  includeBadge?: boolean
  selectedBrandLogo?: BrandLogoSelection | null
  prompt?: string
  buildDurationMs?: number
}

const EXPORT_TARGETS = new Set<string>([
  'html',
  'react',
  'next',
  'lakebed',
  'convex',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const isOptionalString = (value: unknown) =>
  value === undefined || typeof value === 'string'

const isSessionEdit = (value: unknown): value is SessionEdit =>
  isRecord(value) &&
  typeof value.editType === 'string' &&
  isOptionalString(value.beforeText) &&
  isOptionalString(value.afterText) &&
  (value.occurrenceIndex === undefined ||
    typeof value.occurrenceIndex === 'number') &&
  isOptionalString(value.locale) &&
  isOptionalString(value.canonicalSourceText) &&
  (value.materializedInSource === undefined ||
    typeof value.materializedInSource === 'boolean')

const isCachedTranslation = (
  value: unknown,
): value is CachedSourceTranslation =>
  isRecord(value) &&
  typeof value.sourceText === 'string' &&
  typeof value.translation === 'string'

const isExportBuildInputPage = (
  value: unknown,
): value is ExportBuildInputPage =>
  isRecord(value) &&
  typeof value.route === 'string' &&
  typeof value.source === 'string'

export function isExportBuildInputPayload(
  value: unknown,
): value is ExportBuildInputPayload {
  return (
    isRecord(value) &&
    typeof value.sessionId === 'string' &&
    typeof value.target === 'string' &&
    EXPORT_TARGETS.has(value.target) &&
    (typeof value.source === 'string' || typeof value.html === 'string') &&
    (value.source === undefined || typeof value.source === 'string') &&
    (value.html === undefined || typeof value.html === 'string') &&
    (value.pages === undefined ||
      (Array.isArray(value.pages) &&
        value.pages.every(isExportBuildInputPage))) &&
    (value.edits === undefined ||
      (Array.isArray(value.edits) && value.edits.every(isSessionEdit))) &&
    (value.translations === undefined ||
      (Array.isArray(value.translations) &&
        value.translations.every(isCachedTranslation))) &&
    (value.siteSpecJson === undefined ||
      typeof value.siteSpecJson === 'string') &&
    (value.compositionSpecJson === undefined ||
      typeof value.compositionSpecJson === 'string') &&
    (value.themeName === undefined || typeof value.themeName === 'string') &&
    (value.isDark === undefined || typeof value.isDark === 'boolean') &&
    (value.locale === undefined || typeof value.locale === 'string') &&
    (value.includeBadge === undefined ||
      typeof value.includeBadge === 'boolean') &&
    (value.selectedBrandLogo === undefined ||
      value.selectedBrandLogo === null ||
      isRecord(value.selectedBrandLogo)) &&
    (value.prompt === undefined || typeof value.prompt === 'string')
  )
}

/** Prepare home and every subpage, and assemble the stable export input. */
export function stableExportInputFromBuildInput(
  buildInput: ExportBuildInputPayload,
  target: ExportTarget,
): StableExportInput {
  const { translations } = buildInput
  const prepare = (htmlSource: string, edits: SessionEdit[] | undefined) =>
    prepareSessionRender({
      htmlSource,
      edits,
      translations,
      selectedBrandLogo: buildInput.selectedBrandLogo ?? null,
      themeOverride: buildInput.themeName ?? null,
      siteSpecJson: buildInput.siteSpecJson,
      isDark: buildInput.isDark,
      prompt: buildInput.prompt,
    })

  const home = prepare(buildInput.source, buildInput.edits)
  const pages = (buildInput.pages ?? []).map((page) => ({
    route: page.route,
    html: prepare(page.source, undefined).htmlSource,
  }))

  return {
    artifact: {
      html: home.htmlSource,
      ...(pages.length === 0 ? {} : { pages }),
      generatedSource: buildInput.source,
      siteSpecJson: buildInput.siteSpecJson,
      compositionSpecJson: buildInput.compositionSpecJson,
    },
    sessionId: buildInput.sessionId,
    target,
    theme: {
      name: buildInput.themeName,
      isDark: home.isDark,
      locale: buildInput.locale,
    },
    localization: {
      locale: buildInput.locale?.trim().replaceAll('_', '-') || 'en',
      translations: translations ?? [],
    },
    selectedBrandLogo: buildInput.selectedBrandLogo,
    includeBadge: buildInput.includeBadge === true,
    prompt: buildInput.prompt,
    buildDurationMs: buildInput.buildDurationMs,
  }
}
