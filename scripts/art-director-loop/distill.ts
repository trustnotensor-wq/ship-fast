/**
 * distill — turn Kimi's judgments into ONE edit of a rubric category entry
 * (HERO PATTERN / DO / DON'T in src/features/generation/sitegen/rubric.ts).
 *
 * The editor sees the category's current entry, the non-pass findings for one
 * target directive (fresh loop results first, then historical judgments) and
 * the edits already measured and rejected for that directive.
 *
 * Loop v1/v2 appended free-standing rules instead; across three runs they
 * either were not followed (HTML unchanged) or lost to the category entry
 * already in the prompt — see specs/art-director-feedback-loop.md.
 */
import type {
  JudgeFinding,
  JudgeDirectiveId,
} from '@/features/generation/server/llm-vision-judge'
import type { Category } from '@/features/generation/sitegen/rubric'

// Kimi K3 via Wafer — same provider/base URL as the production judge's
// `wafer` option (src/features/generation/server/llm-vision-judge.ts); the
// Kimi coding key's 5-hour quota cannot sustain a loop.
const KIMI_URL = 'https://pass.wafer.ai/v1/chat/completions'
const KIMI_MODEL = 'Kimi-K3'

export type JudgedSample = {
  brief: string
  score: number
  findings: JudgeFinding[]
  suggestion: string
}

// ─── category-entry edits (loop v3) ────────────────────────────────────────

export type CategoryField = 'hero' | 'activate' | 'suppress'

export type CategoryEdit = {
  category: string
  target: JudgeDirectiveId
  field: CategoryField
  text: string
  rationale: string
}

const FIELD_LABEL: Record<CategoryField, string> = {
  hero: 'HERO PATTERN',
  activate: 'DO',
  suppress: "DON'T",
}

const EDIT_PROMPT = `You tune one entry of the per-category rubric in the system prompt of an AI engine that generates single-file HTML homepages from arbitrary user briefs (any language, any subject). The entry is rendered as:
HERO PATTERN: <hero>
DO: <activate>
DON'T: <suppress>
A strict vision judge reviewed screenshots of recent outputs of this category.

Rewrite exactly ONE field so the next generations fail the TARGET directive less.
- Keep the field's compact style: short clauses separated by " | ", no prose.
- Keep what still works; change or add only what addresses the target failures. At most 1.4x the current field length (a new hero field: at most 160 characters).
- Concrete and checkable in the HTML/CSS (composition, contrast, scrims, clamp(), overflow, section completeness, image roles).
- GENERAL for the whole category: never name a brand, cuisine, city, language or product from the evidence.
- The engine receives real stock photo URLs and must keep using them: never forbid photography or <img>, never make it reuse one photo for different items.
- Do not repeat an idea listed under REJECTED.

Respond with ONLY JSON: {"field": "hero" | "activate" | "suppress", "text": "<the complete new field text>", "rationale": "<max 40 words>"}`

const isField = (v: unknown): v is CategoryField =>
  v === 'hero' || v === 'activate' || v === 'suppress'

export const proposeCategoryEdit = async (input: {
  category: string
  entry: Category
  target: JudgeDirectiveId
  samples: JudgedSample[]
  rejected: string[]
}): Promise<CategoryEdit> => {
  const apiKey = process.env.WAFER_API_KEY?.trim()
  if (!apiKey) throw new Error('WAFER_API_KEY not set')
  const findings = input.samples
    .flatMap((s) => s.findings)
    .filter((f) => f.directive === input.target && f.verdict !== 'pass')
    .map((f) => `[${f.verdict}] ${f.detail}`)
    .slice(0, 40)
  const user = [
    `CATEGORY: ${input.category}`,
    `CURRENT ENTRY:\nHERO PATTERN: ${input.entry.hero ?? '(none)'}\nDO: ${input.entry.activate}\nDON'T: ${input.entry.suppress}`,
    `TARGET DIRECTIVE: ${input.target}`,
    `RECENT ${input.target} FINDINGS (${findings.length} non-pass):\n${findings.join('\n')}`,
    input.rejected.length
      ? `REJECTED (measured, did not help):\n${input.rejected.map((r) => `- ${r}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n')
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(KIMI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: KIMI_MODEL,
        messages: [
          { role: 'system', content: EDIT_PROMPT },
          { role: 'user', content: user },
        ],
        temperature: 0.7,
        max_tokens: 2_000,
      }),
      signal: AbortSignal.timeout(120_000),
    })
    if (!res.ok) continue
    const data: { choices?: { message?: { content?: unknown } }[] } =
      await res.json()
    const match = String(data.choices?.[0]?.message?.content ?? '').match(
      /\{[\s\S]*\}/,
    )
    if (!match) continue
    try {
      const parsed: unknown = JSON.parse(match[0])
      if (typeof parsed !== 'object' || parsed === null) continue
      const field: unknown = Reflect.get(parsed, 'field')
      const text: unknown = Reflect.get(parsed, 'text')
      const rationale: unknown = Reflect.get(parsed, 'rationale')
      if (!isField(field) || typeof text !== 'string' || !text.trim()) continue
      return {
        category: input.category,
        target: input.target,
        field,
        text: text.trim(),
        rationale: typeof rationale === 'string' ? rationale : '',
      }
    } catch {
      continue
    }
  }
  throw new Error('editor returned no usable category edit after 3 attempts')
}

export const describeEdit = (edit: CategoryEdit): string =>
  `${edit.category}.${FIELD_LABEL[edit.field]} := ${edit.text}`
