import {
  buildSiteBlocks,
  buildSitePages,
  type SharedRegionKind,
  type SiteBlockWithRole,
  type SitePage,
  type SitePageModule,
} from '@ship-fast/engine/site-model.js'

/**
 * The unit graph of a site: every addressable, editable unit with a stable
 * id. A unit is one block of one page (section, header, footer, title, head
 * style...), or a SHARED unit: chrome (header/nav/footer) or theme
 * (head style/script) that every page repeats — one id, one copy per page.
 *
 * Ids never contain offsets, so editing one unit leaves every other id
 * unchanged: `page:<moduleKey>/<tag>[#id][~n]` and `shared:<kind>[~n]`.
 * `~n` counts same-named units in document order (n >= 2).
 */

export type UnitCopy = SiteBlockWithRole & { source: string }

export type SiteUnit = {
  id: string
  kind: 'page' | 'shared'
  /** Present for page units. */
  moduleKey?: string
  route?: string
  tag: string
  label: string
  /** Text used for ranking. */
  text: string
  role?: SharedRegionKind | 'theme' | 'title' | 'hero' | 'script'
  /** One copy for page units; one per page for shared units. */
  copies: UnitCopy[]
  /** Order of the first copy in its page; used for adjacency. */
  index: number
}

export type SiteGraph = {
  pages: SitePage[]
  units: SiteUnit[]
  byId: Map<string, SiteUnit>
}

const nameOf = (block: SiteBlockWithRole) =>
  block.region === 'head' && block.tag !== 'title'
    ? `head-${block.tag}`
    : block.id
      ? `${block.tag}#${block.id}`
      : block.tag

const withOrdinal = (counts: Map<string, number>, base: string) => {
  const next = (counts.get(base) ?? 0) + 1
  counts.set(base, next)
  return next === 1 ? base : `${base}~${next}`
}

const themeKind = (block: SiteBlockWithRole) =>
  block.region === 'head' && block.tag !== 'title'

/**
 * Build the unit graph. Shared chrome copies are grouped by role and order
 * (the first shared footer of every page is `shared:footer`). Head theme
 * blocks are shared only when every page carries the same one.
 */
export const buildSiteGraph = (
  modules: readonly SitePageModule[],
): SiteGraph => {
  const pages = buildSitePages(modules)
  const blocks = buildSiteBlocks(pages)
  const sourceOf = new Map(pages.map((page) => [page.moduleKey, page.source]))
  const units: SiteUnit[] = []
  const sharedGroups = new Map<string, UnitCopy[]>()
  const pageCounts = new Map<string, Map<string, number>>()

  for (const page of pages) {
    const pageBlocks = blocks.filter(
      (block) => block.moduleKey === page.moduleKey,
    )
    const sharedCounts = new Map<string, number>()
    for (const block of pageBlocks) {
      const copy: UnitCopy = {
        ...block,
        source: (sourceOf.get(block.moduleKey) ?? '').slice(
          block.start,
          block.end,
        ),
      }
      const sharedBase = block.shared
        ? `shared:${block.shared}`
        : themeKind(block) && pages.length > 1
          ? `shared:theme-${block.tag}`
          : undefined
      if (sharedBase) {
        const groupId = withOrdinal(sharedCounts, sharedBase)
        sharedGroups.set(groupId, [...(sharedGroups.get(groupId) ?? []), copy])
        continue
      }
      const counts = pageCounts.get(page.moduleKey) ?? new Map<string, number>()
      pageCounts.set(page.moduleKey, counts)
      const id = withOrdinal(counts, `page:${page.moduleKey}/${nameOf(block)}`)
      units.push({
        id,
        kind: 'page',
        moduleKey: page.moduleKey,
        route: page.route,
        tag: block.tag,
        label: block.label,
        text: block.text,
        role:
          block.tag === 'title'
            ? 'title'
            : themeKind(block)
              ? 'theme'
              : block.isFirstContent
                ? 'hero'
                : block.tag === 'script'
                  ? 'script'
                  : undefined,
        copies: [copy],
        index: block.index,
      })
    }
  }

  for (const [groupId, copies] of sharedGroups) {
    const first = copies[0]
    if (!first) continue
    // Head styles/scripts are shared only when every page carries the same
    // one (whitespace aside): generated pages usually add page-specific
    // rules, and a theme edit must then be made page by page.
    const isTheme = groupId.startsWith('shared:theme-')
    const squash = (value: string) => value.replace(/\s+/g, '')
    const coherent =
      !isTheme ||
      (copies.length === pages.length &&
        copies.every((copy) => squash(copy.source) === squash(first.source)))
    if (!coherent) {
      for (const copy of copies) {
        const counts =
          pageCounts.get(copy.moduleKey) ?? new Map<string, number>()
        pageCounts.set(copy.moduleKey, counts)
        units.push({
          id: withOrdinal(counts, `page:${copy.moduleKey}/${nameOf(copy)}`),
          kind: 'page',
          moduleKey: copy.moduleKey,
          route: copy.route,
          tag: copy.tag,
          label: copy.label,
          text: copy.text,
          role: 'theme',
          copies: [copy],
          index: copy.index,
        })
      }
      continue
    }
    units.push({
      id: groupId,
      kind: 'shared',
      tag: first.tag,
      label: first.label,
      text: first.text,
      role: isTheme ? 'theme' : first.shared,
      copies,
      index: first.index,
    })
  }

  const pageOrder = new Map(pages.map((page, index) => [page.moduleKey, index]))
  units.sort((left, right) =>
    left.kind !== right.kind
      ? left.kind === 'shared'
        ? -1
        : 1
      : (pageOrder.get(left.moduleKey ?? '') ?? 0) -
          (pageOrder.get(right.moduleKey ?? '') ?? 0) ||
        left.index - right.index,
  )
  return { pages, units, byId: new Map(units.map((unit) => [unit.id, unit])) }
}

/** Rough token estimate (pixel's bytes/4), used for budgets and reporting. */
export const estimateTokens = (text: string) =>
  Math.ceil(new TextEncoder().encode(text).length / 4)

const flags = (source: string) =>
  [
    /<form\b/i.test(source) ? 'form' : '',
    /<img\b/i.test(source) ? 'img' : '',
    /[₹$€£]\s?\d|\b(?:rs\.?|inr|usd|npr)\s?\d/i.test(source) ? 'prices' : '',
    /\+?\d[\d\s-]{8,}\d/.test(source) ? 'phone' : '',
    /[\w.+-]+@[\w-]+\.[\w.]+/.test(source) ? 'email' : '',
  ].filter(Boolean)

/**
 * One skeleton line per unit (pixel's signature/repo-map view): id, size,
 * pages, flags and a short text excerpt — the model's cheap site map.
 */
export const unitSignature = (unit: SiteUnit) => {
  const copy = unit.copies[0]
  const size = estimateTokens(copy?.source ?? '')
  const where =
    unit.kind === 'shared'
      ? `on ${unit.copies.length} pages`
      : `page ${unit.route ?? ''}`
  const excerpt =
    unit.role === 'theme' || unit.tag === 'script'
      ? ''
      : ` "${unit.text.slice(0, 70)}${unit.text.length > 70 ? '…' : ''}"`
  const extra = flags(copy?.source ?? '')
  return `${unit.id} [${where}, ~${size} tok${unit.role ? `, ${unit.role}` : ''}${extra.length ? `, ${extra.join('/')}` : ''}]${excerpt}`
}

export const siteSkeleton = (graph: SiteGraph) =>
  [
    `Pages: ${graph.pages.map((page) => `${page.route}${page.title ? ` "${page.title}"` : ''}`).join(', ')}`,
    'Units:',
    ...graph.units.map((unit) => `- ${unitSignature(unit)}`),
  ].join('\n')
