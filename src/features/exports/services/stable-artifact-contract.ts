/**
 * Stable Engine→Artifact Contract
 *
 * This contract defines the stable interface between the engine and exports/deployments.
 * The engine produces artifacts in this format, and exports/deployments consume them.
 * This decouples exports/deployments from engine internals (modules, intermediate artifacts).
 *
 * When the engine changes its internal implementation, it must continue to produce
 * artifacts that conform to this contract. Exports and deployments should only depend
 * on this contract, not on engine internals.
 */

import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'

/**
 * Stable artifact produced by the engine
 */
export type StableEngineArtifact = {
  /**
   * Final rendered HTML - the complete, ready-to-use HTML document
   * This is the primary artifact that exports/deployments work with
   */
  html: string

  /**
   * generated source from the generation runner, before final HTML wrapping.
   * May be the same as html for HTML-only output.
   */
  generatedSource?: string

  /**
   * Site specification as a JSON string (from the preview/siteSpec table).
   * Contains lakebed tables, queries, mutations, dataBindings, etc.
   */
  siteSpecJson?: string

  /**
   * Composition spec JSON persisted with the preview. Carries the styling
   * format contract (`formatContract: 'daisy5'`) the artifact was generated
   * against, so export shells load the matching CSS runtime.
   */
  compositionSpecJson?: string

  /**
   * Site specification as structured JSON
   * Contains metadata about the site structure, pages, SEO settings, etc.
   */
  siteSpec?: SiteSpec

  /**
   * SEO metadata for the site
   */
  seo?: SiteSeoMetadata

  /**
   * Every page of a multi-page site other than home (home is `html`). Each
   * entry is a complete HTML document whose in-site links are root-absolute
   * canonical routes (`/`, `/about`, `/#section`), prepared exactly like
   * `html`. Absent or empty for a single-page site.
   */
  pages?: StableSitePage[]

  /**
   * Lakebed-specific data (for deployments)
   */
  lakebedData?: LakebedArtifactData
}

/**
 * Site specification metadata
 */
export type SiteSpec = {
  projectName?: string
  brand?: string
  themeName?: string
  pages?: PageSpec[]
  seo?: SeoSpec
}

/**
 * Page specification
 */
export type PageSpec = {
  title?: string
  name?: string
  route?: string
  seo?: {
    noIndex?: boolean
    description?: string
  }
}

/**
 * SEO specification
 */
export type SeoSpec = {
  siteName?: string
  siteUrl?: string
  description?: string
}

/**
 * Site SEO metadata
 */
export type SiteSeoMetadata = {
  title?: string
  description?: string
  siteUrl?: string
  llmsTxtContent?: string // For llms.txt generation
}

/**
 * One non-home page of a generated site.
 */
export type StableSitePage = {
  /** Canonical route, e.g. `/about` or `/services/web` (never `/`). */
  route: string
  /** Complete HTML document for the page. */
  html: string
}

/**
 * Lakebed-specific artifact data
 */
export type LakebedArtifactData = {
  /**
   * Lakebed seed data keyed by table name
   */
  seedData?: Record<string, Array<Record<string, unknown>>>

  /**
   * Data sync secret for authorized endpoint
   */
  syncSecret?: string
}

/**
 * Theme information
 */
export type ThemeInfo = {
  name?: string
  isDark?: boolean
  locale?: string
  /** Full theme styles (light + dark variants) for baking into exports. */
  styles?: ThemeStyles
}

export type StableArtifactLocalization = {
  /** Session-selected locale used by preview, export, and deployment. */
  locale: string
  /** Cached source-to-target translations baked into offline artifacts. */
  translations: Array<{
    sourceText: string
    translation: string
  }>
}

/**
 * Brand logo selection
 */
export type BrandLogoSelection = {
  name: string
  domain?: string | null
  brandId?: string | null
  icon?: string | null
  logo?: string | null
}

/**
 * Complete export input based on stable artifact
 * This replaces GeneratedExportInput for decoupled exports
 */
export type StableExportInput = {
  /**
   * The stable artifact from the engine
   */
  artifact: StableEngineArtifact

  /**
   * Session identifier
   */
  sessionId: string

  /**
   * Export target
   */
  target: 'html' | 'react' | 'next' | 'lakebed' | 'convex'

  /**
   * Theme information
   */
  theme?: ThemeInfo

  /** Offline localization payload. Canonical generated source stays English. */
  localization?: StableArtifactLocalization

  /**
   * Brand logo selection
   */
  selectedBrandLogo?: BrandLogoSelection | null

  /**
   * Whether to include export badge
   */
  includeBadge?: boolean

  /** Generation duration shown on free-site branding, when recorded. */
  buildDurationMs?: number

  /**
   * Original prompt (for metadata)
   */
  prompt?: string

  /**
   * Format cache for file formatting
   */
  formatCache?: import('./format-export-files').FormatFileCache

  /**
   * Progress callback
   */
  onProgress?: (stageKey: string) => void | Promise<void>
}

/**
 * Validation result for stable artifact
 */
export type ArtifactValidationResult = {
  valid: boolean
  errors?: string[]
}

/**
 * Validate that an artifact conforms to the stable contract
 */
export function validateStableArtifact(
  artifact: unknown,
): ArtifactValidationResult {
  if (typeof artifact !== 'object' || artifact === null) {
    return { valid: false, errors: ['Artifact must be an object'] }
  }

  const a = artifact as Partial<StableEngineArtifact>

  const hasHtml = typeof a.html === 'string' && a.html.length > 0
  const hasGeneratedSource =
    typeof a.generatedSource === 'string' && a.generatedSource.length > 0
  if (!hasHtml && !hasGeneratedSource) {
    return {
      valid: false,
      errors: ['Artifact must have a non-empty html or generatedSource string'],
    }
  }

  return { valid: true }
}
