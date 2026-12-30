import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'
import { escapeHtml } from './escape.ts'
import {
  buildThemeFontLinks,
  buildThemeInlineStyles,
  buildThemeStyleTag,
} from './theme-style.ts'
import {
  buildDaisy5HeadTags,
  buildHtmlTailwindScript,
  HTML_LUCIDE_SCRIPT,
  HTML_TAILWIND_SCRIPT,
  type HtmlFormatContract,
  rewriteTailwindCdn,
  SELF_HOSTED_TAILWIND_PATH,
} from './tailwind.ts'
import { rewriteImageUrls } from './image-urls.ts'
import { THEME_LISTENER_SCRIPT } from './listener-script.ts'
import { injectScrollBehaviorGuard } from '../scroll-behavior-guard.ts'
import { deferGeneratedLucideInitialization } from '@/shared/generated-lucide-runtime'

const DEFAULT_TAILWIND_SCRIPT_SRC = SELF_HOSTED_TAILWIND_PATH

export type BuildHtmlDocumentOptions = {
  /** Raw HTML source — either a full document or a fragment. */
  source: string
  /** Theme styles to bake in. If null, uses DEFAULT_THEME_VARS + postMessage listener. */
  themeStyles?: ThemeStyles | null
  /** Dark mode flag (only used when themeStyles is provided). */
  isDark?: boolean
  /** Base URL for rewriting relative /api/ image URLs to absolute. */
  assetBaseUrl?: string
  /** Include the postMessage theme listener (needed for dashboard live preview). */
  includeThemeListener?: boolean
  /** Tailwind browser runtime URL. Dashboard previews use the vendored same-origin asset. */
  tailwindScriptSrc?: string
  /** Styling substrate the artifact was generated against. 'daisy5' swaps the
   *  Play CDN v3 script for DaisyUI 5 + the Tailwind v4 browser compiler.
   *  Omit for legacy artifacts — their rendering must stay byte-identical. */
  formatContract?: HtmlFormatContract
  /** Request nonce inherited by dashboard srcdoc previews from the app CSP. */
  cspNonce?: string
  /** Page title. */
  title?: string
}

/** Detect if the source is a full HTML document. */
const isFullHtmlDocument = (source: string): boolean => {
  const trimmed = source.trim().toLowerCase()
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    (source.includes('<html') &&
      source.includes('<head') &&
      source.includes('<body'))
  )
}

/** Build a complete HTML document from raw HTML source.
 *
 * This is the single source of truth for HTML rendering. All paths
 * (dashboard preview, gallery screenshot, HTML export) call this function.
 *
 * - Full HTML document: injects theme + Tailwind into the existing `<head>`
 * - HTML fragment: wraps in a minimal shell with theme + Tailwind + Lucide
 *
 * The postMessage theme listener is optional — include it for dashboard
 * live preview where the parent frame sends theme updates at runtime.
 * For exports and gallery screenshots, omit it and bake the theme in.
 */
export function buildHtmlAppHtml(options: BuildHtmlDocumentOptions): string {
  const {
    source,
    themeStyles = null,
    isDark = true,
    assetBaseUrl,
    includeThemeListener = true,
    tailwindScriptSrc = DEFAULT_TAILWIND_SCRIPT_SRC,
    formatContract,
    cspNonce,
    title = 'Ship Fast App',
  } = options

  const processedSource = assetBaseUrl
    ? rewriteImageUrls(source, assetBaseUrl)
    : source

  // Self-hosted Tailwind URL: absolute when an asset base URL is provided
  // (Browserless screenshots, downloaded exports), relative for same-origin
  // contexts (dashboard srcdoc, raw preview).
  const selfHostedTailwindUrl = assetBaseUrl
    ? `${assetBaseUrl.replace(/\/$/, '')}${SELF_HOSTED_TAILWIND_PATH}`
    : SELF_HOSTED_TAILWIND_PATH

  const themeStyle = buildThemeStyleTag(themeStyles, isDark)
  const fontLinks = themeStyles ? buildThemeFontLinks(themeStyles) : ''
  const themeListener = includeThemeListener ? THEME_LISTENER_SCRIPT : ''
  const tailwindScript =
    formatContract === 'daisy5'
      ? buildDaisy5HeadTags()
      : buildHtmlTailwindScript(tailwindScriptSrc)
  const inlineThemeStyles = buildThemeInlineStyles(themeStyles, isDark)
  const htmlStyleAttr = inlineThemeStyles
    ? ` style="${escapeHtml(inlineThemeStyles)}"`
    : ''
  const darkClass = isDark && themeStyles ? ' dark' : ''

  // If the source is already a full HTML document, inject theme + Tailwind
  // into the existing <head> rather than wrapping it.
  if (isFullHtmlDocument(processedSource)) {
    // Skip Tailwind injection if the source already includes it — double
    // injecting the Play CDN causes race conditions and broken rendering.
    const sourceHasTailwind =
      processedSource.includes('cdn.tailwindcss.com') ||
      processedSource.includes('@tailwindcss/browser') ||
      processedSource.includes('tailwindcss.com')
    const tailwindInjection = sourceHasTailwind ? '' : tailwindScript
    const headInjection = `${tailwindInjection}
${HTML_LUCIDE_SCRIPT}
${themeStyle}
${fontLinks}
${themeListener}`

    let html = injectScrollBehaviorGuard(processedSource)
    // Add dark class + inline theme styles to <html>
    if (html.match(/<html[^>]*>/i)) {
      const htmlTag = html.match(/<html[^>]*>/i)?.[0] ?? '<html>'
      const hasClass = /class\s*=/.test(htmlTag)
      const newHtmlTag = hasClass
        ? htmlTag.replace(
            /class\s*=\s*(["'])/,
            (_, q) => `class=${q}${darkClass.trim()} `,
          )
        : htmlTag.replace(/<html/i, `<html class="${darkClass.trim()}"`)
      html = html.replace(/<html[^>]*>/i, newHtmlTag)
      if (htmlStyleAttr) {
        html = html.replace(
          /<html([^>]*)>/i,
          (_, rest) => `<html${rest}${htmlStyleAttr}>`,
        )
      }
    }
    // Inject into <head>
    if (html.includes('<head>')) {
      html = html.replace('<head>', `<head>\n${headInjection}`)
    } else if (html.includes('<head ')) {
      html = html.replace(/<head /, `<head>\n${headInjection}\n<head `)
    }
    return deferGeneratedLucideInitialization(
      rewriteTailwindCdn(html, selfHostedTailwindUrl),
    ).html
  }

  // HTML fragment — wrap in a minimal shell
  const html = `<!DOCTYPE html>
<html lang="en" class="${darkClass.trim()}"${htmlStyleAttr}>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
${themeStyle}
${fontLinks}
${tailwindScript}
${HTML_LUCIDE_SCRIPT}
${themeListener}
</head>
<body>
${processedSource}
</body>
</html>`

  const tailwindRewritten = deferGeneratedLucideInitialization(
    rewriteTailwindCdn(html, selfHostedTailwindUrl),
  ).html
  if (!cspNonce) return tailwindRewritten
  const nonceAttribute = ` nonce="${escapeHtml(cspNonce)}"`
  return tailwindRewritten.replace(
    /<script(?=[\s>])/g,
    `<script${nonceAttribute}`,
  )
}

/** Build just the `<head>` content for embedding in an existing HTML document.
 *  Used by export paths where the HTML shell already exists but needs
 *  the same Tailwind config + theme vars. */
export function buildHtmlHeadContent(options: {
  themeStyles?: ThemeStyles | null
  isDark?: boolean
}): string {
  const { themeStyles = null, isDark = true } = options
  const themeStyle = buildThemeStyleTag(themeStyles, isDark)
  const fontLinks = themeStyles ? buildThemeFontLinks(themeStyles) : ''
  return `${themeStyle}
${fontLinks}
${HTML_TAILWIND_SCRIPT}
${HTML_LUCIDE_SCRIPT}`
}
