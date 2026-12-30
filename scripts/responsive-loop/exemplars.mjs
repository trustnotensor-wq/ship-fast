/**
 * Learning without fine-tuning: the corpus of pages this engine has produced
 * that a browser confirmed render correctly at a phone width.
 *
 * Nothing here is authored. An exemplar earns its place by being measured
 * clean, so the store improves as the engine produces better output, and a
 * failure mode nobody anticipated is covered as soon as one good page shows
 * how it is handled. Selection is by site kind only — never by brief text —
 * so a new subject is served by structure, not by a lookalike.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'

/** Strip content, keep the layout skeleton — what we want carried across is
 *  structural discipline, never words, colours or imagery from another site. */
export function skeleton(html) {
  const body = html.slice(html.toLowerCase().indexOf('<body'))
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '<svg/>')
    .replace(/>[^<]{2,}</g, '>…<')
    .replace(/\s+/g, ' ')
    .replace(/(src|href|alt|content)="[^"]*"/gi, '')
    .trim()
}

export function loadExemplar(dir, kind) {
  if (!existsSync(dir)) return null
  const file = readdirSync(dir).find(
    (f) => f.startsWith(`${kind}--`) && f.endsWith('.html'),
  )
  if (!file) return null
  const raw = readFileSync(`${dir}/${file}`, 'utf8')
  return { file, skeleton: skeleton(raw).slice(0, 6000) }
}

export const EXEMPLAR_PREAMBLE =
  'Reference skeleton: a page of this same kind, produced by you earlier, which a browser confirmed renders correctly at 390px with nothing overlapping, cut off or crushed. Its words, colours, imagery and identity are irrelevant and must not be copied. Match only the structural discipline it demonstrates for making a layout of this shape survive a phone.'
