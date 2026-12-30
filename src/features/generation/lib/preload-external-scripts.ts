/**
 * `cdn.tailwindcss.com` answers with a redirect to its pinned v3 build; the
 * generated shell targets that same v3 Play CDN, so point at it directly and
 * skip the extra round trip.
 */
const TAILWIND_PLAY_CDN = /(["'])https:\/\/cdn\.tailwindcss\.com\/?(["'])/g
const TAILWIND_PLAY_CDN_PINNED = 'https://cdn.tailwindcss.com/3.4.17'

/** Classic external scripts: `<script src="https://…">` without async/defer/module. */
const CLASSIC_EXTERNAL_SCRIPT = /<script\b([^>]*)>/gi
const SRC_ATTRIBUTE = /\ssrc\s*=\s*(["'])(https:\/\/[^"']+)\1/i
const NON_BLOCKING_ATTRIBUTE = /\s(?:async|defer)\b|\stype\s*=\s*["']?module/i
const CROSSORIGIN_ATTRIBUTE = /\scrossorigin(?:\s*=\s*(["'])([^"']*)\1)?/i
const HEAD_OPEN = /<head\b[^>]*>/i
/** Kept first: the charset must stay inside the document's first 1024 bytes. */
const LEADING_CHARSET = /^\s*<meta\s+charset\s*=[^>]*>/i

/**
 * Generated pages load their libraries (GSAP and its plugins, Tailwind, …)
 * as consecutive blocking `<script src>` tags, which the browser fetches one
 * after another: eight GSAP files cost ~8 round trips before the page runs.
 * Declaring each one as a `<link rel="preload">` at the top of `<head>`
 * starts every download at once; the scripts still execute in their written
 * order, so page behavior is unchanged.
 */
export const preloadExternalScripts = (html: string): string => {
  const pinned = html.replace(
    TAILWIND_PLAY_CDN,
    (_match, open: string, close: string) =>
      `${open}${TAILWIND_PLAY_CDN_PINNED}${close}`,
  )
  const head = HEAD_OPEN.exec(pinned)
  if (!head) return pinned

  const preloads: string[] = []
  const seen = new Set<string>()
  for (const [, attributes = ''] of pinned.matchAll(CLASSIC_EXTERNAL_SCRIPT)) {
    const src = SRC_ATTRIBUTE.exec(attributes)?.[2]
    if (!src || seen.has(src) || NON_BLOCKING_ATTRIBUTE.test(attributes)) {
      continue
    }
    seen.add(src)
    // `src` is copied as written (already HTML-encoded, quote-free). The
    // preload is only reused when its CORS mode matches the script's.
    const crossorigin = CROSSORIGIN_ATTRIBUTE.exec(attributes)
    const corsAttribute = crossorigin
      ? ` crossorigin="${crossorigin[2] ?? ''}"`
      : ''
    preloads.push(
      `<link rel="preload" as="script" href="${src}"${corsAttribute}>`,
    )
  }
  if (preloads.length === 0) return pinned

  const afterHead = head.index + head[0].length
  const insertAt =
    afterHead + (LEADING_CHARSET.exec(pinned.slice(afterHead))?.[0].length ?? 0)
  return `${pinned.slice(0, insertAt)}${preloads.join('')}${pinned.slice(insertAt)}`
}
