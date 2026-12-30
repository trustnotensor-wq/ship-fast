import { findTextRangesInHtml } from '../../../../../convex/lib/edit_helpers'
import type { UnitEdit } from './apply.ts'
import type { Scope } from './scope.ts'
import { parseExplicitReplacement } from './request-text.ts'
import type { SiteGraph, SiteUnit } from './units.ts'

export { parseExplicitReplacement }

/**
 * Deterministic recipes (pixel's "recipes instead of model calls"): explicit
 * requests resolve to unit edits by exact phrase rules and index lookups —
 * no model call. Every recipe is conservative: anything ambiguous returns
 * `undefined` and the request goes to the model with the same scope.
 */

export type Recipe = {
  name: 'explicit-text' | 'phone-number'
  edits: UnitEdit[]
  evidence: string
}

const escapeHtmlText = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Pure-text occurrences of `text` in a unit (ranges containing no markup). */
const textOccurrences = (unit: SiteUnit, text: string) => {
  const source = unit.copies[0]?.source ?? ''
  if (unit.tag === 'script' || unit.tag === 'style') return []
  return findTextRangesInHtml(source, text).map((range) => ({
    ...range,
    raw: source.slice(range.start, range.end),
  }))
}

const explicitText = (graph: SiteGraph, scope: Scope, instruction: string) => {
  const pair = parseExplicitReplacement(instruction)
  if (
    !pair ||
    pair.from.length < 2 ||
    /[<>]/.test(pair.to) ||
    pair.from === pair.to
  ) {
    return undefined
  }
  const inScope = new Set(
    scope.targets
      .filter((target) => target.tier !== 'P2')
      .map((target) => target.unitId),
  )
  const hits = graph.units
    .filter((unit) => inScope.has(unit.id))
    .map((unit) => ({ unit, occurrences: textOccurrences(unit, pair.from) }))
    .filter(({ occurrences }) => occurrences.length > 0)
  // Exactly one unit, one occurrence, and the occurrence is plain text.
  if (hits.length !== 1) return undefined
  const [hit] = hits
  if (!hit || hit.occurrences.length !== 1) return undefined
  const [occurrence] = hit.occurrences
  if (!occurrence || /[<>]/.test(occurrence.raw)) return undefined
  // A shared unit's copies must all carry the same raw text.
  if (
    hit.unit.copies.some(
      (copy) => copy.source.split(occurrence.raw).length !== 2,
    )
  ) {
    return undefined
  }
  const source = hit.unit.copies[0]?.source ?? ''
  // Widen the find to include neighbouring characters so it is unique.
  let start = occurrence.start
  let end = occurrence.end
  while (
    source.split(source.slice(start, end)).length > 2 &&
    (start > 0 || end < source.length)
  ) {
    start = Math.max(0, start - 8)
    end = Math.min(source.length, end + 8)
  }
  const find = source.slice(start, end)
  const replace = `${source.slice(start, occurrence.start)}${escapeHtmlText(pair.to)}${source.slice(occurrence.end, end)}`
  return {
    name: 'explicit-text',
    edits: [{ unit: hit.unit.id, find, replace }],
    evidence: `"${pair.from}" -> "${pair.to}" found once, in ${hit.unit.id}`,
  } satisfies Recipe
}

const PHONE_IN_TEXT = /\+?\d[\d\s().-]{6,}\d/g
const digitsOf = (value: string) => value.replace(/\D/g, '')
const isPhoneDigits = (digits: string) =>
  digits.length >= 8 && digits.length <= 15

const PHONE_WORDS =
  /\b(phone|mobile|number|contact number|call|whatsapp|tel)\b|फ़ोन|फोन|नंबर|मोबाइल|नम्बर/i

/**
 * Phone numbers a page shows or dials: formatted numbers in visible text,
 * `tel:` / `wa.me/` link targets and digit strings in script literals. Never
 * attribute noise such as image ids or SVG coordinates.
 */
const phoneForms = (source: string): string[] => {
  const forms = new Set<string>()
  const text = source
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, (block) =>
      block.startsWith('<script') ? block : ' ',
    )
    .replace(/<[^>]*>/g, (tag) =>
      [
        ...tag.matchAll(
          /(?:tel:|wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\+?\d+)/gi,
        ),
      ]
        .map((match) => ` ${match[1] ?? ''} `)
        .join(''),
    )
  for (const match of text.matchAll(PHONE_IN_TEXT)) {
    const form = match[0].trim()
    if (!isPhoneDigits(digitsOf(form))) continue
    // A run of digits glued to letters/underscores is an id, not a number.
    const before = text[(match.index ?? 0) - 1] ?? ''
    if (/[\w/=]/.test(before) && !form.startsWith('+')) continue
    forms.add(form)
  }
  return [...forms]
}

const countOf = (haystack: string, needle: string) =>
  needle ? haystack.split(needle).length - 1 : 0

/**
 * "change the (footer) phone number to +91 99999 11111": when the scoped
 * units show exactly one distinct phone number, replace every form of it
 * everywhere on the site (a business has one number: a stale copy on another
 * page is a bug). Formatted forms take the number as the user wrote it;
 * compact forms (tel:, wa.me, script strings) keep their country code.
 */
const phoneNumber = (graph: SiteGraph, scope: Scope, instruction: string) => {
  if (!PHONE_WORDS.test(instruction)) return undefined
  const requested = [...instruction.matchAll(PHONE_IN_TEXT)]
    .map((match) => match[0].trim())
    .filter(
      (value) => isPhoneDigits(digitsOf(value)) || digitsOf(value).length >= 7,
    )
  if (requested.length !== 1) return undefined
  const display = requested[0] ?? ''
  const newDigits = digitsOf(display)
  const scoped = new Set(
    scope.targets
      .filter((target) => target.tier !== 'P2')
      .map((target) => target.unitId),
  )
  const numbers = new Set<string>()
  for (const unit of graph.units) {
    if (!scoped.has(unit.id)) continue
    for (const copy of unit.copies) {
      for (const form of phoneForms(copy.source))
        numbers.add(digitsOf(form).slice(-10))
    }
  }
  if (numbers.size !== 1) return undefined
  const [target = ''] = [...numbers]
  const replacementFor = (form: string) => {
    if (/[\s().-]/.test(form)) return display
    const oldDigits = digitsOf(form)
    const prefix =
      oldDigits.length > newDigits.length
        ? oldDigits.slice(0, oldDigits.length - newDigits.length)
        : ''
    return `${form.startsWith('+') ? '+' : ''}${prefix}${newDigits}`
  }
  const edits: UnitEdit[] = []
  for (const unit of graph.units) {
    const formsByCopy = unit.copies.map((copy) => ({
      copy,
      forms: phoneForms(copy.source).filter(
        (form) => digitsOf(form).slice(-10) === target,
      ),
    }))
    const allForms = new Set(formsByCopy.flatMap(({ forms }) => forms))
    for (const form of allForms) {
      const everyCopy = formsByCopy.every(
        ({ copy }) => countOf(copy.source, form) > 0,
      )
      const addresses =
        unit.kind === 'shared' && !everyCopy
          ? formsByCopy
              .filter(({ copy }) => countOf(copy.source, form) > 0)
              .map(({ copy }) => `${unit.id}@${copy.moduleKey}`)
          : [unit.id]
      for (const address of addresses) {
        edits.push({
          unit: address,
          find: form,
          replace: replacementFor(form),
          all: true,
        })
      }
    }
  }
  if (edits.length === 0) return undefined
  return {
    name: 'phone-number',
    edits,
    evidence: `one phone number in scope (…${target}); ${edits.length} edit(s) across the site`,
  } satisfies Recipe
}

export const resolveRecipe = (
  graph: SiteGraph,
  scope: Scope,
  instruction: string,
): Recipe | undefined =>
  scope.wholeSite
    ? undefined
    : (phoneNumber(graph, scope, instruction) ??
      explicitText(graph, scope, instruction))
