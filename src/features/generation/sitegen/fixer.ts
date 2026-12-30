// fixer — dedicated repair agent. Input: broken HTML + confirmed findings +
// Jev-localized ranges. Output: structured edits [{start,end,code}] spliced
// by us — the model never rewrites the file, so it physically cannot touch
// code outside the fault ranges. Appends are expressed as ranges past EOF.
import type { ProviderUsage } from './usage.ts'
import { AI } from './ai.ts'
import type { FaultSpan } from './faults.ts'
const ai = new AI()

export interface Edit {
  start: number
  end: number
  code: string
}

// JSON Schema for structured output — OpenRouter response_format
const EDIT_SCHEMA = {
  type: 'object',
  required: ['edits'],
  properties: {
    edits: {
      type: 'array',
      items: {
        type: 'object',
        required: ['start', 'end', 'code'],
        properties: {
          start: { type: 'number' }, // 1-based line in the NUMBERED file
          end: { type: 'number' }, // inclusive; start > lastLine = append
          code: { type: 'string' }, // replacement text for [start,end]
          why: { type: 'string' },
        },
      },
    },
  },
  additionalProperties: false,
}

// minimum system prompt — the contract, not a style guide. Every token exists
// because a prior repair violated it.
const FIXER_SYS = `You repair a generated single-file HTML page. You receive: the file with line numbers, a list of confirmed defects, and the line ranges each defect lives in.

RULES (violating any rejects your entire output):
1. Output ONLY JSON: {"edits":[{"start":N,"end":M,"code":"..."}]}. No prose, no fences.
2. Edits may ONLY replace lines inside the allowed ranges, or append (start = lastLine+1). Everything outside ranges is byte-identical — no reformatting, no style changes, no renames.
3. Smallest fix that resolves the defect. If a defect needs an element that doesn't exist, add it inside the defect's range or append.
4. JS edits: never redeclare an existing identifier; never introduce prompt()/alert()/confirm(); every variable you reference must exist in scope; match the file's existing wiring pattern.
5. CSS edits: valid prop:value declarations only.
6. If a defect cannot be fixed within its range, omit it — do not guess outside the allowed lines.`

// fix — one call per heal round. allowedRanges comes from Jev localization;
// script/style appends are always allowed (they modify nothing existing).
export const fix = async (
  html: string,
  findings: string[],
  allowedRanges: FaultSpan[],
  opts?: { onUsage?: (usage: ProviderUsage | undefined) => void },
): Promise<string | null> => {
  const lines = html.split('\n')
  const numbered = lines.map((l, i) => `${i + 1}| ${l}`).join('\n')
  const rangesTxt = allowedRanges.length
    ? allowedRanges.map((s) => `L${s.start + 1}-${s.end}`).join(', ')
    : '(none localized — appends at end of <script>/<style> only)'
  const r = await ai
    .call(
      `${FIXER_SYS}\n\nDEFECTS:\n${findings.join('\n')}\n\nALLOWED RANGES: ${rangesTxt}\nAPPEND SITES: line ${lines.length + 1} (EOF)`,
      `FILE:\n${numbered.slice(0, 60000)}`,
      {
        maxTokens: 16000,
        reasoning: { enabled: false },
        schema: EDIT_SCHEMA,
        ...(opts?.onUsage ? { onUsage: opts.onUsage } : {}),
      },
    )
    .catch(() => null)
  if (!r) return null
  const edits: Edit[] | null = (() => {
    try {
      const j = JSON.parse(r.text)
      return Array.isArray(j?.edits) ? j.edits : null
    } catch {
      return null
    }
  })()
  if (!edits?.length) return null

  // enforce the contract ourselves — drop any edit outside the UNION of
  // allowed ranges (a fix may span several adjacent ranges) or past EOF
  const allowedLines = new Set<number>()
  for (const s of allowedRanges)
    for (let i = s.start + 1; i <= s.end; i++) allowedLines.add(i)
  const eof = lines.length + 1
  const ok = edits.filter(
    (e: Edit) =>
      e.start >= eof ||
      (e.start >= 1 &&
        e.end >= e.start &&
        (() => {
          for (let i = e.start; i <= e.end; i++)
            if (!allowedLines.has(i)) return false
          return true
        })()),
  )
  if (!ok.length) return null
  // apply bottom-up so line numbers stay valid
  ok.sort((a: Edit, b: Edit) => b.start - a.start)
  for (const e of ok)
    lines.splice(
      e.start - 1,
      Math.max(0, e.end - e.start + 1),
      ...e.code.split('\n'),
    )
  return lines.join('\n')
}
