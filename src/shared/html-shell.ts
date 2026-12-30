/**
 * Single source of truth for raw HTML rendering shell.
 *
 * Used by:
 * - Dashboard preview iframe (GeneratedModulePreview)
 * - Gallery screenshot capture (html-ssr-capture)
 * - HTML export (stable-html-export-builder)
 * - Session preview raw response
 *
 * Any fix to theme, Tailwind config, image URLs, or fonts
 * applied here propagates to all paths automatically.
 *
 * Implementation is split across domain modules under ./html-shell/.
 */

export {
  resolveSessionThemeStyles,
  DEFAULT_THEME_VARS,
  THEME_VAR_KEYS,
  extractAiThemeFromSpecJson,
  parseDefaultThemeVars,
} from './html-shell/theme.ts'
export {
  HTML_TAILWIND_CONFIG,
  DAISY5_CSS_HREF,
  TAILWIND_BROWSER_SCRIPT_SRC,
  buildDaisy5HeadTags,
  resolveFormatContract,
  buildHtmlTailwindScript,
  HTML_TAILWIND_SCRIPT,
  HTML_LUCIDE_SCRIPT,
  SELF_HOSTED_TAILWIND_PATH,
  rewriteTailwindCdn,
  type HtmlFormatContract,
} from './html-shell/tailwind.ts'
export {
  themePropsToCssVars,
  buildThemeStyleTag,
  buildThemeInlineStyles,
  buildThemeFontLinks,
} from './html-shell/theme-style.ts'
export {
  rewriteImageUrls,
  ensureLogoSlotInSource,
  replaceLogoInSource,
} from './html-shell/image-urls.ts'
export { THEME_LISTENER_SCRIPT } from './html-shell/listener-script.ts'
export {
  buildHtmlAppHtml,
  buildHtmlHeadContent,
  type BuildHtmlDocumentOptions,
} from './html-shell/document.ts'
