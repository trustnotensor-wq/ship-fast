/**
 * Site navigation integrity: the ONE implementation that makes every in-site
 * destination of a generated page resolve to a page that exists.
 *
 * Generation runs it on every page before persist; Convex runs it on every
 * write of a page module (edits, restores, clones); the AI site edit runs it
 * before its mutation. It splices the source in place (offsets from the
 * dependency-free outline scanner) — it never re-serializes a document, so
 * nothing but the navigation it fixes changes, and it runs in the Convex V8
 * runtime as well as in Node/Bun.
 */
import {
  parseHtmlOutline,
  walkHtmlOutline,
  type HtmlElementNode,
} from './html-outline.ts'

const ASSET_PATH =
  /\.(?:css|m?js|json|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|pdf|zip|mp[34]|webm|wav|ogg|xml|txt)$/i
const SHARED_NAVIGATION_TAGS = new Set(['header', 'nav', 'footer'])
const PAGE_ORIGIN = 'https://generated-site.invalid'
const NON_PAGE_SCHEME = /^(?:javascript|mailto|tel|sms|data|blob):/i
/** A generated page route: one or two lowercase slug segments. */
const SITE_ROUTE = /^\/[a-z0-9][-a-z0-9]*(?:\/[a-z0-9][-a-z0-9]*)?$/
const PLANNED_ROUTES_LITERAL = /var SF_PLANNED_ROUTES=\[[^\]]*\];/g
const ATTRIBUTE =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

export type PageLink = { route: string; suffix: string }

/**
 * The href → page resolver for generated sites. A same-origin page link
 * resolves to its canonical route — `/` for home, otherwise a lowercase slug
 * path with no `.html`/`.htm`, `index`, `./` or trailing slash (`/About.html`,
 * `about`, `./about/` and `/about/index.html` are all `/about`). Query and
 * fragment are kept in `suffix`. Anchors, external URLs, non-page schemes and
 * assets are not page links (`undefined`).
 */
export const resolvePageLink = (href: string): PageLink | undefined => {
  const value = href.trim()
  if (!value || value.startsWith('#') || value.startsWith('?')) return undefined
  if (NON_PAGE_SCHEME.test(value)) return undefined
  let url: URL
  try {
    url = new URL(value, `${PAGE_ORIGIN}/`)
  } catch {
    return undefined
  }
  if (url.origin !== PAGE_ORIGIN || url.username || url.password)
    return undefined
  let path = url.pathname
  try {
    path = decodeURIComponent(path)
  } catch {
    // Keep the raw path; it simply will not match a generated route.
  }
  path = path.replace(/^\/+|\/+$/g, '')
  if (ASSET_PATH.test(path)) return undefined
  path = path
    .replace(/(?:^|\/)index(?:\.html?)?$/i, '')
    .replace(/\.html?$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
  return { route: path ? `/${path}` : '/', suffix: `${url.search}${url.hash}` }
}

/** True for a route generation can produce as a page (`/about`, `/a/b`). */
export const isSiteRoute = (route: string): boolean => SITE_ROUTE.test(route)

const decodeEntities = (value: string): string =>
  value.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|(amp|quot|apos|lt|gt|#39));/gi,
    (entity, decimal: string, hex: string, name: string) => {
      if (decimal) return String.fromCodePoint(Number(decimal))
      if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
      const named: Record<string, string> = {
        amp: '&',
        quot: '"',
        apos: "'",
        lt: '<',
        gt: '>',
        '#39': "'",
      }
      return named[name.toLowerCase()] ?? entity
    },
  )

const encodeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

const decodeFragment = (fragment: string): string => {
  try {
    return decodeURIComponent(fragment)
  } catch {
    return fragment
  }
}

type Attribute = {
  value: string
  /** Absolute offsets of the whole `name="value"` token. */
  start: number
  end: number
  raw: string
}

type PageElement = {
  node: HtmlElementNode
  attributes: Map<string, Attribute>
}

const readAttributes = (
  source: string,
  node: HtmlElementNode,
): Map<string, Attribute> => {
  const attributes = new Map<string, Attribute>()
  const openTag = source.slice(node.start, node.openEnd)
  const nameEnd = /^<[a-zA-Z][a-zA-Z0-9:-]*/.exec(openTag)?.[0].length ?? 1
  const body = openTag.slice(nameEnd).replace(/\/?>$/, '')
  for (const match of body.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    if (attributes.has(name)) continue
    const start = node.start + nameEnd + (match.index ?? 0)
    attributes.set(name, {
      value: decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''),
      start,
      end: start + match[0].length,
      raw: match[0],
    })
  }
  return attributes
}

type ParsedPage = {
  source: string
  elements: PageElement[]
  attributesOf: Map<HtmlElementNode, Map<string, Attribute>>
  /** Element ids, `data-page` values and `a[name]` values on the page. */
  targets: Set<string>
}

const parsePage = (source: string): ParsedPage => {
  const elements: PageElement[] = []
  const attributesOf = new Map<HtmlElementNode, Map<string, Attribute>>()
  const targets = new Set<string>()
  for (const node of walkHtmlOutline(parseHtmlOutline(source))) {
    const attributes = readAttributes(source, node)
    elements.push({ node, attributes })
    attributesOf.set(node, attributes)
    const id = attributes.get('id')?.value
    if (id) targets.add(id)
    const page = attributes.get('data-page')?.value
    if (page) targets.add(page)
    const name = node.tag === 'a' ? attributes.get('name')?.value : undefined
    if (name) targets.add(name)
  }
  return { source, elements, attributesOf, targets }
}

const ancestors = function* (node: HtmlElementNode) {
  for (let current = node.parent; current; current = current.parent)
    yield current
}

const inTemplate = (node: HtmlElementNode): boolean =>
  [...ancestors(node)].some((ancestor) => ancestor.tag === 'template')

const isNavigable = (element: PageElement): boolean =>
  ((element.node.tag === 'a' && element.attributes.has('href')) ||
    element.attributes.has('data-nav')) &&
  !element.attributes.has('download') &&
  !inTemplate(element.node)

/**
 * Route a `#slug` / `data-nav="slug"` names when no element on the page
 * carries that id: the page of that slug (`#menu` → `/menu`).
 */
const fragmentRoute = (fragment: string): string | undefined => {
  const route = resolvePageLink(`/${decodeFragment(fragment)}`)?.route
  return route !== undefined && isSiteRoute(route) ? route : undefined
}

/** Every element id on a page — the targets `/#id` links from subpages need. */
export const collectFragmentIds = (html: string): Set<string> => {
  const ids = new Set<string>()
  for (const element of parsePage(html).elements) {
    const id = element.attributes.get('id')?.value
    if (id) ids.add(id)
  }
  return ids
}

/**
 * The site's page set, decided by the homepage itself: every generated-route
 * destination its links reach, shared navigation first, then body links,
 * capped at `limit`. A `#slug` nav link with no section on the page counts as
 * the planned page `/slug`. Pages the homepage does not link are never
 * generated, so no generated page can be unreachable from it.
 */
export const planSiteRoutes = (
  homepageHtml: string,
  plannedRoutes: readonly string[],
  limit: number,
): string[] => {
  const planned = new Set(
    plannedRoutes.flatMap((route) => resolvePageLink(route)?.route ?? []),
  )
  const page = parsePage(homepageHtml)
  const shared: string[] = []
  const body: string[] = []
  for (const element of page.elements) {
    if (!isNavigable(element)) continue
    const targets: Array<['href' | 'data-nav', string]> = [
      [
        'href',
        element.node.tag === 'a'
          ? (element.attributes.get('href')?.value ?? '')
          : '',
      ],
      ['data-nav', element.attributes.get('data-nav')?.value ?? ''],
    ]
    for (const [kind, value] of targets) {
      const raw = value.trim()
      if (!raw || raw === '#') continue
      let route: string | undefined
      if (
        raw.startsWith('#') ||
        (kind === 'data-nav' && !raw.startsWith('/'))
      ) {
        // `#menu` / data-nav="menu" names a section or a page; a section on
        // this page wins, otherwise it is the planned page of that slug.
        const fragment = raw.replace(/^#/, '')
        const candidate = fragmentRoute(fragment)
        if (
          !page.targets.has(decodeFragment(fragment)) &&
          candidate !== undefined &&
          (kind === 'data-nav' || planned.has(candidate))
        )
          route = candidate
      } else {
        route = resolvePageLink(raw)?.route
      }
      if (route === undefined || route === '/' || !isSiteRoute(route)) continue
      ;(inSharedNavigation(page, element.node) ? shared : body).push(route)
    }
  }
  return [...new Set([...shared, ...body])].slice(0, limit)
}

const roleOf = (page: ParsedPage, node: HtmlElementNode) =>
  page.attributesOf.get(node)?.get('role')?.value

const inSharedNavigation = (page: ParsedPage, node: HtmlElementNode) =>
  [node, ...ancestors(node)].some(
    (candidate) =>
      SHARED_NAVIGATION_TAGS.has(candidate.tag) ||
      roleOf(page, candidate) === 'navigation',
  )

export type CompiledSiteNavigation = {
  html: string
  /** `from → to` for every link rewritten to its canonical destination. */
  rewritten: string[]
  /** Page destinations that do not exist and were removed. */
  pruned: string[]
}

type Splice = { start: number; end: number; text: string }

const CLOSING_ANCHOR = /<\/a\s*>$/i

/**
 * Compile one page's navigation against the pages that exist, so every
 * in-site destination on it resolves on every surface (preview, public
 * preview, subdomain, export).
 *
 * - Page links (`href`, `data-nav`) are rewritten to their canonical route
 *   (`/About.html` → `/about`); a link to a page that does not exist is
 *   removed from shared navigation (with its emptied list item) or reduced
 *   to its label elsewhere; a `data-nav` to nowhere loses the attribute.
 * - A `#slug` link whose target is not on this page goes to the page `/slug`
 *   when it exists, else to the homepage section `/#slug` when the homepage
 *   has it (a subpage copying the homepage's section nav).
 * - The interaction runtime's `SF_PLANNED_ROUTES` is set to exactly these
 *   routes, so `data-nav` outside the preview iframe resolves the same way.
 *
 * Idempotent; returns the input unchanged when nothing needs fixing.
 */
export const compileSiteNavigation = (
  html: string,
  options: {
    routes: readonly string[]
    currentRoute: string
    homeFragmentIds?: ReadonlySet<string>
  },
): CompiledSiteNavigation => {
  const routes = [
    ...new Set(
      ['/', ...options.routes].flatMap(
        (route) => resolvePageLink(route)?.route ?? [],
      ),
    ),
  ]
  const available = new Set(routes)
  const currentRoute = resolvePageLink(options.currentRoute)?.route ?? '/'
  const homeIds = options.homeFragmentIds ?? new Set<string>()
  const page = parsePage(html)
  const rewritten: string[] = []
  const pruned: string[] = []
  const splices: Splice[] = []
  const removedAnchors: HtmlElementNode[] = []

  const setAttribute = (attribute: Attribute, name: string, value: string) =>
    splices.push({
      start: attribute.start,
      end: attribute.end,
      text: `${name}="${encodeAttribute(value)}"`,
    })

  const fragmentDestination = (fragment: string): string | undefined => {
    const id = decodeFragment(fragment)
    if (page.targets.has(id)) return undefined
    const route = fragmentRoute(fragment)
    if (route !== undefined && route !== currentRoute && available.has(route))
      return route
    if (currentRoute !== '/' && homeIds.has(id)) return `/#${fragment}`
    return undefined
  }

  const unlink = (element: PageElement) => {
    const { node } = element
    if (inSharedNavigation(page, node)) {
      removedAnchors.push(node)
      return
    }
    // Inline text keeps its words: the link becomes a span.
    const kept = ['class', 'style', 'id']
      .flatMap((name) => {
        const attribute = element.attributes.get(name)
        return attribute ? [` ${attribute.raw}`] : []
      })
      .join('')
    splices.push({
      start: node.start,
      end: node.openEnd,
      text: `<span${kept}>`,
    })
    const closeStart = html.lastIndexOf('</', node.end - 1)
    if (
      closeStart >= node.openEnd &&
      CLOSING_ANCHOR.test(html.slice(closeStart, node.end))
    )
      splices.push({ start: closeStart, end: node.end, text: '</span>' })
  }

  for (const element of page.elements) {
    if (!isNavigable(element)) continue
    const href =
      element.node.tag === 'a' ? element.attributes.get('href') : undefined
    let removed = false
    if (href !== undefined) {
      const value = href.value.trim()
      if (value.startsWith('#') && value.length > 1) {
        const destination = fragmentDestination(value.slice(1))
        if (destination !== undefined) {
          setAttribute(href, 'href', destination)
          rewritten.push(`${value} → ${destination}`)
        }
      } else {
        const link = resolvePageLink(value)
        if (link !== undefined && !available.has(link.route)) {
          pruned.push(value)
          unlink(element)
          removed = true
        } else if (link !== undefined) {
          const canonical = `${link.route}${link.suffix}`
          if (canonical !== value) {
            setAttribute(href, 'href', canonical)
            rewritten.push(`${value} → ${canonical}`)
          }
        }
      }
    }
    const navAttribute = element.attributes.get('data-nav')
    if (navAttribute === undefined || removed) continue
    const nav = navAttribute.value.trim()
    if (!nav || nav === '#') continue
    const bare = nav.replace(/^#/, '')
    if (!nav.startsWith('/') && page.targets.has(decodeFragment(bare))) continue
    const route = nav.startsWith('/')
      ? resolvePageLink(nav)?.route
      : fragmentRoute(bare)
    if (route !== undefined && available.has(route)) {
      if (route !== nav) {
        setAttribute(navAttribute, 'data-nav', route)
        rewritten.push(`data-nav ${nav} → ${route}`)
      }
      continue
    }
    pruned.push(`data-nav ${nav}`)
    // Drop the attribute together with the whitespace before it.
    let start = navAttribute.start
    while (start > element.node.start && /\s/.test(html[start - 1] ?? ''))
      start--
    splices.push({ start, end: navAttribute.end, text: '' })
  }

  // A shared-nav list item left with nothing but whitespace goes too.
  const removedRanges: Splice[] = []
  const handledItems = new Set<HtmlElementNode>()
  for (const anchor of removedAnchors) {
    const item = [...ancestors(anchor)].find((node) => node.tag === 'li')
    if (item && !handledItems.has(item)) {
      const inside = removedAnchors.filter((other) =>
        [...ancestors(other)].includes(item),
      )
      let rest = html.slice(item.openEnd, item.end)
      for (const other of [...inside].sort((a, b) => b.start - a.start))
        rest =
          rest.slice(0, other.start - item.openEnd) +
          rest.slice(other.end - item.openEnd)
      const leftover = rest.replace(/<\/li\s*>\s*$/i, '')
      if (
        !/<(?:a|button)\b/i.test(leftover) &&
        !decodeEntities(leftover.replace(/<[^>]*>/g, '')).trim()
      ) {
        handledItems.add(item)
        removedRanges.push({ start: item.start, end: item.end, text: '' })
        continue
      }
    }
    if (!item || !handledItems.has(item))
      removedRanges.push({ start: anchor.start, end: anchor.end, text: '' })
  }

  // Splices inside a removed range are moot; the rest never overlap.
  const all = [
    ...removedRanges,
    ...splices.filter(
      (splice) =>
        !removedRanges.some(
          (range) => splice.start >= range.start && splice.end <= range.end,
        ),
    ),
  ].sort((a, b) => b.start - a.start)
  let compiled = html
  for (const splice of all)
    compiled =
      compiled.slice(0, splice.start) + splice.text + compiled.slice(splice.end)
  const plannedLiteral = `var SF_PLANNED_ROUTES=${JSON.stringify(routes).replace(/</g, '\\u003c')};`
  compiled = compiled.replace(PLANNED_ROUTES_LITERAL, plannedLiteral)
  return { html: compiled, rewritten, pruned }
}

/**
 * Compile a page against the persisted site and report the dead links the
 * NEW source introduces relative to `before` (links already dead before are
 * pruned silently — they predate this write). Edits use it to refuse a user
 * edit that would add a link to a page that does not exist, instead of
 * silently deleting what the user just wrote.
 */
export const compileEditedPage = (
  before: string | undefined,
  after: string,
  options: Parameters<typeof compileSiteNavigation>[1],
): CompiledSiteNavigation & { introducedDeadLinks: string[] } => {
  const compiled = compileSiteNavigation(after, options)
  const previous = new Set(
    before === undefined ? [] : compileSiteNavigation(before, options).pruned,
  )
  return {
    ...compiled,
    introducedDeadLinks: compiled.pruned.filter((link) => !previous.has(link)),
  }
}
