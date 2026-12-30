/**
 * Copy fidelity — generation-time checks on what the visitor will READ.
 *
 * Every earlier gate looked at structure (does the script parse, is there a
 * footer). None looked at the words, so pages shipped with mixed-script
 * tokens ("पohaहा", "সultan's"), raw template syntax ("${item.t}") in static
 * markup, copy in the wrong script, and prices in a foreign currency ("$" on
 * a Kathmandu tea shop). This module measures those defects on the visible
 * copy — text nodes, user-facing attributes, and the string literals of
 * inline scripts that render cards/menus at runtime — so the engine can
 * regenerate (script/template defects) or repair (currency) before shipping.
 */
import { parse } from 'acorn'
import { parseHTML } from 'linkedom'

import { scriptOfChar } from '@/features/localization/prompt-script'

import type { OutputLocale } from './locale-contract'

const COPY_ATTRIBUTES = ['alt', 'title', 'placeholder', 'aria-label']
// An input's placeholder is a format hint for an empty field, not a value the
// page claims ("+977 98XXXXXXXX" is correct UX), so value checks skip it.
const VALUE_ATTRIBUTES = ['alt', 'title', 'aria-label']
const NON_COPY_ELEMENTS =
  'script, style, noscript, template, svg, code, pre, [data-stock-media-attribution]'

type StringSpan = {
  start: number
  end: number
  /** source text for template chunks (raw), the string value for literals */
  value: string
  /** what the string evaluates to */
  cooked: string
  raw: boolean
}

/** String literals and template chunks of one JS source, with positions. */
const stringSpans = (source: string, module: boolean): StringSpan[] => {
  let tree: unknown
  try {
    tree = parse(source, {
      ecmaVersion: 'latest',
      sourceType: module ? 'module' : 'script',
    })
  } catch {
    return []
  }
  const spans: StringSpan[] = []
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!value || typeof value !== 'object') return
    const node = value as Record<string, unknown>
    if (
      node.type === 'Literal' &&
      typeof node.value === 'string' &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    )
      spans.push({
        start: node.start,
        end: node.end,
        value: node.value,
        cooked: node.value,
        raw: false,
      })
    if (
      node.type === 'TemplateElement' &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    ) {
      const cooked = (node.value as { cooked?: string | null } | undefined)
        ?.cooked
      spans.push({
        start: node.start,
        end: node.end,
        value: source.slice(node.start, node.end),
        cooked: cooked ?? source.slice(node.start, node.end),
        raw: true,
      })
    }
    for (const [key, child] of Object.entries(node))
      if (key !== 'loc') visit(child)
  }
  visit(tree)
  return spans
}

const inlineScripts = (
  html: string,
): Array<{ start: number; end: number; module: boolean }> => {
  const blocks: Array<{ start: number; end: number; module: boolean }> = []
  for (const match of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
  )) {
    const attrs = match[1] ?? ''
    // external scripts, and the platform's own injected runtimes
    if (/\bsrc\s*=|\bdata-ship-fast|\bid\s*=\s*["']?sf-/i.test(attrs)) continue
    const type = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1] ?? ''
    if (
      type &&
      !/^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i.test(
        type,
      )
    )
      continue
    const start = (match.index ?? 0) + match[0].indexOf('>') + 1
    blocks.push({
      start,
      end: start + (match[2] ?? '').length,
      module: /^module$/i.test(type),
    })
  }
  return blocks
}

/**
 * The visitor-facing part of a JS string, or null when it is code: markup
 * fragments are stripped, then a string counts as copy when it carries
 * non-ASCII letters, or reads as words (letters, spaces and sentence
 * punctuation only, with a capitalised word or at least three words) —
 * which excludes class lists, selectors, CSS values and scroll positions.
 */
const scriptStringCopy = (value: string): string | null => {
  const text = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[^>]*$/, ' ')
    .replace(/^[^<]*>/, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!/\p{L}/u.test(text)) return null
  // carries a non-ASCII letter (₹ or an emoji alone does not count)
  if (/\P{ASCII}/u.test(text.replace(/[^\p{L}]/gu, ''))) return text
  if (!/^[A-Za-z][A-Za-z0-9 ,.'’!?&-]*$/.test(text)) return null
  const words = text.split(' ').filter((word) => /[A-Za-z]{2,}/.test(word))
  return words.length >= 3 || (words.length >= 2 && /\b[A-Z][a-z]/.test(text))
    ? text
    : null
}

/** Copy strings a visitor can see: DOM text, copy attributes, JS strings. */
export const visibleCopy = (html: string): string[] => {
  const { markup, script } = copyBySource(html)
  return [...markup, ...script]
}

/**
 * Visible copy split by where it lives: `markup` (title, text nodes, copy
 * attributes) and `script` (strings in inline JS that render at runtime).
 */
export const copyBySource = (
  html: string,
  attributes: readonly string[] = COPY_ATTRIBUTES,
): { markup: string[]; script: string[] } => {
  const out: string[] = []
  const script: string[] = []
  // A space between adjacent tags keeps text of sibling elements apart
  // ("मेनू" + "इंदौर" must not read as one word).
  const { document } = parseHTML(html.replace(/></g, '> <'))
  const title = document.querySelector('title')?.textContent?.trim()
  if (title) out.push(title)
  for (const element of document.querySelectorAll(
    attributes.map((attribute) => `[${attribute}]`).join(','),
  ))
    for (const attribute of attributes) {
      const value = element.getAttribute(attribute)?.trim()
      if (value) out.push(value)
    }
  const body = document.body
  if (body) {
    for (const element of body.querySelectorAll(NON_COPY_ELEMENTS))
      element.remove()
    const text = body.textContent ?? ''
    for (const line of text.split(/\n+/)) {
      const trimmed = line.replace(/\s+/g, ' ').trim()
      if (trimmed) out.push(trimmed)
    }
  }
  for (const block of inlineScripts(html)) {
    const source = html.slice(block.start, block.end)
    for (const span of stringSpans(source, block.module)) {
      const value = scriptStringCopy(span.cooked)
      if (value) script.push(value)
    }
  }
  return { markup: out, script }
}

const WORD = /[\p{L}\p{M}]+/gu

/** Tokens whose letters come from more than one script ("पohaहा"). */
export const mixedScriptWords = (copy: string[]): string[] => {
  const found = new Set<string>()
  for (const text of copy)
    for (const word of text.match(WORD) ?? []) {
      const scripts = new Set<string>()
      for (const char of word) {
        const script = scriptOfChar(char)
        if (script) scripts.add(script)
      }
      if (scripts.size > 1) found.add(word)
    }
  return [...found]
}

// ${expr}, {{expr}}, JSX-style {item.name}, and a visible `.map(x =>`.
const TEMPLATE_LEAK =
  /\$\{[^}]{0,80}\}|\{\{[^}]{0,80}\}\}|\{[A-Za-z_$][\w$]*(?:\.[\w$]+)+\}|\.map\(\s*\(?[A-Za-z_$][\w$]*\)?\s*=>/g

// A filler value the model could not fill truthfully: masked digits
// ("+977-01-XXXXXXX", "044-2722xxxx") or an unset value printed as text.
const MASKED_DIGITS = /\p{Nd}[\p{Nd}\s-]*[xX]{3,}|[xX]{3,}[\s-]?\p{Nd}/gu
const UNSET_VALUE = /^(?:null|undefined|NaN)$/

/** Placeholder values visible to the visitor. */
export const placeholderValues = (html: string): string[] => {
  const found = new Set<string>()
  const { markup } = copyBySource(html, VALUE_ATTRIBUTES)
  for (const text of markup) {
    for (const masked of text.match(MASKED_DIGITS) ?? [])
      found.add(masked.trim())
    if (/\b(?:undefined|NaN)\b/.test(text)) found.add('undefined/NaN')
  }
  const { document } = parseHTML(html)
  for (const element of document.querySelectorAll('[alt],[title]'))
    for (const attribute of ['alt', 'title'])
      if (UNSET_VALUE.test(element.getAttribute(attribute)?.trim() ?? ''))
        found.add(`${attribute}="${element.getAttribute(attribute)}"`)
  return [...found]
}

/**
 * Brief place names (exact spelling, from the anchor) that never appear on
 * the page — the page either re-spelled the place ("मुंबाई" for "मुंबई",
 * "Jai Pur") or dropped it. Case- and normalization-insensitive.
 */
export const missingPlaceNames = (
  html: string,
  placeNames: readonly string[],
): string[] => {
  if (!placeNames.length) return []
  const copy = visibleCopy(html).join(' ').normalize('NFC').toLowerCase()
  // word-wise, so "Lakeside, Pokhara" satisfies "pokhara lakeside"
  return placeNames.filter((name) =>
    name
      .normalize('NFC')
      .toLowerCase()
      .split(/\s+/)
      .some((word) => word && !copy.includes(word)),
  )
}

/** Template syntax that reached visible markup instead of being evaluated. */
export const templateLeaks = (html: string): string[] => {
  const { document } = parseHTML(html.replace(/></g, '> <'))
  const body = document.body
  if (!body) return []
  for (const element of body.querySelectorAll(NON_COPY_ELEMENTS))
    element.remove()
  return [...new Set((body.textContent ?? '').match(TEMPLATE_LEAK) ?? [])]
}

/** Share of the copy's letters written in the locale's primary script. */
export const scriptShare = (copy: string[], script: string): number => {
  let total = 0
  let inScript = 0
  for (const text of copy)
    for (const char of text) {
      const charScript = scriptOfChar(char)
      if (!charScript) continue
      total++
      if (charScript === script) inScript++
    }
  return total === 0 ? 1 : inScript / total
}

const SUPPORTED_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : [],
)

// A currency marker immediately before or after a number. Markers are any
// Unicode currency symbol (\p{Sc}) or an ISO 4217 code known to the runtime.
const PRICE_MARKER =
  /(\p{Sc}|\b[A-Z]{3}\b)(?=[\s ]?\p{Nd})|(?<=\p{Nd}[\s ]?)(\p{Sc}|\b[A-Z]{3}\b)/gu

const foreignMarker = (marker: string, locale: OutputLocale): boolean => {
  if (locale.currencyForms.includes(marker)) return false
  if (/^[A-Z]{3}$/.test(marker)) return SUPPORTED_CURRENCIES.has(marker)
  return true
}

/** Price markers on the page that are not the brief's currency. */
export const foreignCurrencyMarkers = (
  copy: string[],
  locale: OutputLocale,
): string[] => {
  if (!locale.currencyCode) return []
  const found = new Set<string>()
  for (const text of copy)
    for (const match of text.matchAll(PRICE_MARKER)) {
      const marker = match[1] ?? match[2] ?? ''
      if (foreignMarker(marker, locale)) found.add(marker)
    }
  return [...found]
}

export type CopyFidelityIssues = {
  mixedScriptWords: string[]
  templateLeaks: string[]
  /** null when the locale is Latin-script (not measured). */
  scriptShare: number | null
  foreignCurrency: string[]
  placeholderValues: string[]
  /** Brief place names never spelled exactly on the page. */
  missingPlaceNames: string[]
}

/** Below this share of letters in the expected script, the page is in the wrong language. */
export const MIN_SCRIPT_SHARE = 0.6

export const inspectCopy = (
  html: string,
  locale: OutputLocale,
  placeNames: readonly string[] = [],
): CopyFidelityIssues => {
  const { markup, script } = copyBySource(html)
  const copy = [...markup, ...script]
  const primary = locale.scripts[0]
  const nonLatin = primary !== undefined && primary !== 'Latin'
  return {
    // Latin↔Latin "mixes" do not exist; any multi-script token is a defect,
    // but only non-Latin locales produce them in practice.
    mixedScriptWords: mixedScriptWords(copy),
    templateLeaks: templateLeaks(html),
    // Measured on markup plus the script strings that carry non-ASCII
    // letters: English-looking JS strings are too often code (font names,
    // config) to count against the page's language.
    scriptShare: nonLatin
      ? scriptShare(
          [...markup, ...script.filter((text) => /\P{ASCII}/u.test(text))],
          primary,
        )
      : null,
    foreignCurrency: foreignCurrencyMarkers(copy, locale),
    placeholderValues: placeholderValues(html),
    missingPlaceNames: missingPlaceNames(html, placeNames),
  }
}

/**
 * Issues that warrant regenerating the page (not repairable in place),
 * phrased as a REGEN NOTE for the model. Empty = ship it.
 */
export const regenerationNotes = (
  issues: CopyFidelityIssues,
  locale: OutputLocale,
): string[] => {
  const notes: string[] = []
  if (issues.scriptShare !== null && issues.scriptShare < MIN_SCRIPT_SHARE)
    notes.push(
      `only ${Math.round(issues.scriptShare * 100)}% of the visible copy was in ${locale.scripts[0]} script — write ALL copy in ${locale.languageName}`,
    )
  if (issues.mixedScriptWords.length)
    notes.push(
      `words mixed Latin letters into ${locale.scripts[0] ?? 'the'} script (${issues.mixedScriptWords.slice(0, 5).join(', ')}) — write each word entirely in one script, correctly spelled`,
    )
  if (issues.templateLeaks.length)
    notes.push(
      `raw template syntax was visible on the page (${issues.templateLeaks.slice(0, 3).join(', ')}) — static markup holds literal text; render data with JS`,
    )
  if (issues.placeholderValues.length)
    notes.push(
      `placeholder values were visible (${issues.placeholderValues.slice(0, 3).join(', ')}) — write a complete, plausible value or leave the field out`,
    )
  if (issues.missingPlaceNames.length)
    notes.push(
      `the brief's place name was never spelled exactly as the brief writes it (${issues.missingPlaceNames.map((name) => `"${name}"`).join(', ')}) — use that exact spelling in the brand or hero and the address`,
    )
  return notes
}

/** Fewer is better; used to keep the better of two attempts. */
export const issueWeight = (
  issues: CopyFidelityIssues,
  locale: OutputLocale,
): number =>
  regenerationNotes(issues, locale).length * 100 +
  issues.mixedScriptWords.length +
  issues.templateLeaks.length +
  issues.placeholderValues.length +
  issues.missingPlaceNames.length

const replaceMarkers = (text: string, locale: OutputLocale): string => {
  const symbol = locale.currencyForms[0]
  if (!symbol) return text
  return text.replace(PRICE_MARKER, (marker) =>
    foreignMarker(marker, locale) ? symbol : marker,
  )
}

/**
 * Deterministic currency repair: rewrite foreign price markers to the brief's
 * currency in text nodes and inline-script string literals. Markup, code and
 * attributes are untouched; the document is never re-serialized.
 */
export const repairCurrency = (
  html: string,
  locale: OutputLocale,
): { html: string; replaced: number } => {
  if (!locale.currencyCode || !locale.currencyForms.length)
    return { html, replaced: 0 }
  let replaced = 0
  const edits: Array<{ start: number; end: number; value: string }> = []
  const scripts = inlineScripts(html)
  for (const block of scripts) {
    const source = html.slice(block.start, block.end)
    for (const span of stringSpans(source, block.module)) {
      let next = replaceMarkers(span.value, locale)
      // Prices assembled in code: '$' + item.price, or `$${item.price}` —
      // the marker is a literal of its own or ends a template chunk that is
      // followed by an interpolation.
      const lone = /^\s*(\p{Sc}|[A-Z]{3})\s*$/u.exec(next)?.[1]
      // An ISO code literal may feed Intl.NumberFormat({ currency }) — it is
      // replaced by the ISO code (never a symbol, which would throw).
      if (lone && foreignMarker(lone, locale))
        next = next.replace(
          lone,
          /^[A-Z]{3}$/.test(lone)
            ? (locale.currencyCode ?? lone)
            : locale.currencyForms[0],
        )
      const trailing = /(\p{Sc})$/u.exec(next)?.[1]
      if (
        span.raw &&
        trailing &&
        source.startsWith('${', span.end) &&
        foreignMarker(trailing, locale)
      )
        next = next.slice(0, -trailing.length) + locale.currencyForms[0]
      if (next === span.value) continue
      replaced++
      edits.push({
        start: block.start + span.start,
        end: block.start + span.end,
        value: span.raw ? next : JSON.stringify(next).replace(/</g, '\\u003c'),
      })
    }
  }
  // Text between tags, outside <script>/<style>.
  const skip = [
    ...scripts.map((block) => [block.start, block.end] as const),
    ...[...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)].map(
      (match) =>
        [match.index ?? 0, (match.index ?? 0) + match[0].length] as const,
    ),
  ]
  for (const match of html.matchAll(/>([^<]+)</g)) {
    const start = (match.index ?? 0) + 1
    const end = start + (match[1] ?? '').length
    if (skip.some(([from, to]) => start >= from && end <= to)) continue
    const text = match[1] ?? ''
    const next = replaceMarkers(text, locale)
    if (next === text) continue
    replaced++
    edits.push({ start, end, value: next })
  }
  const out = edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, edit) =>
        text.slice(0, edit.start) + edit.value + text.slice(edit.end),
      html,
    )
  return { html: out, replaced }
}
