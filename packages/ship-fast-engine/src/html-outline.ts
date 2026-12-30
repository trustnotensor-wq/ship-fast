/**
 * Offset-preserving HTML outline. Generated pages are complete HTML
 * documents; site editing needs exact source ranges for their elements (so
 * every snippet handed to the model can be copied back verbatim as a
 * find/replace anchor). A DOM parser loses source offsets, so this is a small
 * tolerant tag scanner: it never rewrites the source, it only reports where
 * elements start and end.
 */

export type HtmlElementNode = {
  tag: string
  /** Offset of `<tag`. */
  start: number
  /** Offset just past the `>` of the opening tag. */
  openEnd: number
  /** Offset just past the closing tag (or the implicit end). */
  end: number
  id?: string
  className?: string
  parent?: HtmlElementNode
  children: HtmlElementNode[]
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title'])

const attributeValue = (openTag: string, name: string) => {
  const match = openTag.match(
    new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'),
  )
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined
}

/** Index just past the `>` closing a tag that opens at `start`, honoring quotes. */
const findTagEnd = (source: string, start: number) => {
  let quote = ''
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index]
    if (quote) {
      if (character === quote) quote = ''
      continue
    }
    if (character === '"' || character === "'") {
      // Quotes only delimit attribute values (after `=`); a stray quote in a
      // tag name position is treated literally.
      const previous = source.slice(start, index).trimEnd().at(-1)
      if (previous === '=') quote = character
      continue
    }
    if (character === '>') return index + 1
  }
  return source.length
}

/** Parse the element tree of an HTML document. Never throws. */
export const parseHtmlOutline = (source: string): HtmlElementNode => {
  const root: HtmlElementNode = {
    tag: '#root',
    start: 0,
    openEnd: 0,
    end: source.length,
    children: [],
  }
  const stack: HtmlElementNode[] = [root]
  const close = (node: HtmlElementNode, end: number) => {
    node.end = end
  }
  let cursor = 0
  while (cursor < source.length) {
    const lt = source.indexOf('<', cursor)
    if (lt < 0) break
    if (source.startsWith('<!--', lt)) {
      const commentEnd = source.indexOf('-->', lt + 4)
      cursor = commentEnd < 0 ? source.length : commentEnd + 3
      continue
    }
    if (source[lt + 1] === '!' || source[lt + 1] === '?') {
      cursor = findTagEnd(source, lt)
      continue
    }
    const closing = source[lt + 1] === '/'
    const nameMatch = /^[a-zA-Z][a-zA-Z0-9:-]*/.exec(
      source.slice(lt + (closing ? 2 : 1), lt + (closing ? 2 : 1) + 64),
    )
    if (!nameMatch) {
      cursor = lt + 1
      continue
    }
    const tag = nameMatch[0].toLowerCase()
    const tagEnd = findTagEnd(source, lt)
    if (closing) {
      let openIndex = stack.length - 1
      while (openIndex > 0 && stack[openIndex]?.tag !== tag) openIndex -= 1
      if (openIndex > 0) {
        // Elements left open inside the matched one end where it closes.
        for (const node of stack.slice(openIndex + 1)) close(node, lt)
        close(stack[openIndex], tagEnd)
        stack.length = openIndex
      }
      cursor = tagEnd
      continue
    }
    const openTag = source.slice(lt, tagEnd)
    const parent = stack.at(-1) ?? root
    const node: HtmlElementNode = {
      tag,
      start: lt,
      openEnd: tagEnd,
      end: tagEnd,
      id: attributeValue(openTag, 'id'),
      className: attributeValue(openTag, 'class'),
      parent,
      children: [],
    }
    parent.children.push(node)
    if (VOID_TAGS.has(tag) || openTag.endsWith('/>')) {
      cursor = tagEnd
      continue
    }
    if (RAW_TEXT_TAGS.has(tag)) {
      const closeAt = source.toLowerCase().indexOf(`</${tag}`, tagEnd)
      const closeEnd = closeAt < 0 ? source.length : findTagEnd(source, closeAt)
      node.end = closeEnd
      cursor = closeEnd
      continue
    }
    stack.push(node)
    cursor = tagEnd
  }
  for (const node of stack.slice(1)) close(node, source.length)
  return root
}

export const walkHtmlOutline = function* (
  node: HtmlElementNode,
): Generator<HtmlElementNode> {
  for (const child of node.children) {
    yield child
    yield* walkHtmlOutline(child)
  }
}

export const findHtmlElement = (
  root: HtmlElementNode,
  tag: string,
): HtmlElementNode | undefined => {
  for (const node of walkHtmlOutline(root)) if (node.tag === tag) return node
  return undefined
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

const decodeEntities = (value: string) =>
  value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1]?.toLowerCase() === 'x'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity
    }
    return ENTITY_MAP[body.toLowerCase()] ?? entity
  })

/** Visible-ish text of an HTML fragment: tags, scripts and styles removed. */
export const htmlFragmentText = (fragment: string) =>
  decodeEntities(
    fragment
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
