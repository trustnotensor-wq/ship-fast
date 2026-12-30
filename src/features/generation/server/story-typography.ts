import { parseHTML } from 'linkedom'
import type { StoryArtifact } from '@/features/generation/server/story-contract'

export const STORY_LOCAL_FONTS = {
  'swiss-sans': '\"Helvetica Neue\", Helvetica, Arial, sans-serif',
  'system-mono': '\"SFMono-Regular\", Consolas, \"Liberation Mono\", monospace',
} as const
export type StoryLocalFontId = keyof typeof STORY_LOCAL_FONTS
export type StoryFontRoles = Readonly<{
  display: StoryLocalFontId
  body: StoryLocalFontId
  label: StoryLocalFontId
}>
const swissRoles: StoryFontRoles = Object.freeze({
  display: 'swiss-sans',
  body: 'swiss-sans',
  label: 'system-mono',
})
const swissDirection =
  /\b(?:Swiss(?:[- ]style)?\s+typography|International\s+Typographic\s+Style)\b/i

/** Conservative host resolution: no generic sans/grotesk inference or cited style references. */
export const resolveExplicitStoryTypography = (
  brief: string,
): StoryFontRoles | undefined => {
  const unquoted = brief.replace(/"[^"\n]*"|“[^”\n]*”|`[^`\n]*`/g, '')
  const clauses = unquoted.split(/[.!?;\n]+/)
  // Conflicting role instructions remain unresolved, including explicit serif headings.
  const roleText = unquoted.replace(/\bsans[- ]serif\b/gi, 'sans')
  if (/\bserif\b/i.test(roleText)) return undefined
  if (
    clauses.some(
      (clause) =>
        /\b(?:avoid|without|not|never|don['’]t|instead\s+of|rather\s+than)\b/i.test(
          clause,
        ) &&
        /\b(?:Swiss|International\s+Typographic|sans|grotesk)\b/i.test(clause),
    )
  )
    return undefined
  const explicit = clauses.some(
    (clause) =>
      swissDirection.test(clause) &&
      !/\b(?:about|reference|references|quoted|quote|history|discuss|describes?|inspired\s+by)\b/i.test(
        clause,
      ) &&
      (/^\s*(?:please\s+)?(?:use|choose|apply|adopt|set)\b/i.test(clause) ||
        /^\s*typography\s*:/i.test(clause) ||
        /^\s*(?:minimal\s+)?(?:Swiss(?:[- ]style)?\s+typography|International\s+Typographic\s+Style)\s*$/i.test(
          clause,
        )),
  )
  return explicit ? swissRoles : undefined
}

/** Reuses the existing root-variable theme seam; no CSS/runtime/content rewriting. */
export const applyStoryTypography = (
  artifact: StoryArtifact,
  fonts?: StoryFontRoles,
): StoryArtifact => {
  if (fonts === undefined) return artifact
  const roles = ['display', 'body', 'label'] as const
  for (const role of roles)
    if (!Object.hasOwn(STORY_LOCAL_FONTS, fonts[role]))
      throw Error('Story typography: unsupported local font')
  const { document } = parseHTML(`<html><body>${artifact.markup}</body></html>`)
  const root = document.body.querySelector<HTMLElement>(
    ':scope > section#sf-story',
  )
  if (
    document.body.children.length !== 1 ||
    root?.tagName !== 'SECTION' ||
    root.id !== 'sf-story'
  )
    throw Error('Story typography: expected exactly one owned story section')
  for (const role of roles)
    root.style.setProperty(`--sf-${role}`, STORY_LOCAL_FONTS[fonts[role]])
  return { ...artifact, markup: root.outerHTML }
}
