import {
  collectPageLinks,
  resolvePageModuleKey,
  splitPageBlocks,
  type SitePageModule,
} from '@ship-fast/engine/site-model.js'
import { parseHtmlOutline } from '@ship-fast/engine/html-outline.js'

import { buildSiteGraph, type SiteUnit } from './units.ts'

/**
 * Apply unit edits (port of pixel's `rename` discipline). Every edit names a
 * unit id. Before any byte is touched the unit is re-resolved on a FRESH
 * parse of the current page and checked against the source the model saw;
 * anything unresolved is reported, never guessed. Only the target units'
 * byte ranges change — everything else stays byte-identical, and that is
 * asserted, not assumed.
 */

export type UnitEdit =
  | { unit: string; find: string; replace: string; all?: boolean }
  | { unit: string; html: string }
  | { unit: string; insertAfter: string }
  | { unit: string; insertBefore: string }
  | { unit: string; remove: true }

export type AppliedPage = {
  moduleKey: string
  before: string
  after: string
}

export type ApplyResult =
  | { ok: true; pages: AppliedPage[]; unitIds: string[] }
  | {
      ok: false
      errors: string[]
      /** Indexes of the edits that failed their own checks. */
      failedEdits?: number[]
    }

const VOID = new Set([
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
// End tags HTML lets authors omit; never counted as unclosed.
const OPTIONAL_END = new Set([
  'p',
  'li',
  'dt',
  'dd',
  'tr',
  'td',
  'th',
  'thead',
  'tbody',
  'tfoot',
  'option',
  'optgroup',
  'colgroup',
  'caption',
  'rb',
  'rt',
  'rp',
  'html',
  'head',
  'body',
])

/** Structural errors of an HTML fragment: stray end tags and unclosed elements. */
export const htmlStructureErrors = (fragment: string): string[] => {
  const errors: string[] = []
  const stack: string[] = []
  const pattern =
    /<!--[\s\S]*?-->|<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w:-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g
  for (const match of fragment.matchAll(pattern)) {
    const tag = match[2]?.toLowerCase()
    if (!tag) continue
    const token = match[0]
    if (token.startsWith('</')) {
      const index = stack.lastIndexOf(tag)
      if (index < 0) {
        errors.push(`stray </${tag}>`)
        continue
      }
      for (const open of stack.slice(index + 1)) {
        if (!OPTIONAL_END.has(open))
          errors.push(`<${open}> not closed before </${tag}>`)
      }
      stack.length = index
      continue
    }
    if (VOID.has(tag) || token.endsWith('/>')) continue
    stack.push(tag)
  }
  for (const open of stack) {
    if (!OPTIONAL_END.has(open)) errors.push(`<${open}> not closed`)
  }
  return errors
}

/** A replacement for a whole unit must be exactly one element. */
const singleRootError = (html: string): string | undefined => {
  const trimmed = html.trim()
  const outline = parseHtmlOutline(trimmed)
  const roots = outline.children
  if (roots.length !== 1)
    return `must be exactly one element (got ${roots.length})`
  const root = roots[0]
  if (!root || root.start !== 0 || root.end !== trimmed.length) {
    return 'must be exactly one element with nothing before or after it'
  }
  return undefined
}

/** Classic inline script syntax check without executing it. */
const scriptSyntaxError = (unitSource: string): string | undefined => {
  const match = unitSource.match(/^<script\b([^>]*)>([\s\S]*)<\/script\s*>$/i)
  if (!match) return undefined
  if (
    /\stype\s*=\s*["']?(?:module|importmap|application\/(?:ld\+)?json|text\/template)/i.test(
      match[1] ?? '',
    )
  ) {
    return undefined
  }
  try {
    // Parses only; never invoked.
    new Function(match[2] ?? '')
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

type Range = { start: number; end: number }

const exactOccurrences = (haystack: string, needle: string): Range[] => {
  const found: Range[] = []
  if (!needle) return found
  let cursor = haystack.indexOf(needle)
  while (cursor >= 0) {
    found.push({ start: cursor, end: cursor + needle.length })
    cursor = haystack.indexOf(needle, cursor + needle.length)
  }
  return found
}

const FORMAT_PUNCTUATION = new Set([
  '{',
  '}',
  '(',
  ')',
  ';',
  ':',
  ',',
  '<',
  '>',
  '=',
  '/',
])

/**
 * Pages repeat shared chrome and theme CSS with different formatting (one
 * page minified, another indented). A `find` copied from one copy must still
 * resolve on the others, so whitespace runs and whitespace around syntax
 * punctuation are matched loosely — every other character exactly.
 */
const formattingTolerantPattern = (needle: string) => {
  let pattern = ''
  for (const character of needle.trim()) {
    if (/\s/.test(character)) {
      if (!pattern.endsWith('\\s*')) pattern += '\\s*'
      continue
    }
    const escaped = character.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
    if (FORMAT_PUNCTUATION.has(character)) {
      if (!pattern.endsWith('\\s*')) pattern += '\\s*'
      pattern += `${escaped}\\s*`
    } else {
      pattern += escaped
    }
  }
  return new RegExp(pattern, 'g')
}

/**
 * Where a failed `find` most nearly matches: the source around the longest
 * prefix of `find` present in the unit, so the retry can copy exact bytes
 * (models routinely swap "।" for "." or straight for curly quotes).
 */
export const closestText = (haystack: string, needle: string) => {
  let length = Math.min(needle.length, 400)
  while (length >= 6) {
    const at = haystack.indexOf(needle.slice(0, length))
    if (at >= 0) {
      const excerpt = haystack.slice(at, at + Math.min(needle.length + 40, 600))
      return ` The unit's actual text there is: ${JSON.stringify(excerpt)}`
    }
    length = Math.floor(length * 0.75)
  }
  return ''
}

/** Exact occurrences, else formatting-tolerant ones. */
export const locateFind = (haystack: string, needle: string): Range[] => {
  const exact = exactOccurrences(haystack, needle)
  if (exact.length > 0 || !needle.trim()) return exact
  return [...haystack.matchAll(formattingTolerantPattern(needle))]
    .filter((match) => match[0].length > 0)
    .map((match) => ({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
    }))
}

const spliceRanges = (source: string, ranges: Range[], replacement: string) =>
  [...ranges]
    .sort((left, right) => right.start - left.start)
    .reduce(
      (text, range) =>
        `${text.slice(0, range.start)}${replacement}${text.slice(range.end)}`,
      source,
    )

const newDeadLinks = (
  before: string,
  after: string,
  moduleKeys: ReadonlySet<string>,
) => {
  const known = new Set(collectPageLinks(before))
  return [...new Set(collectPageLinks(after))].filter(
    (key) =>
      !known.has(key) && resolvePageModuleKey(key, moduleKeys) === undefined,
  )
}

const idsIn = (source: string) =>
  new Set(
    [...source.matchAll(/\sid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)].map(
      (match) => match[1] ?? match[2] ?? match[3] ?? '',
    ),
  )

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** `#id` / `page#id` links in a page, resolved to [targetModuleKey, id]. */
const anchorLinks = (
  source: string,
  pageKey: string,
  moduleKeys: ReadonlySet<string>,
) =>
  [...source.matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
    .map((match) => match[1] ?? match[2] ?? '')
    .filter((href) => href.includes('#') && !/^[a-z][a-z0-9+.-]*:/i.test(href))
    .map((href) => {
      const [path = '', hash = ''] = href.split('#')
      if (!hash || hash.startsWith('/')) return undefined
      if (!path) return [pageKey, safeDecode(hash)] as const
      const key =
        path.replace(/^\.?\/+|\/+$/g, '').replace(/^index(?:\.html)?$/, '') ||
        'home'
      const resolved = resolvePageModuleKey(key, moduleKeys)
      return resolved ? ([resolved, safeDecode(hash)] as const) : undefined
    })
    .filter((link): link is readonly [string, string] => link !== undefined)

/**
 * In-site anchor links (on any page) that pointed at an existing id on
 * `editedKey` before the edit and no longer do.
 */
const brokenAnchorLinks = (
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  editedKey: string,
) => {
  const moduleKeys = new Set(before.keys())
  const idsBefore = idsIn(before.get(editedKey) ?? '')
  const idsAfter = idsIn(after.get(editedKey) ?? '')
  const broken = new Set<string>()
  for (const [pageKey, source] of after) {
    for (const [target, id] of anchorLinks(source, pageKey, moduleKeys)) {
      if (target === editedKey && idsBefore.has(id) && !idsAfter.has(id)) {
        broken.add(`#${id}`)
      }
    }
  }
  return [...broken]
}

/**
 * Bytes outside the original target ranges must be unchanged: every gap
 * between targets has to reappear, in order, in the new source.
 */
export const onlyRangesChanged = (
  before: string,
  after: string,
  ranges: ReadonlyArray<{ start: number; end: number }>,
) => {
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const gaps: string[] = []
  let cursor = 0
  for (const range of sorted) {
    gaps.push(before.slice(cursor, range.start))
    cursor = Math.max(cursor, range.end)
  }
  gaps.push(before.slice(cursor))
  if (!after.startsWith(gaps[0] ?? '')) return false
  if (!after.endsWith(gaps.at(-1) ?? '')) return false
  let position = (gaps[0] ?? '').length
  for (const gap of gaps.slice(1, -1)) {
    const at = after.indexOf(gap, position)
    if (at < 0) return false
    position = at + gap.length
  }
  return position <= after.length - (gaps.at(-1) ?? '').length
}

/**
 * Apply `edits` to the site. `allowed` is the enforcement manifest: units the
 * engine scoped or showed to the model; an edit to any other unit is refused.
 */
export const applyUnitEdits = (
  modules: readonly SitePageModule[],
  edits: readonly UnitEdit[],
  allowed: ReadonlySet<string>,
): ApplyResult => {
  const errors: string[] = []
  const original = new Map(
    modules.map((module) => [module.moduleKey, module.source]),
  )
  const working = new Map(original)
  const moduleKeys = new Set(original.keys())
  const touchedRanges = new Map<string, Array<{ start: number; end: number }>>()
  const touchedUnits = new Set<string>()
  const baseGraph = buildSiteGraph(modules)

  const failedEdits = new Set<number>()
  let previous: { index: number; errorCount: number } | undefined
  const notePreviousFailure = () => {
    if (previous && errors.length > previous.errorCount) {
      failedEdits.add(previous.index)
    }
  }
  for (const [index, edit] of edits.entries()) {
    notePreviousFailure()
    previous = { index, errorCount: errors.length }
    const label = `edit ${index + 1} (${edit.unit})`
    // `shared:nav@menu` (or `@menu,about`) addresses some page copies of a
    // shared unit.
    const [unitId = '', pageList] = edit.unit.split('@')
    const onlyPages = pageList?.split(',').map((page) => page.trim())
    if (!allowed.has(unitId)) {
      errors.push(
        `${label}: unit is not in this edit's scope. Request it in "needUnits" first.`,
      )
      continue
    }
    const baseUnit: SiteUnit | undefined = baseGraph.byId.get(unitId)
    if (!baseUnit) {
      errors.push(`${label}: no such unit.`)
      continue
    }
    const copies = baseUnit.copies.filter(
      (copy) => onlyPages === undefined || onlyPages.includes(copy.moduleKey),
    )
    if (
      copies.length === 0 ||
      (onlyPages && copies.length !== onlyPages.length)
    ) {
      errors.push(`${label}: the unit has no copy on page(s) "${pageList}".`)
      continue
    }
    if (
      'html' in edit &&
      baseUnit.kind === 'shared' &&
      onlyPages === undefined
    ) {
      const distinct = new Set(baseUnit.copies.map((copy) => copy.source))
      if (distinct.size > 1) {
        errors.push(
          `${label}: this shared unit differs between pages (${baseUnit.copies.map((copy) => copy.moduleKey).join(', ')}); use find/replace edits so each page keeps its own variant, or address one page's copy as "${unitId}@<page>".`,
        )
        continue
      }
    }
    if ('find' in edit && edit.find === edit.replace) {
      errors.push(`${label}: find and replace are identical.`)
      continue
    }
    for (const baseCopy of copies) {
      const moduleKey = baseCopy.moduleKey
      const current = working.get(moduleKey) ?? ''
      // Fresh parse of the CURRENT page (earlier edits may have run).
      const fresh = splitPageBlocks({ moduleKey, source: current }).find(
        (block) => block.localKey === baseCopy.localKey,
      )
      const copy = fresh && {
        ...fresh,
        source: current.slice(fresh.start, fresh.end),
      }
      if (!copy) {
        errors.push(
          `${label}: unit not found on page "${moduleKey}" after re-parse.`,
        )
        continue
      }
      // The first edit of a unit must see exactly the bytes the model saw.
      if (
        !touchedUnits.has(`${unitId}@${moduleKey}`) &&
        copy.source !== baseCopy.source
      ) {
        errors.push(
          `${label}: unit changed on page "${moduleKey}" since it was read.`,
        )
        continue
      }
      let nextUnit: string
      if ('html' in edit) {
        const rootError = singleRootError(edit.html)
        if (rootError) {
          errors.push(`${label}: replacement html ${rootError}.`)
          continue
        }
        nextUnit = edit.html.trim()
      } else if ('insertAfter' in edit || 'insertBefore' in edit) {
        const inserted = (
          'insertAfter' in edit ? edit.insertAfter : edit.insertBefore
        ).trim()
        const insertErrors = htmlStructureErrors(inserted)
        if (
          !inserted ||
          insertErrors.length > 0 ||
          parseHtmlOutline(inserted).children.length === 0
        ) {
          errors.push(
            `${label}: inserted html must be complete element(s)${insertErrors.length ? ` (${insertErrors.slice(0, 3).join('; ')})` : ''}.`,
          )
          continue
        }
        nextUnit =
          'insertAfter' in edit
            ? `${copy.source}\n${inserted}`
            : `${inserted}\n${copy.source}`
      } else if ('remove' in edit) {
        nextUnit = ''
      } else {
        const found = locateFind(copy.source, edit.find)
        if (edit.all === true && found.length > 0) {
          nextUnit = spliceRanges(copy.source, found, edit.replace)
        } else if (found.length !== 1) {
          errors.push(
            found.length === 0
              ? `${label}: "find" text not found in the unit on page "${moduleKey}"${baseUnit.kind === 'shared' ? ` (this shared unit has page variants: send one edit per variant, addressed "${unitId}@<pages>", copying "find" from that variant)` : ''}.${closestText(copy.source, edit.find)}`
              : `${label}: "find" text occurs ${found.length} times in the unit on page "${moduleKey}"; include more surrounding text so it is unique.`,
          )
          continue
        } else {
          nextUnit = spliceRanges(copy.source, found, edit.replace)
        }
      }
      const beforeErrors = htmlStructureErrors(copy.source).length
      const afterErrors = htmlStructureErrors(nextUnit)
      if (afterErrors.length > beforeErrors) {
        errors.push(
          `${label}: result is not valid HTML (${afterErrors.slice(0, 3).join('; ')}).`,
        )
        continue
      }
      const scriptError =
        copy.tag === 'script' ? scriptSyntaxError(nextUnit) : undefined
      if (scriptError) {
        errors.push(`${label}: script no longer parses (${scriptError}).`)
        continue
      }
      const next = `${current.slice(0, copy.start)}${nextUnit}${current.slice(copy.end)}`
      working.set(moduleKey, next)
      touchedUnits.add(`${unitId}@${moduleKey}`)
      if (!touchedRanges.has(moduleKey)) touchedRanges.set(moduleKey, [])
      touchedRanges
        .get(moduleKey)
        ?.push({ start: baseCopy.start, end: baseCopy.end })
    }
  }

  notePreviousFailure()
  if (errors.length > 0) {
    return { ok: false, errors, failedEdits: [...failedEdits] }
  }

  const pages: AppliedPage[] = []
  for (const [moduleKey, after] of working) {
    const before = original.get(moduleKey) ?? ''
    if (after === before) continue
    if (!onlyRangesChanged(before, after, touchedRanges.get(moduleKey) ?? [])) {
      return {
        ok: false,
        errors: [
          `page "${moduleKey}": bytes outside the edited units changed.`,
        ],
      }
    }
    const brokenAnchors = brokenAnchorLinks(original, working, moduleKey)
    if (brokenAnchors.length > 0) {
      return {
        ok: false,
        errors: [
          `page "${moduleKey}": the edit removed link targets other links still use (${brokenAnchors.join(', ')}). Keep those ids or update the links in the same edit.`,
        ],
      }
    }
    const dead = newDeadLinks(before, after, moduleKeys)
    if (dead.length > 0) {
      return {
        ok: false,
        errors: [
          `page "${moduleKey}": new links point to pages that do not exist (${dead.join(', ')}). AI edits cannot create pages; link to an existing page or a section on this page.`,
        ],
      }
    }
    pages.push({ moduleKey, before, after })
  }
  if (pages.length === 0)
    return { ok: false, errors: ['The edits changed nothing.'] }
  return {
    ok: true,
    pages,
    unitIds: [...new Set(edits.map((edit) => edit.unit.split('@')[0] ?? ''))],
  }
}
