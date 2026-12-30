/**
 * The site model: the ONE contract between site generation and site editing.
 *
 * A generated site is a set of page modules (`generatedModules` rows). Each
 * page module is a complete HTML document; the module key is the page path
 * without slashes, and the home page is `home`:
 *
 *   route "/"        <-> moduleKey "home"
 *   route "/menu"    <-> moduleKey "menu"
 *   route "/blog/x"  <-> moduleKey "blog/x"
 *
 * Generation persists pages with `routeToModuleKey`; preview navigation and
 * editing resolve pages with the same helpers. Pages repeat shared chrome
 * (header / nav / footer) as their own copies, which may differ in formatting
 * and in the active-link highlight — there is no template-level sharing.
 *
 * If generation ever changes this format, change it HERE: the editing engine
 * (`src/features/editing/server/site-edit/*`) and its contract test
 * (`site-edit-contract.test.ts`, run against real generator output) are built
 * on these functions and fail loudly instead of silently rejecting every edit.
 */
import { resolvePageLink } from './site-navigation.ts'
import {
  htmlFragmentText,
  parseHtmlOutline,
  walkHtmlOutline,
  type HtmlElementNode,
} from './html-outline.ts'

export const HOME_MODULE_KEY = 'home'

/** Page path ("/menu", "menu", "/menu/") -> stored module key ("menu"). */
export const routeToModuleKey = (route: string): string =>
  route.trim().replace(/^\/+|\/+$/g, '') || HOME_MODULE_KEY

/** Stored module key -> page route ("/" for home). */
export const moduleKeyToRoute = (moduleKey: string): string =>
  moduleKey === HOME_MODULE_KEY ? '/' : `/${moduleKey.replace(/^\/+/, '')}`

export type SitePageModule = { moduleKey: string; source: string }

export type SitePage = SitePageModule & {
  route: string
  title?: string
}

/** Pages in a stable order: home first, then the generator's key order. */
export const buildSitePages = (
  modules: readonly SitePageModule[],
): SitePage[] =>
  [...modules]
    .sort((left, right) =>
      left.moduleKey === HOME_MODULE_KEY
        ? -1
        : right.moduleKey === HOME_MODULE_KEY
          ? 1
          : 0,
    )
    .map((module) => ({
      ...module,
      route: moduleKeyToRoute(module.moduleKey),
      title: pageTitle(module.source),
    }))

const pageTitle = (source: string) => {
  const match = source.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)
  const title = match ? htmlFragmentText(match[1] ?? '') : ''
  return title || undefined
}

/**
 * The module key an in-site link points at, or `undefined` when the href is
 * not a page link (external URL, `#anchor`, mailto:, asset...). Mirrors the
 * preview's navigation (`normalizePreviewPageHref`): `index.html` and `/`
 * are home; `menu.html` resolves to `menu` when that key exists.
 */
export const pageModuleKeyFromHref = (href: string): string | undefined => {
  const value = href.trim()
  if (!value || value.startsWith('#') || value.startsWith('?')) return undefined
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) {
    return undefined
  }
  const path = value.split(/[?#]/)[0] ?? ''
  if (
    /\.(css|js|mjs|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|pdf|zip|mp4|webm|mp3|json|xml|txt)$/i.test(
      path,
    )
  ) {
    return undefined
  }
  const key = path.replace(/^\.?\/+|\/+$/g, '')
  if (!key || key === 'index.html' || key === 'index') return HOME_MODULE_KEY
  return key
}

/**
 * Resolve a link key against the stored keys with the same canonical rules
 * the navigation compiler uses (`menu.html`, `Menu/`, `menu/index.html` ->
 * `menu`; see `resolvePageLink` in site-navigation.ts).
 */
export const resolvePageModuleKey = (
  linkKey: string,
  moduleKeys: ReadonlySet<string>,
): string | undefined => {
  if (moduleKeys.has(linkKey)) return linkKey
  const route = resolvePageLink(`/${linkKey}`)?.route
  if (route === undefined) return undefined
  const key = routeToModuleKey(route)
  return moduleKeys.has(key) ? key : undefined
}

/** Every in-site page link (`<a href>`) in a page, with its module key. */
export const collectPageLinks = (source: string) =>
  [...source.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
    .map((match) => pageModuleKeyFromHref(match[1] ?? match[2] ?? ''))
    .filter((key): key is string => key !== undefined)

// ─── Blocks ────────────────────────────────────────────────────────────────

/** Chrome every page repeats; an edit to it should reach every page. */
export type SharedRegionKind = 'header' | 'nav' | 'footer'

export type SiteBlock = {
  moduleKey: string
  route: string
  tag: string
  id?: string
  /** Exact source range of the block inside its page module. */
  start: number
  end: number
  /** Short human label (first heading, id or tag). */
  label: string
  /** Text content, for ranking. */
  text: string
  /** Order of the block in its page (0 = first). */
  index: number
  /** `head` for the page title and authored head styles/scripts (theme). */
  region: 'head' | 'body'
  /**
   * Identity of the block within its page, independent of offsets:
   * `<region>:<tag>[#id][~n]`. Re-splitting the page after an edit elsewhere
   * resolves the same block to the same key.
   */
  localKey: string
}

export type SiteBlockWithRole = SiteBlock & {
  /** Set for header/nav/footer chrome repeated across pages. */
  shared?: SharedRegionKind
  /** True for the first content block after the page chrome (the hero). */
  isFirstContent: boolean
}

/** A block larger than this is split into its children when it has any. */
export const MAX_BLOCK_CHARS = 6_000

const SKIPPED_BLOCK_TAGS = new Set([
  'script',
  'style',
  'link',
  'meta',
  'noscript',
  'template',
  'br',
  'hr',
])

/**
 * Generation injects platform runtime (motion runtime, mobile-preview
 * enhancer, image fallback, storage/interaction shims) into every stored
 * page. It is not site content and must never be an edit unit. Runtime
 * elements carry a marker attribute; scripts that cannot carry one carry a
 * fingerprint. Any new injected runtime must match one of these — the site
 * edit contract test checks every runtime constant against this list.
 */
export const RUNTIME_ELEMENT_MARKER =
  /\sdata-(?:ship-fast|stock-media|sf-)[\w-]*|\sid\s*=\s*["']?(?:sf-|sg-)/i
export const RUNTIME_SCRIPT_FINGERPRINTS = [
  'sgInit',
  'stackUnreadableRows',
  'data-generated-mobile-nav-reveal',
  'ship-fast',
] as const

export const isRuntimeElement = (openTag: string, content: string) =>
  RUNTIME_ELEMENT_MARKER.test(openTag) ||
  RUNTIME_SCRIPT_FINGERPRINTS.some((fingerprint) =>
    content.includes(fingerprint),
  )

const isRuntimeInjected = (source: string, node: HtmlElementNode) =>
  isRuntimeElement(
    source.slice(node.start, node.openEnd),
    node.tag === 'script' || node.tag === 'style'
      ? source.slice(node.openEnd, node.end)
      : '',
  )

const sharedKind = (tag: string): SharedRegionKind | undefined =>
  tag === 'header' || tag === 'nav' || tag === 'footer' ? tag : undefined

const blockLabel = (source: string, node: HtmlElementNode, text: string) => {
  if (node.tag === 'script') return node.id ? `script#${node.id}` : 'script'
  const fragment = source.slice(node.start, node.end)
  const heading = fragment.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]\s*>/i)
  const headingText = heading ? htmlFragmentText(heading[1] ?? '') : ''
  const name = node.id ? `${node.tag}#${node.id}` : node.tag
  const summary = (headingText || text).slice(0, 80)
  return summary ? `${name}: ${summary}` : name
}

/** Inline data scripts the page authored (product lists, prices...). */
const isAuthoredDataScript = (source: string, node: HtmlElementNode) =>
  node.tag === 'script' &&
  !/\ssrc\s*=/.test(source.slice(node.start, node.openEnd)) &&
  !isRuntimeInjected(source, node) &&
  node.end - node.openEnd > 0

const partition = (
  source: string,
  node: HtmlElementNode,
  out: HtmlElementNode[],
) => {
  for (const child of node.children) {
    if (isRuntimeInjected(source, child)) continue
    if (
      SKIPPED_BLOCK_TAGS.has(child.tag) &&
      !isAuthoredDataScript(source, child)
    ) {
      continue
    }
    const size = child.end - child.start
    const splittable =
      child.children.some(
        (grandchild) => grandchild.end - grandchild.start > 200,
      ) && child.tag !== 'script'
    if (child.tag === 'main' || (size > MAX_BLOCK_CHARS && splittable)) {
      partition(source, child, out)
      continue
    }
    out.push(child)
  }
}

const withLocalKeys = (blocks: Omit<SiteBlock, 'localKey'>[]): SiteBlock[] => {
  const counts = new Map<string, number>()
  return blocks.map((block) => {
    const base = `${block.region}:${block.tag}${block.id ? `#${block.id}` : ''}`
    const count = (counts.get(base) ?? 0) + 1
    counts.set(base, count)
    return { ...block, localKey: count === 1 ? base : `${base}~${count}` }
  })
}

/** Split one page module into exact-range content blocks, in source order. */
export const splitPageBlocks = (page: SitePageModule): SiteBlock[] =>
  withLocalKeys(collectPageBlocks(page))

const collectPageBlocks = (
  page: SitePageModule,
): Omit<SiteBlock, 'localKey'>[] => {
  const outline = parseHtmlOutline(page.source)
  const route = moduleKeyToRoute(page.moduleKey)
  const blocks: Omit<SiteBlock, 'localKey'>[] = []
  const title = [...walkHtmlOutline(outline)].find(
    (node) => node.tag === 'title',
  )
  if (title) {
    blocks.push({
      moduleKey: page.moduleKey,
      route,
      tag: 'title',
      start: title.start,
      end: title.end,
      label: 'title',
      text: htmlFragmentText(page.source.slice(title.openEnd, title.end)),
      index: 0,
      region: 'head',
    })
  }
  // Authored head styles and inline scripts (fonts, colors, Tailwind theme
  // config): what a site-wide restyle has to change.
  const head = [...walkHtmlOutline(outline)].find((node) => node.tag === 'head')
  for (const node of head?.children ?? []) {
    const openTag = page.source.slice(node.start, node.openEnd)
    const authored =
      (node.tag === 'style' ||
        (isAuthoredDataScript(page.source, node) &&
          !/\stype\s*=\s*["']?(?:importmap|module|application\/(?:ld\+)?json)/i.test(
            openTag,
          ))) &&
      !isRuntimeInjected(page.source, node) &&
      page.source
        .slice(node.openEnd, node.end)
        .replace(/<\/\w+\s*>$/, '')
        .trim().length > 0
    if (!authored) continue
    blocks.push({
      moduleKey: page.moduleKey,
      route,
      tag: node.tag,
      ...(node.id ? { id: node.id } : {}),
      start: node.start,
      end: node.end,
      label: `head ${node.tag}`,
      text: page.source
        .slice(node.openEnd, node.end)
        .replace(/\s+/g, ' ')
        .trim(),
      index: blocks.length,
      region: 'head',
    })
  }
  const body = [...walkHtmlOutline(outline)].find((node) => node.tag === 'body')
  const nodes: HtmlElementNode[] = []
  partition(page.source, body ?? outline, nodes)
  for (const node of nodes) {
    const fragment = page.source.slice(node.start, node.end)
    const text =
      node.tag === 'script'
        ? fragment.replace(/\s+/g, ' ').trim()
        : htmlFragmentText(fragment)
    const hasMedia = /<(img|video|picture|svg|iframe|canvas)\b/i.test(fragment)
    if (!text && !hasMedia) continue
    blocks.push({
      moduleKey: page.moduleKey,
      route,
      tag: node.tag,
      ...(node.id ? { id: node.id } : {}),
      start: node.start,
      end: node.end,
      label: blockLabel(page.source, node, text),
      text,
      index: blocks.length,
      region: 'body',
    })
  }
  return blocks
}

const textTokens = (text: string) =>
  new Set(
    text
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  )

const similarity = (left: string, right: string) => {
  const a = textTokens(left)
  const b = textTokens(right)
  if (a.size === 0 && b.size === 0) return 1
  let shared = 0
  for (const token of a) if (b.has(token)) shared += 1
  return shared / Math.max(1, a.size, b.size)
}

/**
 * Blocks of every page with their roles. A header/nav/footer is shared
 * chrome when a same-tag block with similar text exists on another page
 * (pages carry their own, not byte-identical, copies). On a single-page
 * site, a short header/nav/footer is chrome. The hero is the first content
 * block that is not chrome.
 */
export const buildSiteBlocks = (
  pages: readonly SitePageModule[],
): SiteBlockWithRole[] => {
  const perPage = pages.map((page) => splitPageBlocks(page))
  const result: SiteBlockWithRole[] = []
  perPage.forEach((blocks, pageIndex) => {
    const source = pages[pageIndex]?.source ?? ''
    const roles = blocks.map((block) => {
      const kind = sharedKind(block.tag)
      // A header holding the page's <h1> is that page's hero, not chrome.
      const holdsHeading = /<h1\b/i.test(source.slice(block.start, block.end))
      const repeated =
        kind !== undefined &&
        !holdsHeading &&
        (pages.length === 1
          ? block.text.length < 600
          : perPage.some(
              (other, otherIndex) =>
                otherIndex !== pageIndex &&
                other.some(
                  (candidate) =>
                    candidate.tag === block.tag &&
                    similarity(candidate.text, block.text) >= 0.6,
                ),
            ))
      const isContent =
        !repeated && block.tag !== 'script' && block.tag !== 'title'
      return { holdsHeading, isContent, shared: repeated ? kind : undefined }
    })
    // The hero is the first content block with the page heading, else the
    // first content block.
    const firstHeading = roles.findIndex(
      (role) => role.isContent && role.holdsHeading,
    )
    const hero =
      firstHeading >= 0
        ? firstHeading
        : roles.findIndex((role) => role.isContent)
    blocks.forEach((block, index) => {
      const shared = roles[index]?.shared
      result.push({
        ...block,
        ...(shared ? { shared } : {}),
        isFirstContent: index === hero,
      })
    })
  })
  return result
}
