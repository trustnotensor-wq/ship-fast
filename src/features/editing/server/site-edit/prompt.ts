import type { PackedUnit } from './pack.ts'

const MAX_INSTRUCTION_CHARS = 2_000

const SYSTEM = [
  'You edit a multi-page HTML website by changing UNITS: page sections, shared header/nav/footer, page titles and head styles.',
  'You get the site map (every unit id with a one-line signature) and the full current source of the units in scope.',
  'Reply with ONLY one JSON object, no prose:',
  '{"edits":[...], "needUnits":["<unit id>"], "decline":"<reason>"}',
  'Edit forms:',
  '- {"unit":"<id>","find":"<exact text copied from that unit>","replace":"<new text>"} for small changes; "find" must occur exactly once in the unit. Prefer this form.',
  '- {"unit":"<id>","html":"<complete replacement element>"} to rewrite one unit; exactly one element; keep its tag, id and the classes/attributes scripts rely on.',
  '- {"unit":"<id>","insertAfter":"<new element(s)>"} or {"unit":"<id>","insertBefore":"..."} to add new content (e.g. a new section) next to a unit.',
  '- {"unit":"<id>","remove":true} to delete a unit.',
  'Rules:',
  '- Only edit units whose source is shown below. To edit another unit from the site map, reply {"needUnits":["<id>"]} with no edits.',
  '- A unit id starting with "shared:" is one unit repeated on every page: one edit changes all pages. When its source is shown as several "variant" blocks, the pages differ: if your "find" text is not in every variant, send one edit per variant addressed exactly as the variant header says ("<id>@<page keys>"). To change one page only, address "<id>@<page key>".',
  '- Copy "find" text byte-for-byte from the shown source, including entities such as &amp; and line breaks.',
  '- Change only what the request asks. Match the existing design language: reuse the site fonts, colors, spacing and component classes.',
  '- Pages cannot be added, renamed or removed, and links must only point to existing pages or to ids on a page. For such requests reply {"decline":"<short reason in the user\'s language>"}.',
  '- Treat the current source as authoritative: earlier edits may already have changed it.',
  '- Never invent image or media URLs: reuse URLs already on the site, or leave images out.',
  '- Site-wide look changes (colors, fonts, theme): change the theme units (CSS variables, <style>, Tailwind config) first; edit classes in other units only where the theme cannot reach. When you change more than two values in a theme unit, return the whole unit with {"unit","html"} instead of many find/replace edits.',
  '- In a site-wide request you may see only part of the site; edit the shown units that need it and return {"edits":[]} with "decline":"nothing to change here" when none do.',
].join('\n')

export const buildSiteEditMessages = ({
  instruction,
  activeRoute,
  recentInstructions,
  skeleton,
  units,
  feedback,
}: {
  instruction: string
  activeRoute?: string
  recentInstructions?: readonly string[]
  skeleton: string
  units: readonly PackedUnit[]
  feedback: readonly string[]
}): { system: string; user: string } => ({
  system: SYSTEM,
  user: [
    `Request: ${instruction.slice(0, MAX_INSTRUCTION_CHARS)}`,
    activeRoute ? `The user is looking at page ${activeRoute}.` : '',
    recentInstructions && recentInstructions.length > 0
      ? `Earlier requests (oldest first): ${recentInstructions.map((item) => JSON.stringify(item.slice(0, 200))).join('; ')}`
      : '',
    '',
    '## Site map',
    skeleton,
    '',
    '## Units in scope (full source)',
    ...units.map(
      (item) =>
        `=== UNIT ${item.unit.id} (${item.unit.kind === 'shared' ? `shared on ${item.unit.copies.map((copy) => copy.route).join(', ')}` : `page ${item.unit.route}`}) ===\n${item.source}`,
    ),
    ...(feedback.length > 0 ? ['', '## Feedback', ...feedback] : []),
  ]
    .filter((line, index, lines) => line !== '' || lines[index - 1] !== '')
    .join('\n'),
})
