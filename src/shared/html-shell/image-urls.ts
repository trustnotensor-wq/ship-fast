/** Rewrite relative /api/pexels, /api/images, /api/image URLs to absolute.
 *  Also rewrites any relative URL that starts with /api/ .
 *  Leaves already-absolute URLs (http://, https://, data:) untouched. */
export function rewriteImageUrls(source: string, assetBaseUrl: string): string {
  if (!assetBaseUrl) return source
  // Normalize — strip trailing slash
  const base = assetBaseUrl.replace(/\/$/, '')
  // Rewrite src="/api/..." and src='/api/...' and src=/api/... (no quotes)
  return source.replace(
    /(\bsrc\s*=\s*)(["']?)\/api\//g,
    (_match, prefix, quote) => {
      const q = quote || '"'
      return `${prefix}${q}${base}/api/`
    },
  )
}

const DEFAULT_LOGO_SRC = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none"><rect width="32" height="32" rx="8" fill="#111827"/><path d="M16 7l8 9-8 9-8-9 8-9Z" fill="white"/></svg>',
)}`

const LOGO_SLOT = `<span data-slot="logo-image" aria-hidden="true" class="inline-flex size-8 shrink-0 items-center justify-center"><img src="${DEFAULT_LOGO_SRC}" alt="" class="block size-full object-contain" /></span>`

/** Add a stable target when an explicit selected brand logo has no generated
 * logo to replace. Callers must not run this for pages without a selected logo,
 * because the model-generated brand mark is the source of truth in that case. */
export function ensureLogoSlotInSource(source: string): string {
  if (/\bdata-slot\s*=\s*["']logo-image["']/i.test(source)) return source

  const host = /<(header|nav)\b[^>]*>/i
  if (host.test(source)) {
    return source.replace(host, (tag) => `${tag}${LOGO_SLOT}`)
  }
  return source.replace(/<body\b[^>]*>/i, (tag) => `${tag}${LOGO_SLOT}`)
}

/** Replace the img src inside [data-slot="logo-image"] elements with the
 * user's selected brand logo. Done at build time so exported HTML has the
 * correct logo baked in — no runtime postMessage needed. */
export function replaceLogoInSource(source: string, logoSrc: string): string {
  const logoAttribute =
    /\b(?:alt|class|id|data-[\w-]+)\s*=\s*(["'])[^"']*\b(?:logo|brand|mark)\b[^"']*\1/i
  let replacedExistingLogo = false
  const sourceWithReplacedImage = source.replace(/<img\b[^>]*>/gi, (image) => {
    if (!logoAttribute.test(image)) return image
    replacedExistingLogo = true
    const withSource = /\bsrc\s*=\s*(["'])[^"']*\1/i.test(image)
      ? image.replace(/\bsrc\s*=\s*(["'])[^"']*\1/i, `src="${logoSrc}"`)
      : image.replace(/<img\b/i, `<img src="${logoSrc}"`)
    return /\bdata-slot\s*=/.test(withSource)
      ? withSource
      : withSource.replace(/<img\b/i, '<img data-slot="logo-image"')
  })
  if (replacedExistingLogo) return sourceWithReplacedImage

  const sourceWithReplacedSvg = source.replace(
    /<svg\b[^>]*>[\s\S]*?<\/svg>/gi,
    (svg) => {
      if (!logoAttribute.test(svg)) return svg
      replacedExistingLogo = true
      return `<img data-slot="logo-image" src="${logoSrc}" alt="" class="block size-full object-contain" />`
    },
  )
  if (replacedExistingLogo) return sourceWithReplacedSvg

  return ensureLogoSlotInSource(source).replace(
    /(<([a-z][\w:-]*)\b[^>]*\bdata-slot\s*=\s*["']logo-image["'][^>]*>)([\s\S]*?)(<\/\2>)/gi,
    (_match, slotOpen, _tagName, contents, slotClose) => {
      const replacement = contents.replace(
        /(<img[^>]*\bsrc=)(["'])[^"']*?\2/i,
        (_imageMatch: string, imgPrefix: string, quote: string) =>
          `${imgPrefix}${quote}${logoSrc}${quote}`,
      )
      if (replacement !== contents)
        return `${slotOpen}${replacement}${slotClose}`
      return `${slotOpen}<img src="${logoSrc}" alt="" class="block size-full object-contain" />${slotClose}`
    },
  )
}
