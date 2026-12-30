/**
 * Server-compiled Tailwind CSS for generated pages (see `compiledSiteCss`).
 *
 * A page's CSS is a pure function of its stored source and the compiler, so
 * it is stored once per (compiler, source) and shared by every visitor.
 * Pure and runtime-neutral: used by the mutations that schedule compiles, by
 * the Node action that compiles (`site_css_compile.ts`) and by the query that
 * serves the CSS next to the page source, so all derive the identical key.
 */

/**
 * Identifies the compiler that produced a stored stylesheet. Bump the suffix
 * whenever compilation output changes (Tailwind version, compile options,
 * config handling) so stale stylesheets are never served for new output.
 */
export const SITE_CSS_COMPILER = 'tailwindcss@3.4.17/1'

/** Larger stylesheets are not stored (and the page keeps the browser path). */
export const MAX_COMPILED_SITE_CSS_LENGTH = 400_000

/**
 * The Play CDN script, as generated pages write it (pinned or not). Group 2
 * is its query (`?plugins=…`). Pages without it have nothing to compile.
 */
export const TAILWIND_PLAY_CDN_SCRIPT =
  /<script\b[^>]*\bsrc\s*=\s*(["'])https:\/\/cdn\.tailwindcss\.com(?:\/3\.4\.17)?\/?(\?[^"']*)?\1[^>]*>/i

/** cyrb53 with a seed: two seeds give two independent 53-bit halves. */
const cyrb53 = (source: string, seed: number): string => {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * Key of the stylesheet compiled from `source` (a stored page module source,
 * exactly as `generatedModules.source` holds it). Deterministic and
 * synchronous; ~106 hash bits plus the length make an accidental collision
 * between two pages negligible. Not a security primitive: only internal
 * Convex functions write stylesheets.
 */
export const siteCssSourceHash = (source: string): string =>
  `${SITE_CSS_COMPILER}:${cyrb53(source, 0)}${cyrb53(source, 0x9e3779b9)}:${source.length.toString(36)}`
