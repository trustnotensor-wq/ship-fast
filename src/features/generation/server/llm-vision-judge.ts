/**
 * LLM Vision Judge — a vision-model judge for generated preview screenshots.
 *
 * After a generation completes, up to three full-width screens of the page
 * (src/features/generation/server/judge-frames.ts; the Slack thumbnail is only
 * the fallback) are judged against the user's brief and the art-director
 * directives the engine was told to follow, using canonical directive ids
 * (`JUDGE_DIRECTIVES`) so verdicts aggregate. The verdict (score, per-directive findings, a suggested
 * system-prompt adjustment) is persisted in Convex (`llmVisionJudges`) and
 * reported as a Slack thread reply.
 *
 * The judge is analysis-only: every failure path returns `skipped` and never
 * throws into the generation flow. Provider and model come from the
 * `llmVisionJudge.*` feature flags.
 */
import { createLogger } from '@/lib/logger'
import type { LlmVisionJudgeConfig } from '../../../../convex/lib/feature_flags'

const log = createLogger('llm-vision-judge')

/**
 * Base URLs are plain consts, not env vars: endpoints are code, and the user
 * flips them in source when the provider changes. Keys come from Infisical.
 */
// The Moonshot key (sk-kimi-…) is a Kimi coding-platform key: it 401s on
// api.moonshot.ai and authenticates against api.kimi.ai/coding/v1 (verified
// 2026-10-08, vision input confirmed on model k3).
const MOONSHOT_BASE_URL = 'https://api.kimi.ai/coding/v1'
const WAFER_BASE_URL = 'https://pass.wafer.ai/v1'

const PROVIDER_AUTH: Record<
  LlmVisionJudgeConfig['provider'],
  {
    baseUrl: string
    envKey: 'MOONSHOT_API_KEY' | 'WAFER_API_KEY'
    temperature: number
  }
> = {
  // Kimi coding endpoint rejects any temperature other than 1
  // (verified: "invalid temperature: only 1 is allowed for this model").
  moonshot: {
    baseUrl: MOONSHOT_BASE_URL,
    envKey: 'MOONSHOT_API_KEY',
    temperature: 1,
  },
  wafer: { baseUrl: WAFER_BASE_URL, envKey: 'WAFER_API_KEY', temperature: 0.2 },
}

const REQUEST_TIMEOUT_MS = 60_000

export type JudgeVerdict = 'pass' | 'warn' | 'fail'

export type JudgeFinding = {
  directive: JudgeDirectiveId
  verdict: JudgeVerdict
  detail: string
}

export type LlmVisionJudgeVerdict = {
  score: number
  findings: JudgeFinding[]
  suggestion: string
  promptTokens: number
  completionTokens: number
}

export type LlmVisionJudgeResult =
  | { status: 'judged'; verdict: LlmVisionJudgeVerdict }
  | { status: 'skipped'; reason: string }

/**
 * Canonical directive ids. The judge must answer with exactly these ids so
 * verdicts aggregate across runs (v1 free-text names split one directive into
 * 4-5 spellings — "Brief match" / "brief-match" / "matches-brief" — which made
 * fail counts, and any feedback loop built on them, meaningless).
 */
export const JUDGE_DIRECTIVES = [
  'text_legibility',
  'layout_integrity',
  'imagery_integrity',
  'no_placeholders',
  'stock_role',
  'data_tool_no_photos',
  'craft',
  'brief_match',
] as const

export type JudgeDirectiveId = (typeof JUDGE_DIRECTIVES)[number] | 'other'

const buildJudgeRubric = (frameCount: number) => {
  const coverage =
    frameCount > 1
      ? `You receive ${frameCount} screenshots of ONE page at 1280px wide: image 1 is the first screen, the next images continue further down the same page. Judge the whole page.`
      : 'You receive ONE screenshot: the first screen (above the fold) of the page. Content below the fold is NOT visible — never fail brief_match only because later sections are not shown; judge whether the first screen sets up the right site kind, subject and tone. A first screen with nothing subject-specific (only a generic or unrelated photo, an empty hero, an empty app shell) IS a brief_match fail.'
  return `You are a strict art director reviewing a website that an AI engine just generated from a user's brief. ${coverage}

Check EVERY directive below and return one finding per id (use these ids verbatim):
- text_legibility: every text block, nav item and CTA is readable against the actual pixels beneath it. Look hard for low-contrast text: dark-on-dark or light-on-light nav/sidebar items, thin text on busy photos without a gradient scrim, washed-out captions.
- layout_integrity: no text colliding with or overlapping other text, logos or nav; no headline, card or table cut off by the viewport edge (left or right); nothing overflowing its container; no unintended large empty voids (an empty main content area or a mostly blank screen is a fail).
- imagery_integrity: imagery uses the right aspect ratio, is never stretched, wrongly cropped or pixelated.
- no_placeholders: no placeholder images, broken image icons, grey boxes, lorem ipsum, or unsubstituted tokens (e.g. a logo reading "REPLACE", "{{name}}", "Brand"). A coloured tile carrying the item's own name is the intended treatment for a named product without its own photo, not a placeholder.
- stock_role: stock photos are atmospheric support only — never the named product, the persistent hero object, the logo or the package; photos must fit the brief's subject and place. (pass if no stock is used)
- data_tool_no_photos: dashboards / CRMs / admin tools contain no photos. (pass if not a data tool)
- craft: composition, spacing, type hierarchy, color coherence — art-directed rather than a generic template. Default patterns (dark admin shell with a row of KPI cards, centred headline + two buttons, headline beside a stock photo) are templated: craft is at best warn unless something distinctive is added.
- brief_match: right site kind, subject, language and tone for the brief.

Ignore the small hollow circle near the centre of the screen: it is the page's custom mouse cursor, not page content.
The screenshots are scroll positions of a page with intended scroll effects. A horizontal gallery track running past the viewport edge, stacked cards where earlier cards peek out behind the current one, and a pinned section held while the page scrolls are by design, not layout defects. Still fail text that is cut off inside a card, cards whose text collides, and voids with no section at all.

Score 0-10 with this calibration:
- 9-10: striking, distinctive art direction with zero defects.
- 7-8: polished and on-brief, at most minor warns.
- 5-6: competent but generic/templated (e.g. a clean but stock dashboard or landing layout), or one clear defect.
- 3-4: several defects, or the right subject executed poorly.
- 0-2: broken, empty, or off-brief.
Any "fail" finding caps the score at 6; two or more fails cap it at 4.

Respond with ONLY a JSON object:
{"score": <number 0-10>, "findings": [{"directive": "<one id from the list>", "verdict": "pass|warn|fail", "detail": "<max 20 words, name the exact element>"}], "suggestion": "<one concrete, GENERAL rule to add to the generation system prompt that would prevent the worst issue on any site (not specific to this brief); empty string if nothing needs fixing>"}`
}

// ─── Response parsing (unknown in, validated — never cast) ────────────────

type ChatCompletionsResponse = {
  choices?: { message?: { content?: unknown } }[]
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
}

function isVerdict(value: unknown): value is JudgeVerdict {
  return value === 'pass' || value === 'warn' || value === 'fail'
}

// Map the judge's label onto a canonical id. Exact ids pass through; legacy
// free-text labels (v1 rubric, or a model that drifts) are keyword-matched.
const DIRECTIVE_KEYWORDS: [JudgeDirectiveId, RegExp][] = [
  ['data_tool_no_photos', /data.?tool|dashboard|no.?photos/i],
  ['no_placeholders', /placeholder|grey box|broken|lorem|token/i],
  ['stock_role', /stock|hero object|logo|package/i],
  ['text_legibility', /text|legib|contrast|readab|scrim/i],
  ['layout_integrity', /layout|overlap|collid|clip|overflow/i],
  ['imagery_integrity', /imag|photo|aspect|stretch|pixel/i],
  ['brief_match', /brief|subject|tone|site.?kind/i],
  ['craft', /craft|composition|typograph|spacing|art.?direct/i],
]

export function normalizeDirective(label: string): JudgeDirectiveId {
  const id = label
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  const exact = JUDGE_DIRECTIVES.find((d) => d === id)
  if (exact) return exact
  return DIRECTIVE_KEYWORDS.find(([, re]) => re.test(label))?.[0] ?? 'other'
}

function parseFindings(value: unknown): JudgeFinding[] {
  if (!Array.isArray(value)) return []
  const findings: JudgeFinding[] = []
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue
    const candidate = raw as Record<string, unknown>
    if (typeof candidate.directive !== 'string') continue
    if (!isVerdict(candidate.verdict)) continue
    findings.push({
      directive: normalizeDirective(candidate.directive),
      verdict: candidate.verdict,
      detail:
        typeof candidate.detail === 'string'
          ? candidate.detail.slice(0, 300)
          : '',
    })
    if (findings.length >= JUDGE_DIRECTIVES.length + 2) break
  }
  return findings
}

function parseJudgeResponse(text: string): LlmVisionJudgeVerdict | null {
  const jsonMatch = text.match(/\{[\s\S]*\}/)
  if (!jsonMatch) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonMatch[0])
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const obj = parsed as Record<string, unknown>
  const score = typeof obj.score === 'number' ? obj.score : Number.NaN
  if (!Number.isFinite(score)) return null
  return {
    score: Math.max(0, Math.min(10, score)),
    findings: parseFindings(obj.findings),
    suggestion:
      typeof obj.suggestion === 'string' ? obj.suggestion.slice(0, 2_000) : '',
    promptTokens: 0,
    completionTokens: 0,
  }
}

// ─── Public API ───────────────────────────────────────────────────────────

export async function judgeGeneratedPreview(input: {
  sessionId: string
  prompt: string
  png: Uint8Array
  /** Further screens of the same page, top to bottom, after `png`. */
  belowFold?: Uint8Array[]
  config: LlmVisionJudgeConfig
}): Promise<LlmVisionJudgeResult> {
  const auth = PROVIDER_AUTH[input.config.provider]
  const apiKey = process.env[auth.envKey]
  if (!apiKey || apiKey.trim().length === 0) {
    return { status: 'skipped', reason: `missing_${auth.envKey}` }
  }
  if (input.png.byteLength === 0) {
    return { status: 'skipped', reason: 'empty_png' }
  }

  // OpenAI-compatible chat/completions with a multimodal content array —
  // same pattern as src/routes/api/flywheel/screen.ts visionScore().
  const toDataUrl = (png: Uint8Array) => {
    if (typeof Buffer !== 'undefined') {
      return `data:image/png;base64,${Buffer.from(png).toString('base64')}`
    }
    let binary = ''
    for (const byte of png) binary += String.fromCharCode(byte)
    return `data:image/png;base64,${btoa(binary)}`
  }
  const frames = [input.png, ...(input.belowFold ?? [])].filter(
    (frame) => frame.byteLength > 0,
  )

  const brief = input.prompt.slice(0, 1_500)
  try {
    const res = await fetch(`${auth.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: input.config.model,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${buildJudgeRubric(frames.length)}\n\nUser brief: "${brief}"`,
              },
              ...frames.map((frame) => ({
                type: 'image_url' as const,
                image_url: { url: toDataUrl(frame) },
              })),
            ],
          },
        ],
        temperature: auth.temperature,
        // 800 truncated longer verdicts mid-JSON (unparsed_response skips)
        max_tokens: 2_000,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      log.warn('vision_judge_http_error', {
        sessionId: input.sessionId,
        status: res.status,
        body: body.slice(0, 300),
      })
      return { status: 'skipped', reason: `http_${res.status}` }
    }
    const data = (await res.json()) as ChatCompletionsResponse
    const text = String(data.choices?.[0]?.message?.content ?? '')
    const verdict = parseJudgeResponse(text)
    if (!verdict) {
      return { status: 'skipped', reason: 'unparsed_response' }
    }
    verdict.promptTokens =
      typeof data.usage?.prompt_tokens === 'number'
        ? data.usage.prompt_tokens
        : 0
    verdict.completionTokens =
      typeof data.usage?.completion_tokens === 'number'
        ? data.usage.completion_tokens
        : 0
    return { status: 'judged', verdict }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return { status: 'skipped', reason: 'timeout' }
    }
    log.warn('vision_judge_error', {
      sessionId: input.sessionId,
      error: error instanceof Error ? error.message : String(error),
    })
    return { status: 'skipped', reason: 'error' }
  }
}
