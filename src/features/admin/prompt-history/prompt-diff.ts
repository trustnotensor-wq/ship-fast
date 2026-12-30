import { diffLines, diffWordsWithSpace } from 'diff'

export type Segment = { text: string; changed: boolean }
export type DiffCell = { line: number; segments: Segment[] } | null
export type DiffRow = {
  kind: 'row'
  changed: boolean
  left: DiffCell
  right: DiffCell
}
export type DiffGap = { kind: 'gap'; count: number }
export type DiffItem = DiffRow | DiffGap

const toLines = (value: string): string[] => {
  const lines = value.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

const plain = (text: string, changed: boolean): Segment[] => [{ text, changed }]

const pairSegments = (
  before: string,
  after: string,
): { left: Segment[]; right: Segment[] } => {
  const parts = diffWordsWithSpace(before, after)
  return {
    left: parts
      .filter((part) => !part.added)
      .map((part) => ({ text: part.value, changed: part.removed === true })),
    right: parts
      .filter((part) => !part.removed)
      .map((part) => ({ text: part.value, changed: part.added === true })),
  }
}

export const buildDiffRows = (before: string, after: string): DiffRow[] => {
  const parts = diffLines(before, after)
  const rows: DiffRow[] = []
  let leftLine = 0
  let rightLine = 0
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part.added && !part.removed) {
      for (const text of toLines(part.value)) {
        rows.push({
          kind: 'row',
          changed: false,
          left: { line: ++leftLine, segments: plain(text, false) },
          right: { line: ++rightLine, segments: plain(text, false) },
        })
      }
      continue
    }
    const removed = part.removed ? toLines(part.value) : []
    const pairedAdded = part.removed && parts[i + 1]?.added
    const added = part.added
      ? toLines(part.value)
      : pairedAdded
        ? toLines(parts[++i].value)
        : []
    for (let j = 0; j < Math.max(removed.length, added.length); j++) {
      const oldText = removed[j]
      const newText = added[j]
      const paired =
        oldText !== undefined && newText !== undefined
          ? pairSegments(oldText, newText)
          : null
      rows.push({
        kind: 'row',
        changed: true,
        left:
          oldText === undefined
            ? null
            : {
                line: ++leftLine,
                segments: paired?.left ?? plain(oldText, true),
              },
        right:
          newText === undefined
            ? null
            : {
                line: ++rightLine,
                segments: paired?.right ?? plain(newText, true),
              },
      })
    }
  }
  return rows
}

const CONTEXT_LINES = 3

export const collapseUnchanged = (rows: DiffRow[]): DiffItem[] => {
  const keep = rows.map(() => false)
  rows.forEach((row, index) => {
    if (!row.changed) return
    const end = Math.min(rows.length - 1, index + CONTEXT_LINES)
    for (let i = Math.max(0, index - CONTEXT_LINES); i <= end; i++)
      keep[i] = true
  })
  const items: DiffItem[] = []
  let hidden = 0
  rows.forEach((row, index) => {
    if (!keep[index]) {
      hidden++
      return
    }
    if (hidden) items.push({ kind: 'gap', count: hidden })
    hidden = 0
    items.push(row)
  })
  if (hidden) items.push({ kind: 'gap', count: hidden })
  return items
}

export const countChanges = (rows: DiffRow[]) => ({
  added: rows.filter((row) => row.changed && row.right).length,
  removed: rows.filter((row) => row.changed && row.left).length,
})
