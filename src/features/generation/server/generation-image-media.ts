import { parse, parseExpressionAt } from 'acorn'
import { parseHTML } from 'linkedom'
import { hasControlOrWhitespace } from '@/shared/control-chars'

type RetrievedImageMedia = {
  photos?: readonly { url: string }[]
  videos?: readonly { url: string; posterUrl?: string }[]
}
type Edit = { start: number; end: number; value: string }
export type GeneratedImageMediaResult = {
  html: string
  issues: Array<{ code: 'unverified_stock_image'; message: string }>
  repairs: string[]
}

// Only providers whose imagery retrieval actually returns QUERY-RELEVANT
// photos belong here. A host listed here is treated as a verifiable stock
// source: `imageIdentity` accepts it, so it is matched against the retrieved
// inventory instead of being reported as an unverified stock image.
//
// Random-image services must NOT be listed. `picsum.photos` serves an
// arbitrary image for an arbitrary id and cannot honour the retrieval query,
// so an image from it is never relevant to the brief. The placeholder rule in
// `enforceVerifiedMediaUrls` rejects these hosts outright; listing them here
// as well made the two rules contradict each other and reported a misleading
// "not supplied by retrieval" error instead of the accurate placeholder ban.
const STOCK_IMAGE_HOSTS = new Set([
  'images.unsplash.com',
  'source.unsplash.com',
  'images.pexels.com',
])
const imageIdentity = (value: string): string | null => {
  try {
    const url = new URL(value, 'https://generated.invalid')
    return STOCK_IMAGE_HOSTS.has(url.hostname)
      ? `${url.origin}${url.pathname}`
      : null
  } catch {
    return null
  }
}
const applyEdits = (source: string, edits: Edit[]): string =>
  edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.start) + edit.value + text.slice(edit.end),
      source,
    )
const quotedEnd = (source: string, start: number): number => {
  const quote = source[start]
  let index = start + 1
  for (; index < source.length; index++) {
    if (source[index] === '\\') index++
    else if (source[index] === quote) return index + 1
  }
  return index
}
const decodeCss = (value: string): string =>
  value
    .replace(/\\(?:\r\n|[\n\r\f])/g, '')
    .replace(
      /\\(?:([\da-f]{1,6})\s?|([^\n\r\f]))/gi,
      (_match, hex: string | undefined, character: string) => {
        if (!hex) return character
        const code = Number.parseInt(hex, 16)
        return code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '\ufffd'
      },
    )

/** Scan CSS functions, skipping comments and quoted non-URL content. */
export const normalizeCssUrls = (
  source: string,
  normalize: (url: string) => string,
): string => {
  const edits: Edit[] = []
  for (let index = 0; index < source.length;) {
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2)
      index = end < 0 ? source.length : end + 2
      continue
    }
    if (source[index] === '"' || source[index] === "'") {
      index = quotedEnd(source, index)
      continue
    }
    const opening = source.slice(index).match(/^url\s*\(/i)
    if (!opening || (index > 0 && /[\w-]/.test(source[index - 1]))) {
      index++
      continue
    }
    let start = index + opening[0].length
    while (/\s/.test(source[start] ?? '') && start < source.length) start++
    let end: number
    let raw: string
    if (source[start] === '"' || source[start] === "'") {
      end = quotedEnd(source, start)
      raw = source.slice(start + 1, end - 1)
    } else {
      end = start
      while (end < source.length && source[end] !== ')') {
        if (source[end] === '\\') end++
        end++
      }
      raw = source.slice(start, end).trim()
    }
    while (/\s/.test(source[end] ?? '') && end < source.length) end++
    if (source[end] !== ')') {
      index = Math.max(end, index + 1)
      continue
    }
    const value = decodeCss(raw)
    const normalized = normalize(value)
    if (normalized !== value)
      edits.push({
        start: index,
        end: end + 1,
        value: `url(${JSON.stringify(normalized)})`,
      })
    index = end + 1
  }
  return applyEdits(source, edits)
}

/** Preserve URL commas (including data URLs and query values) and descriptors. */
export const normalizeSrcset = (
  source: string,
  normalize: (url: string) => string,
): string => {
  const edits: Edit[] = []
  let index = 0
  while (index < source.length) {
    while (index < source.length && /[\s,]/.test(source[index])) index++
    const start = index
    while (index < source.length && !/\s/.test(source[index])) index++
    let end = index
    while (end > start && source[end - 1] === ',') end--
    const url = source.slice(start, end)
    const normalized = normalize(url)
    if (normalized !== url) edits.push({ start, end, value: normalized })
    if (end < index) continue
    let parentheses = 0
    while (index < source.length) {
      const character = source[index++]
      if (character === '(') parentheses++
      else if (character === ')') parentheses--
      else if (character === ',' && parentheses === 0) break
    }
  }
  return applyEdits(source, edits)
}

/** Verify stock images by retrieved identity; never substitute an unrelated asset. */
// a dropped photo left its frame behind: the archive card's empty `.card-img` read as a blank white placeholder (food
// blog, breadth run 76). A wrapper the drop leaves empty goes with it, up to the first ancestor with other content;
// landmarks, links, and wrappers a script or style may target (an id, a data- marker, an inline style) stay
export const dropMedia = (element: Element) => {
  let node: Element | null = element
  while (node) {
    const parent: Element | null = node.parentElement
    node.remove()
    if (
      !parent ||
      /^(?:html|body|main|section|article|header|footer|nav|li|ul|ol|a|button|picture)$/.test(
        parent.localName,
      ) ||
      parent.children.length > 0 ||
      parent.textContent?.trim() ||
      parent.id ||
      parent.hasAttribute('style') ||
      [...parent.attributes].some((a) => a.name.startsWith('data-'))
    )
      break
    node = parent
  }
}

export const normalizeGeneratedImageMedia = (
  html: string,
  media: RetrievedImageMedia,
): GeneratedImageMediaResult => {
  const result: GeneratedImageMediaResult = { html, issues: [], repairs: [] }
  const known = new Map<string, string>()
  for (const url of [
    ...(media.photos ?? []).map((photo) => photo.url),
    ...(media.videos ?? []).map((video) => video.posterUrl),
  ]) {
    if (!url || hasControlOrWhitespace(url) || /["'<>`\\{}]/.test(url)) continue
    const identity = imageIdentity(url)
    if (identity && !known.has(identity)) known.set(identity, url)
  }
  const reported = new Set<string>()
  const unverified = new Set<string>()
  const normalize = (url: string): string => {
    const identity = imageIdentity(url)
    if (!identity) return url
    const canonical = known.get(identity)
    if (!canonical) {
      // Retrieval only ever yields URLs carrying a provider query string, and
      // `imageIdentity` strips query strings — so a URL that fails to match
      // was never supplied. The model reproduced a memorised Pexels/Unsplash id
      // instead of the exact URL it was given. The media is unapproved and must
      // not ship, but a page citing one wrong photo is a repairable defect, not
      // grounds to discard an otherwise complete generation. Record it so the
      // caller drops the reference; no unapproved media ever reaches render.
      if (!reported.has(identity)) {
        reported.add(identity)
        unverified.add(identity)
        if (!result.repairs.includes('dropped_unverified_stock_image'))
          result.repairs.push('dropped_unverified_stock_image')
      }
      return url
    }
    if (
      canonical !== url &&
      !result.repairs.includes('restored_stock_image_url')
    )
      result.repairs.push('restored_stock_image_url')
    return canonical
  }
  /** True when a value cites stock media the retrieval never supplied. */
  const citesUnverified = (value: string): boolean => {
    for (const match of value.matchAll(/https?:\/\/[^\s"'<>`)]+/g)) {
      const identity = imageIdentity(match[0])
      if (identity && unverified.has(identity)) return true
    }
    return false
  }
  /**
   * CSS keeps its box and simply stops painting the unapproved image, so a
   * background never renders a photo the retrieval did not supply.
   */
  const neutralizeCss = (url: string): string => {
    const resolved = normalize(url)
    const identity = imageIdentity(url)
    return identity && unverified.has(identity) ? 'none' : resolved
  }
  const normalizeMarkup = (source: string, includeScripts: boolean): string => {
    const { document } = parseHTML(source)
    let changed = false
    for (const element of document.querySelectorAll('*')) {
      const tag = element.tagName.toLowerCase()
      const attributes = ['style']
      if (
        tag === 'img' ||
        (tag === 'input' &&
          element.getAttribute('type')?.toLowerCase() === 'image')
      )
        attributes.push('src', 'srcset')
      if (tag === 'source' && element.closest('picture'))
        attributes.push('src', 'srcset')
      if (tag === 'video') attributes.push('poster')
      if (tag === 'image') attributes.push('href', 'xlink:href')
      const isMediaElement =
        tag === 'img' ||
        tag === 'video' ||
        tag === 'image' ||
        (tag === 'input' &&
          element.getAttribute('type')?.toLowerCase() === 'image')
      for (const attribute of attributes) {
        const original = element.getAttribute(attribute)
        if (original === null) continue
        const value =
          attribute === 'style'
            ? normalizeCssUrls(original, neutralizeCss)
            : attribute === 'srcset'
              ? normalizeSrcset(original, normalize)
              : normalize(original)
        // Checked AFTER normalising: `normalize` is what records the identity as
        // unapproved, so the test has to run once the set has been populated.
        // A media element whose own source was never supplied cannot be
        // repaired into anything meaningful, so drop the element. Dropping is
        // what keeps the guarantee intact: the unapproved URL leaves the
        // document entirely instead of rendering.
        if (isMediaElement && citesUnverified(original)) {
          dropMedia(element)
          changed = true
          break
        }
        if (value !== original) {
          element.setAttribute(attribute, value)
          changed = true
        }
      }
      if (tag === 'style') {
        const original = element.textContent ?? ''
        const value = normalizeCssUrls(original, neutralizeCss)
        if (value !== original) {
          element.textContent = value
          changed = true
        }
      }
      if (includeScripts && tag === 'script' && !element.hasAttribute('src')) {
        const original = element.textContent ?? ''
        const type = (element.getAttribute('type') ?? '').trim().toLowerCase()
        const value = normalizeScript(original, type)
        if (value !== original) {
          element.textContent = value
          changed = true
        }
      }
    }
    return changed ? document.toString() : source
  }
  const normalizeLiteral = (value: string): string => {
    if (/^(?:https?:)?\/\//i.test(value)) {
      const resolved = normalize(value)
      const identity = imageIdentity(value)
      // A stock URL assembled as a bare string literal in authored JS still
      // has to stop resolving to an unapproved photo.
      return identity && unverified.has(identity) ? 'none' : resolved
    }
    if (/<(?:img|picture|video|image)\b/i.test(value))
      return normalizeMarkup(value, false)
    return normalizeCssUrls(value, neutralizeCss)
  }
  const normalizeScript = (source: string, type: string): string => {
    let tree: unknown
    try {
      if (/^(?:application\/(?:ld\+)?json|importmap)$/.test(type))
        tree = parseExpressionAt(source, 0, { ecmaVersion: 'latest' })
      else if (
        !type ||
        type === 'module' ||
        /^(?:text|application)\/(?:x-)?(?:java|ecma)script/.test(type)
      )
        tree = parse(source, {
          ecmaVersion: 'latest',
          sourceType: type === 'module' ? 'module' : 'script',
        })
      else return source
    } catch {
      return source
    } // Executable syntax is checked by the existing HTML validator.
    const edits: Edit[] = []
    const visit = (value: unknown, parentType?: string): void => {
      if (Array.isArray(value)) {
        value.forEach((child) => visit(child, parentType))
        return
      }
      if (!value || typeof value !== 'object') return
      const node = value as Record<string, unknown>
      if (
        node.type === 'Literal' &&
        typeof node.value === 'string' &&
        typeof node.start === 'number' &&
        typeof node.end === 'number'
      ) {
        if (parentType === 'BinaryExpression' && imageIdentity(node.value)) {
          // A concatenated URL cannot be verified at build time, but a page
          // citing one wrong photo is a repairable defect, not grounds to
          // discard an otherwise complete generation. Neutralise the literal
          // and record the repair so the caller can drop the reference.
          if (!result.repairs.includes('dropped_unverified_stock_image'))
            result.repairs.push('dropped_unverified_stock_image')
          edits.push({
            start: node.start,
            end: node.end,
            value: '"none"',
          })
          return
        }
        const normalized = normalizeLiteral(node.value)
        if (normalized !== node.value)
          edits.push({
            start: node.start,
            end: node.end,
            value: JSON.stringify(normalized).replace(/</g, '\\u003c'),
          })
        return
      }
      if (node.type === 'TemplateLiteral' && Array.isArray(node.quasis)) {
        // A template may contain dynamic HTML. Inspect actual static URL spans,
        // never execute expressions or rewrite the surrounding authored code.
        for (const quasi of node.quasis) {
          if (!quasi || typeof quasi !== 'object') continue
          const part = quasi as Record<string, unknown>
          if (typeof part.start !== 'number' || typeof part.end !== 'number')
            continue
          const raw = source.slice(part.start, part.end)
          for (const match of raw.matchAll(
            /(?:https?:)?\/\/(?:images\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com|picsum\.photos|loremflickr\.com)\/[^\s"'<>`\\)]*/gi,
          )) {
            const original = match[0]
            const decoded = original.replace(/&amp;/g, '&')
            if (
              match.index + original.length === raw.length &&
              source.slice(part.end, part.end + 2) === '${'
            ) {
              // An interpolated URL cannot be verified at build time, but a
              // page citing one wrong photo is a repairable defect, not grounds
              // to discard an otherwise complete generation. Neutralise the
              // quasi and record the repair so the caller can drop the
              // reference.
              if (!result.repairs.includes('dropped_unverified_stock_image'))
                result.repairs.push('dropped_unverified_stock_image')
              edits.push({
                start: part.start,
                end: part.end,
                value: 'none',
              })
              continue
            }
            const normalized = normalize(decoded)
            if (normalized === decoded) continue
            if (parentType === 'TaggedTemplateExpression') {
              // A tagged template URL cannot be safely canonicalized, but a page
              // citing one wrong photo is a repairable defect, not grounds to
              // discard an otherwise complete generation. Neutralise the quasi
              // and record the repair so the caller can drop the reference.
              if (!result.repairs.includes('dropped_unverified_stock_image'))
                result.repairs.push('dropped_unverified_stock_image')
              edits.push({
                start: part.start,
                end: part.end,
                value: 'none',
              })
              continue
            }
            edits.push({
              start: part.start + match.index,
              end: part.start + match.index + original.length,
              value: original.includes('&amp;')
                ? normalized.replace(/&/g, '&amp;')
                : normalized,
            })
          }
        }
      }
      for (const [key, child] of Object.entries(node)) {
        if (key !== 'quasis')
          visit(child, typeof node.type === 'string' ? node.type : undefined)
      }
    }
    visit(tree)
    return applyEdits(source, edits)
  }
  result.html = normalizeMarkup(html, true)
  return result
}

/**
 * Serve-time guard for preview documents assembled from STORED session HTML
 * (public gallery cards, screenshot targets). Sessions persisted before the
 * media provider policy can carry memorized remote image URLs — e.g.
 * cdn.21st.dev mirrors — that client-side blockers reject, leaving broken
 * imagery. The product rule is Pexels/Unsplash-only media: keep the stock
 * hosts plus local references (data:, blob:, relative paths) and strip every
 * other remote image reference so the surface degrades to typography and CSS,
 * exactly as the no-photography prompt branch mandates. Purely presentational
 * — the sandbox and CSP remain the security boundary.
 */
export const stripUnapprovedRemoteImageMedia = (source: string): string =>
  source
    .replace(
      /<img\b[^>]*\bsrc=["'](?:https?:)?\/\/(?!images\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com)[^"']*["'][^>]*>/gi,
      '',
    )
    .replace(
      /(url\(\s*["']?)(?:https?:)?\/\/(?!images\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com)[^\s)'"`]*(["']?\s*\))/gi,
      '$1none$2',
    )
