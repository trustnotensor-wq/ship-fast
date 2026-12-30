export type FinalStoryCopy = {
  premise: string
  chapters: readonly { narrative: string }[]
  closingAction: { detail: string }
}

export type StoryCopyFinding = {
  field: string
  code:
    | 'empty-prose'
    | 'single-grapheme-prose'
    | 'numeric-only-prose'
    | 'repeated-chapter-prose'
  repeatsField?: string
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const normalized = (value: string): string =>
  value.normalize('NFC').trim().replace(/\s+/gu, ' ')

/** Rejects degenerate copy; does not certify truth, relevance, depth or design quality. */
export const inspectFinalStoryCopy = (
  copy: FinalStoryCopy,
): StoryCopyFinding[] => {
  const findings: StoryCopyFinding[] = []
  const fields: [string, string][] = [
    ['premise', copy.premise],
    ...copy.chapters.map((chapter, index): [string, string] => [
      `chapters[${index}].narrative`,
      chapter.narrative,
    ]),
    ['closingAction.detail', copy.closingAction.detail],
  ]
  for (const [field, raw] of fields) {
    const value = normalized(raw)
    if (!value) {
      findings.push({ field, code: 'empty-prose' })
      continue
    }
    if ([...segmenter.segment(value.replace(/\s/gu, ''))].length === 1) {
      findings.push({ field, code: 'single-grapheme-prose' })
    }
    if (/\p{N}/u.test(value) && /^[\p{N}\p{P}\p{Z}\s+−=]+$/u.test(value)) {
      findings.push({ field, code: 'numeric-only-prose' })
    }
  }
  const seen = new Map<string, string>()
  copy.chapters.forEach((chapter, index) => {
    const value = normalized(chapter.narrative)
    const field = `chapters[${index}].narrative`
    if (value && seen.has(value)) {
      findings.push({
        field,
        code: 'repeated-chapter-prose',
        repeatsField: seen.get(value),
      })
    } else if (value) {
      seen.set(value, field)
    }
  })
  return findings
}

export const validateFinalStoryCopy = (copy: FinalStoryCopy): void => {
  const findings = inspectFinalStoryCopy(copy)
  if (findings.length) {
    throw new Error(
      `Story final copy: ${findings.map((finding) => `${finding.field}: ${finding.code}${finding.repeatsField ? ` (repeats ${finding.repeatsField})` : ''}`).join('; ')}`,
    )
  }
}
