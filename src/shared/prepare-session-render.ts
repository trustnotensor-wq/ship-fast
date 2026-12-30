/**
 * Unified Session Render Preparation
 *
 * before any target consumes it. Every target (HTML export, gallery screenshot,
 * Lakebed export, subdomain deploy, future targets) calls this function.
 *
 * Applies these transformations in order:
 *   1. Edits (text/image/style overrides from the dashboard editor)
 *   2. Cached translations (for the session's preferred language)
 *   3. Logo replacement (selected brand logo → data-slot="logo-image" img)
 *
 * Resolves theme using the same priority chain as the dashboard:
 *   user preset → AI custom theme → AI-chosen named preset from siteSpecJson
 *
 * Returns a prepared object that targets consume — no target ever applies
 * edits, translations, logo, or theme resolution itself.
 */

import {
  applyEditsToSource,
  type SessionEditOverride,
} from '../../convex/lib/edit_helpers'
import {
  applyCachedTranslationsToSource,
  type CachedSourceTranslation,
} from '../../convex/lib/session/session_translation_cache_helpers'
import { resolveSessionThemeStyles, replaceLogoInSource } from './html-shell'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'
import type { BrandLogoSelection } from '@/features/exports/services/stable-artifact-contract'

// ── Types ───────────────────────────────────────────────────────────────────

/** Raw edit override from the session edits table. */
export type SessionEdit = SessionEditOverride

/** Raw input from Convex — no transformations applied yet. */
export type RawSessionRenderData = {
  htmlSource: string
  /** Edit overrides from the session edits table. */
  edits?: SessionEdit[]
  /** Cached translations for the session's preferred language. */
  translations?: CachedSourceTranslation[] | null
  /** Selected brand logo (from session.selectedBrandLogo). */
  selectedBrandLogo?: BrandLogoSelection | null
  /** User-selected preset name (from session.themeOverride). */
  themeOverride?: string | null
  /** Site spec JSON (contains aiTheme, themeName, projectName, etc.). */
  siteSpecJson?: string | null
  /** Dark mode flag (from session.themeMode). */
  isDark?: boolean
  /** Session prompt — used as project name fallback. */
  prompt?: string
}

/** Prepared output — consumed by all targets. */
export type PreparedSessionRender = {
  htmlSource: string
  /** Resolved theme styles (light + dark variants). */
  themeStyles: ThemeStyles | null
  /** Dark mode flag. */
  isDark: boolean
  /** Project name for titles/metadata. */
  projectName: string
}

// ── Project name extraction ─────────────────────────────────────────────────

function extractProjectName(
  siteSpecJson: string | null | undefined,
  prompt: string | undefined,
): string {
  if (siteSpecJson) {
    try {
      const parsed = JSON.parse(siteSpecJson) as {
        projectName?: unknown
        brand?: unknown
      }
      const name = parsed.projectName ?? parsed.brand
      if (typeof name === 'string' && name.trim()) return name.trim()
    } catch {
      // fall through to prompt
    }
  }
  return prompt?.trim() || 'Ship Fast App'
}

// ── Main preparation function ───────────────────────────────────────────────

/** Prepare a session's render data for any target.
 *
 *  This is the ONE function that all targets call. It takes raw session data
 *  (from Convex) and produces a prepared object with all transformations baked
 *
 *  Order of operations (matters):
 *    1. Apply edits to source (text/image/style overrides)
 *    2. Apply cached translations to source
 *    3. Replace logo in source (brand logo → data-slot="logo-image")
 *    4. Resolve theme (user preset → AI custom theme → AI-chosen named preset)
 *    5. Extract project name from siteSpecJson or prompt
 */
export function prepareSessionRender(
  raw: RawSessionRenderData,
): PreparedSessionRender {
  // 1. Edits
  let htmlSource = applyEditsToSource(
    raw.htmlSource,
    raw.edits,
    undefined, // locale is handled by translations step
  )

  // 2. Translations
  htmlSource = applyCachedTranslationsToSource(htmlSource, raw.translations)

  // 3. Logo replacement
  const logoSrc =
    raw.selectedBrandLogo?.logo || raw.selectedBrandLogo?.icon || null
  if (logoSrc) {
    htmlSource = replaceLogoInSource(htmlSource, logoSrc)
  }

  // 4. Model hallucination guard: `import Lenis from 'none'` (bare specifier
  // 'none') throws "Failed to resolve module specifier" and kills every
  // module script in the page. assemble() strips these at generation time;
  // this pass repairs sessions stored before that fix existed.
  htmlSource = htmlSource
    // Heal the injected runtime's Lenis module line in stored docs. The
    // guards below (and earlier pipeline versions) mangle it — `import
    // Lenis from 'none'` loses the specifier, `window.Lenis=Lenis` becomes
    // a stub function — leaving `window.Lenis` truthy-but-fake. Both forms
    // are restored to the canonical CDN import before the guards run.
    .replace(
      /\bimport\s+Lenis\s+from\s*(['"])[^'"]*\1\s*;?\s*window\.Lenis=Lenis/g,
      "import * as _lm from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm';window.Lenis=_lm.default",
    )
    .replace(
      /\bwindow\.Lenis=\(window\.Lenis\|\|function\(\)\{\}\)/g,
      "import * as _lm from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm';window.Lenis=_lm.default",
    )
    .replace(
      /\bwindow\.Lenis=Lenis\b/g,
      "import * as _lm from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm';window.Lenis=_lm.default",
    )
    .replace(/\b(?:import|export)\s[^;]*?from\s*['"]none['"];?/g, '')
    .replace(/\bimport\s*['"]none['"];?/g, '')
    .replace(/\bimport\s*\(\s*['"]none['"]\s*\)/g, 'Promise.resolve({})')
    .replace(/\bwindow\.Lenis\?new Lenis/g, 'window.Lenis?new window.Lenis')
    .replace(/\bnew\s+Lenis\s*\((?:[^)(]|\([^)(]*\))*\)/g, 'SG.lenis')
    .replace(
      /(?<![\w$.{])(?<!import\s)Lenis\b/g,
      '(window.Lenis||function(){})',
    )

  // 4. Theme resolution
  const { themeStyles, isDark } = resolveSessionThemeStyles({
    themeOverride: raw.themeOverride ?? null,
    siteSpecJson: raw.siteSpecJson,
    isDark: raw.isDark,
  })

  // 5. Project name
  const projectName = extractProjectName(raw.siteSpecJson, raw.prompt)

  return {
    htmlSource,
    themeStyles,
    isDark,
    projectName,
  }
}
