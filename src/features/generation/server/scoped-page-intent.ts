import { requestsScrollStory } from '@/features/generation/server/story-agent'

export type ScopedPageIntent = {
  path: string
  scope: 'explicit' | 'unspecified' | 'ambiguous'
  mode: 'document' | 'scroll-story'
  pageBrief?: string
  sourceSpan?: { start: number; end: number }
}

const normalizeLabel = (value: string): string =>
  value.trim().replace(/\s+/g, ' ').toLowerCase()
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const labelsForRoute = (path: string): string[] => {
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return ['/', 'home']
  const humanize = (value: string): string => value.replace(/[-_]+/g, ' ')
  return [
    ...new Set([path, humanize(parts.join(' ')), humanize(parts.at(-1)!)]),
  ]
}

const scopedStoryRequest = (brief: string): boolean => {
  // An explicit local exclusion wins; no global story inference reaches this helper.
  if (
    /\b(?:no|not|never|without|avoid|don't|do not)\b[^.!?\n]{0,60}\b(?:scrollytelling|scroll[ -](?:driven|linked|scrubbed)|sticky\s+(?:images?|photos?|visuals?)|scroll\s+stor(?:y|ies))\b/i.test(
      brief,
    )
  )
    return false
  return (
    requestsScrollStory(brief) ||
    (/\bchapters?\b/i.test(brief) &&
      /\bsticky\s+(?:images?|photos?|visuals?)\b/i.test(brief) &&
      /\b(?:on|with|while)\s+scroll(?:ing)?\b/i.test(brief))
  )
}

/** Resolves only explicitly labelled page clauses; never invents a page brief. */
export const resolveScopedPageIntent = ({
  path,
  routes,
  brief,
}: {
  path: string
  routes: readonly string[]
  brief: string
}): ScopedPageIntent => {
  const unresolved = (
    scope: 'unspecified' | 'ambiguous',
  ): ScopedPageIntent => ({ path, scope, mode: 'document' })
  if (!routes.includes(path)) return unresolved('unspecified')
  const owners = new Map<string, Set<string>>()
  for (const route of new Set(routes)) {
    for (const label of labelsForRoute(route)) {
      const key = normalizeLabel(label)
      const paths = owners.get(key) ?? new Set<string>()
      paths.add(route)
      owners.set(key, paths)
    }
  }
  const alternatives = [...owners.keys()]
    .sort((a, b) => b.length - a.length)
    .map((label) => escapeRegex(label).replace(/ /g, '\\s+'))
    .join('|')
  const pattern = new RegExp(
    `(?:^|[.!?;]\\s+|\\n)\\s*(${alternatives})(?:\\s*:|\\s+(?:should|must|needs\\s+to)\\s+)`,
    'gi',
  )
  const quotedRanges = [
    ...brief.matchAll(/"[^"]*"|“[^”]*”|`[^`]*`|(?<![\w])'[^'\n]*'/g),
  ].map((match) => ({ start: match.index, end: match.index + match[0].length }))
  const headings: {
    paths: Set<string>
    contentStart: number
    headingStart: number
    sentenceEnd?: number
  }[] = []
  for (const match of brief.matchAll(pattern)) {
    const label = match[1]
    const offset = match[0].toLowerCase().lastIndexOf(label.toLowerCase())
    const headingStart = match.index + offset
    const contentStart = match.index + match[0].length
    const isModal = !match[0].trimEnd().endsWith(':')
    if (
      isModal &&
      quotedRanges.some(
        (range) => headingStart >= range.start && headingStart < range.end,
      )
    )
      continue
    const sentenceEnd = isModal
      ? /[.!?;](?=\s|$)/.exec(brief.slice(contentStart))
      : null
    headings.push({
      paths: owners.get(normalizeLabel(label))!,
      contentStart,
      headingStart,
      ...(sentenceEnd
        ? { sentenceEnd: contentStart + sentenceEnd.index + 1 }
        : {}),
    })
  }
  const matches = headings
    .map((heading, index) => ({ heading, index }))
    .filter(({ heading }) => heading.paths.has(path))
  if (!matches.length) return unresolved('unspecified')
  if (matches.length !== 1 || matches[0].heading.paths.size !== 1)
    return unresolved('ambiguous')
  const { heading, index } = matches[0]
  let start = heading.contentStart
  let end = Math.min(
    headings[index + 1]?.headingStart ?? brief.length,
    heading.sentenceEnd ?? brief.length,
  )
  while (start < end && /\s/.test(brief[start])) start++
  while (end > start && /\s/.test(brief[end - 1])) end--
  if (start === end) return unresolved('ambiguous')
  const pageBrief = brief.slice(start, end)
  return {
    path,
    scope: 'explicit',
    mode: scopedStoryRequest(pageBrief) ? 'scroll-story' : 'document',
    pageBrief,
    sourceSpan: { start, end },
  }
}
