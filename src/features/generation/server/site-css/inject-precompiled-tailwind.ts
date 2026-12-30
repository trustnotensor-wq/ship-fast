import { PRECOMPILED_TAILWIND_ATTRIBUTE } from '@/features/generation/lib/tailwind-paint-gate'

/** The Play CDN `<script src>` element (one per page), with its URL. */
const TAILWIND_CDN_ELEMENT =
  /<script\b[^>]*\bsrc\s*=\s*["'](https:\/\/cdn\.tailwindcss\.com[^"']*)["'][^>]*>\s*<\/script\s*>/i
const HEAD_CLOSE = /<\/head\s*>/i

/**
 * The page's `tailwind.config = {...}` script runs during parsing, before an
 * async CDN script defines the `tailwind` global. This placeholder global
 * keeps that config, and hands it to the CDN's own global when the CDN
 * assigns it (the CDN replaces `window.tailwind` on load), so the runtime
 * rebuild uses the page's theme exactly as before.
 */
const CONFIG_HANDOFF = `<script data-sf-tailwind-config-handoff>(function(){var t={config:{}};try{Object.defineProperty(window,'tailwind',{configurable:true,enumerable:true,get:function(){return t},set:function(v){var c=t&&t.config;t=v;if(v&&c&&v.config!==c&&Object.keys(c).length){try{v.config=c}catch(e){}}}})}catch(e){}})()</script>`

/**
 * Loads the Play CDN once the page has painted: after `DOMContentLoaded`,
 * past the next frame. Loaded any earlier (an `async` script runs as soon as
 * it is in the HTTP cache, mid-parse) its full in-browser rebuild is a long
 * main-thread task in front of the first paint.
 */
const deferredCdnLoader = (src: string): string =>
  `<script data-sf-tailwind-cdn-loader>(function(){function load(){var s=document.createElement('script');s.src=${JSON.stringify(src)};document.head.appendChild(s)}function later(){requestAnimationFrame(function(){setTimeout(load,0)})}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',later);else later()})()</script>`

/**
 * Serves a page's server-compiled Tailwind CSS inside its document, so it
 * paints styled the moment its HTML arrives instead of waiting for the Play
 * CDN (~400 KB) to download and compile in the browser.
 *
 * The stylesheet goes at the end of `<head>`, where the CDN appends its own,
 * so the cascade against the page's styles is unchanged. The CDN stays as a
 * non-blocking safety net for classes the page builds at runtime, loaded
 * after the first paint (`deferredCdnLoader`); its later stylesheet repeats
 * the same rules. With the CSS in place `gateTailwindFirstPaint` leaves the
 * page visible.
 */
export const injectPrecompiledTailwind = (
  html: string,
  css: string,
): string => {
  const cdn = TAILWIND_CDN_ELEMENT.exec(html)
  const headClose = HEAD_CLOSE.exec(html)
  if (!cdn?.[1] || !headClose || headClose.index < cdn.index) return html
  // `</style` inside a CSS string would end the element early.
  const style = `<style ${PRECOMPILED_TAILWIND_ATTRIBUTE}>${css.replace(/<\/style/gi, '<\\/style')}</style>`
  return `${html.slice(0, cdn.index)}${CONFIG_HANDOFF}${deferredCdnLoader(cdn[1])}${html.slice(
    cdn.index + cdn[0].length,
    headClose.index,
  )}${style}${html.slice(headClose.index)}`
}
