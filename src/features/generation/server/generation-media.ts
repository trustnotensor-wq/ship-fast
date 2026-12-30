import { parse, parseExpressionAt } from 'acorn'
import { parseHTML } from 'linkedom'

export type RetrievedVideo = {
  url: string
  posterUrl?: string
}

export type PexelsVideoFile = {
  file_type?: string
  quality?: string | null
  link?: string
  width?: number | null
  height?: number | null
}

/** Pexels may omit quality labels; actual dimensions determine rendition. */
export const selectPexelsVideoFile = (
  files: readonly PexelsVideoFile[] = [],
): PexelsVideoFile | undefined => {
  const mp4 = files.filter(
    (file) =>
      file.file_type === 'video/mp4' && /^https:\/\//i.test(file.link ?? ''),
  )
  const withDimensions = mp4.filter(
    (file) =>
      Number.isFinite(file.width) &&
      Number.isFinite(file.height) &&
      (file.width ?? 0) > 0 &&
      (file.height ?? 0) > 0,
  )
  const longEdge = (file: PexelsVideoFile) =>
    Math.max(file.width ?? 0, file.height ?? 0)
  const bounded = withDimensions
    .filter((file) => longEdge(file) <= 1920)
    .sort((a, b) => longEdge(b) - longEdge(a))
  if (withDimensions.length > 0) return bounded[0]
  return mp4.find((file) => file.quality === 'hd') ?? mp4[0]
}

export type GeneratedVideoMediaResult = {
  html: string
  issues: Array<{ code: 'unverified_stock_video'; message: string }>
  repairs: string[]
}

const mediaIdentity = (value: string): string | null => {
  try {
    const url = new URL(value, 'https://generated.invalid')
    return `${url.origin}${url.pathname}`
  } catch {
    return null
  }
}

const isAutomaticStockUrl = (value: string): boolean => {
  try {
    const host = new URL(value, 'https://generated.invalid').hostname
    return [
      'pexels.com',
      'unsplash.com',
      'picsum.photos',
      'loremflickr.com',
    ].some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

/**
 * Validate stock-video identity before candidate selection. Retrieval proves
 * provenance only; this does not assert reachability or semantic relevance.
 * Unknown clips are diagnosed, never substituted with unrelated footage or
 * an image. The caller must reject candidates with issues before persistence.
 * Scripts cover complete static clip URLs and untagged, fully static markup
 * only. Concatenation, interpolation and computed sources remain unverifiable;
 * this scanner never executes authored JavaScript or infers a target element.
 */
export const normalizeGeneratedVideoMedia = (
  html: string,
  videos: readonly RetrievedVideo[],
): GeneratedVideoMediaResult => {
  const result: GeneratedVideoMediaResult = { html, issues: [], repairs: [] }
  const retrieved = new Map(
    videos.map((video) => [mediaIdentity(video.url), video]),
  )
  const normalizeLiteral = (value: string): string => {
    if (/<video\b/i.test(value)) return normalizeMarkup(value, false)
    if (!/^(?:https?:)?\/\/[^\s"'<>`\\]+$/i.test(value)) return value
    const identity = mediaIdentity(value)
    const match = identity ? retrieved.get(identity) : undefined
    if (match) return match.url
    // Provider page links are attribution, not playable media. Only complete
    // stock clip paths count here; a URL prefix could be constructed later.
    if (
      !isAutomaticStockUrl(value) ||
      !/\.(?:mp4|webm|mov|m4v)(?:[?#]|$)/i.test(
        new URL(value, 'https://generated.invalid').pathname,
      )
    )
      // Not a stock clip: CDN scripts, import-map entries, links, API
      // endpoints. Neutralising every URL literal here emptied the runtime's
      // own import map and Lenis loader on every generated page.
      return value
    // An unapproved clip must not play, but a page that cites one wrong
    // source is a repairable defect, not grounds to discard an otherwise
    // complete generation. Neutralise the reference instead of failing.
    if (!result.repairs.includes('dropped_unverified_stock_video'))
      result.repairs.push('dropped_unverified_stock_video')
    return 'none'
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
    } // Existing HTML validation owns executable syntax.
    const edits: Array<{ start: number; end: number; value: string }> = []
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit)
        return
      }
      if (!value || typeof value !== 'object') return
      const node = value as Record<string, unknown>
      // Do not mistake a component of a computed string for its final URL.
      if (
        node.type === 'BinaryExpression' ||
        node.type === 'TaggedTemplateExpression'
      )
        return
      let literal: string | undefined
      if (node.type === 'Literal' && typeof node.value === 'string')
        literal = node.value
      if (node.type === 'TemplateLiteral') {
        if (
          !Array.isArray(node.expressions) ||
          node.expressions.length > 0 ||
          !Array.isArray(node.quasis)
        )
          return
        const quasi = node.quasis[0] as
          | { value?: { cooked?: unknown } }
          | undefined
        if (typeof quasi?.value?.cooked === 'string')
          literal = quasi.value.cooked
      }
      if (
        literal !== undefined &&
        typeof node.start === 'number' &&
        typeof node.end === 'number'
      ) {
        const normalized = normalizeLiteral(literal)
        if (normalized !== literal)
          edits.push({
            start: node.start,
            end: node.end,
            value: JSON.stringify(normalized).replace(/</g, '\\u003c'),
          })
        return
      }
      for (const child of Object.values(node)) visit(child)
    }
    visit(tree)
    for (const edit of edits.sort((a, b) => b.start - a.start))
      source = source.slice(0, edit.start) + edit.value + source.slice(edit.end)
    return source
  }
  const normalizeMarkup = (source: string, includeScripts: boolean): string => {
    const { document } = parseHTML(source)
    let changed = false

    for (const video of document.querySelectorAll('video')) {
      // A direct src takes precedence over nested source elements in browsers.
      const directSource = video.getAttribute('src')?.trim()
      const sources = directSource
        ? [video]
        : [...video.querySelectorAll('source[src]')]
      let selected: RetrievedVideo | undefined
      for (const source of sources) {
        const url = source.getAttribute('src')?.trim() ?? ''
        const identity = mediaIdentity(url)
        const match = identity ? retrieved.get(identity) : undefined
        if (!match && isAutomaticStockUrl(url)) {
          // Drop the reference outright: removing it is what guarantees an
          // unapproved clip never renders. The generation continues with the
          // rest of the page intact.
          if (!result.repairs.includes('dropped_unverified_stock_video'))
            result.repairs.push('dropped_unverified_stock_video')
          if (source.localName === 'source') source.remove()
          else video.removeAttribute('src')
          changed = true
          continue
        }
        if (!selected && match) selected = match
        if (match && url !== match.url) {
          source.setAttribute('src', match.url)
          changed = true
        }
      }
      if (!selected) continue

      const poster = video.getAttribute('poster')
      if (selected.posterUrl && poster !== selected.posterUrl) {
        video.setAttribute('poster', selected.posterUrl)
        result.repairs.push('matched_video_poster')
        changed = true
      } else if (!selected.posterUrl && poster && isAutomaticStockUrl(poster)) {
        video.removeAttribute('poster')
        result.repairs.push('removed_unverified_video_poster')
        changed = true
      }
    }

    if (includeScripts)
      for (const script of document.querySelectorAll('script:not([src])')) {
        const original = script.textContent ?? ''
        const normalized = normalizeScript(
          original,
          (script.getAttribute('type') ?? '').trim().toLowerCase(),
        )
        if (normalized !== original) {
          script.textContent = normalized
          changed = true
        }
      }
    return changed ? document.toString() : source
  }
  result.html = normalizeMarkup(html, true)
  return result
}
