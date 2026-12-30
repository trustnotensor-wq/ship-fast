/**
 * Shared multipage orchestration — used by the production generation runner.
 *
 * `planSubpages` is a fast regex-based planner (no LLM call) that runs
 * before homepage generation so the homepage can link to real page routes.
 * `planSubpagesWithLlm` is an oss-120b LLM planner that runs in parallel
 * with homepage generation to produce a refined page list. The final
 * subpage set is the union of both plans (deduped, capped) so every nav
 * link in the homepage always has a corresponding subpage.
 *
 * `generateSubpagesInParallel` calls the engine's provider layer
 * (retry, fallback, usage/cost recording) with the homepage source as
 * visual reference. The homepage is raw HTML — the subpage prompt
 * instructs the model to extract the visual identity and emit raw HTML
 * subpages that match.
 */
import { IMG_CONTRACT } from '@/features/generation/sitegen/contracts'
import {
  inheritChromeCss,
  repairPageFaults,
} from '@/features/generation/sitegen/page-repairs'
import { createLogger } from '@/lib/logger'
import { generateText, stripFences } from '@ship-fast/engine'
import type { TokenUsage } from '@tanstack/ai'
import { parseHTML } from 'linkedom'
import {
  validateGeneratedHtml,
  partitionValidationIssues,
  FatalValidationError,
  repairDocumentHead,
  repairInteractiveCompleteness,
} from './html-validation'

// oss-120b for subpage generation — style-transfer from an existing
// homepage is where oss-120b excels (vs de novo design where it struggles).
// Source constant, not an env var — per the project's no-env-var-gating rule.
/**
 * Subpage + planner spend is REAL money (a different model from the homepage)
 * and was previously reported nowhere. Every LLM call on this path now reports
 * its usage so it can be added to the generation total.
 */
export type UsageReporter = (usage: TokenUsage, modelId: string) => void

const SUBPAGE_MODEL = 'openrouter/gpt-oss-120b'
const SUBPAGE_MAX_TOKENS = 16_384
const PLANNER_MODEL = 'openrouter/gpt-oss-120b'
export const MAX_PAGES = 5

export type PersistSubpageInput = {
  sessionId: string
  anonymousOwnerSecret?: string
  moduleKey: string
  source: string
}

/**
 * Derive a bounded subpage plan from the prompt. Returns up to 3 page routes
 * (e.g. ['/about', '/contact']). Returns [] when the prompt doesn't imply
 * multiple pages. This is the fast regex planner — no LLM call, runs
 * synchronously before homepage generation so the homepage can link to
 * real page routes.
 */
export function planSubpages(prompt: string): string[] {
  const lower = prompt.toLowerCase()
  const wantsMultiple =
    /\b(pages?|multi[- ]page|site with|website with|sections?)\b/.test(lower) ||
    /\b(about|contact|pricing|blog|shop|services|portfolio|team|faq|docs)\b/.test(
      lower,
    )
  if (!wantsMultiple) return []

  const pages: string[] = []
  if (/\b(about|story|who we are|team)\b/.test(lower)) pages.push('/about')
  if (/\b(contact|reach|get in touch)\b/.test(lower)) pages.push('/contact')
  if (/\b(pricing|plans|subscribe)\b/.test(lower)) pages.push('/pricing')
  if (/\b(blog|posts|articles|news)\b/.test(lower)) pages.push('/blog')
  if (/\b(shop|store|products|buy)\b/.test(lower)) pages.push('/shop')
  if (/\b(services|offer|what we do)\b/.test(lower)) pages.push('/services')
  if (/\b(portfolio|work|case studies)\b/.test(lower)) pages.push('/work')
  if (/\b(faq|questions|help)\b/.test(lower)) pages.push('/faq')

  // If the prompt says "website with pages" but names no concrete pages,
  // default to the most common informational pair.
  if (pages.length === 0) pages.push('/about', '/contact')
  return pages.slice(0, 3)
}

export type VisualNarrative = 'none' | 'pinned_product_story'

export const requestsPinnedProductStory = (prompt: string): boolean =>
  /\b(?:scrollytelling|scroll[- ]driven|scroll[- ]scrubbed|pinned product story)\b/i.test(
    prompt,
  ) ||
  (/\b(?:pinned|sticky|fixed)\b/i.test(prompt) &&
    /\bscroll(?:ing)?\b/i.test(prompt) &&
    /\b(?:chapter|beat|story|narrative|scene|product|object)\b/i.test(prompt))

export type WebsitePlan = {
  pages: string[]
  visualNarrative: VisualNarrative
  supportingPhotoQuery?: string
}

const PLANNER_SYSTEM_PROMPT = `You are a website planner. Given a user's website brief, decide which subpages (beyond the homepage) the site should have and whether its homepage deserves one pinned product story.

Return ONLY valid JSON with exactly these fields: {"pages":[],"visual_narrative":"none","supporting_photo_query":""}. visual_narrative must be a string, never an object. Set it to "pinned_product_story" when eligible.

Rules:
- Return 0–5 pages. Fewer is better than more for a landing-page product.
- Only include pages that make sense for the brief. A simple landing page may need 0 subpages.
- Use conventional slugs: /about, /contact, /pricing, /blog, /shop, /services, /portfolio, /team, /faq, /docs.
- Choose pinned_product_story only when a single visual protagonist persists across several meaningful narrative beats, or progressive visual explanation substantially improves the concept. Explicit requests for this interaction qualify when the brief supports one coherent scene.
- Choose none for apps, publications, catalogs of equal products, portfolios, booking or local-service sites without one protagonist. A single ordinary scroll effect is not a pinned product story.
- supporting_photo_query: 4–8 words for a real background scene or material. For products used in a place or activity, describe that setting and light. For ingredient/material stories, name the specific source materials in close-up. Use only context present in the brief. Exclude the product, packaging, logos, competing brands, generic textures, and invented locations. If no grounded context exists, use an empty string.
- Output ONLY the JSON object. No explanation, no markdown fences.`

export const parseWebsitePlan = (raw: string): WebsitePlan => {
  const cleaned = stripFences(raw).trim()
  const objectMatch = cleaned.match(/\{[\s\S]*\}/)
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/)
  const parsed: unknown = JSON.parse(
    objectMatch?.[0] ?? arrayMatch?.[0] ?? 'null',
  )
  const record =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  const pageValues = Array.isArray(parsed) ? parsed : record?.pages
  const pages = Array.isArray(pageValues)
    ? pageValues
        .filter((page): page is string => typeof page === 'string')
        .map((page) => (page.startsWith('/') ? page : `/${page}`))
        .filter((page) => /^\/[a-z0-9-]+$/i.test(page))
        .slice(0, MAX_PAGES)
    : []
  return {
    pages,
    visualNarrative:
      record?.visual_narrative === 'pinned_product_story'
        ? 'pinned_product_story'
        : 'none',
    supportingPhotoQuery:
      typeof record?.supporting_photo_query === 'string'
        ? record.supporting_photo_query.trim().slice(0, 120)
        : undefined,
  }
}

/**
 * LLM-based subpage planner. Runs oss-120b in parallel with homepage
 * generation to produce a refined page list. Best-effort: if the LLM
 * call fails or returns invalid JSON, returns [] (the regex plan is
 * the fallback).
 */
export async function planWebsiteWithLlm(
  prompt: string,
  signal?: AbortSignal,
  onUsage?: UsageReporter,
): Promise<WebsitePlan> {
  const log = createLogger('subpage-orchestration')
  const explicitlyRequestsPinnedStory = requestsPinnedProductStory(prompt)
  const fallback: WebsitePlan = {
    pages: [],
    visualNarrative: explicitlyRequestsPinnedStory
      ? 'pinned_product_story'
      : 'none',
  }
  try {
    const abortController = new AbortController()
    if (signal) {
      signal.addEventListener('abort', () => abortController.abort())
    }

    const raw = await generateText(
      PLANNER_MODEL,
      PLANNER_SYSTEM_PROMPT,
      `Website brief: ${prompt}`,
      abortController.signal,
      2, // fewer retries for the planner — it's best-effort
      undefined,
      onUsage ? { onUsage } : {},
    )

    const plan = parseWebsitePlan(raw)
    if (explicitlyRequestsPinnedStory)
      plan.visualNarrative = 'pinned_product_story'
    log.info('llm_planner_success', plan)
    return plan
  } catch (error) {
    log.warn('llm_planner_failed', {
      error: error instanceof Error ? error.message : String(error),
    })
    return fallback
  }
}

export const planSubpagesWithLlm = async (
  prompt: string,
  signal?: AbortSignal,
  onUsage?: UsageReporter,
): Promise<string[]> =>
  (await planWebsiteWithLlm(prompt, signal, onUsage)).pages

/**
 * Union page plans, deduping and capping at MAX_PAGES.
 *
 * Builds the homepage nav contract (regex plan ∪ a settled LLM plan). The
 * pages actually generated are the ones the homepage then links
 * (planSiteRoutes in packages/ship-fast-engine/src/site-navigation.ts).
 */
export function unionPagePlans(
  navRoutes: string[],
  regexPages: string[],
  llmPages: string[],
): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const page of [...navRoutes, ...regexPages, ...llmPages]) {
    if (!seen.has(page)) {
      seen.add(page)
      result.push(page)
    }
    if (result.length >= MAX_PAGES) break
  }
  return result
}

const SUBPAGE_PROMPT = `You are generating a single subpage for an existing website. The homepage has already been generated. Your job is to generate ONE specific subpage that matches the homepage's visual language, typography, color palette, layout style, and overall design DNA exactly.

The homepage will be provided as raw HTML. Extract its visual identity:
- Fonts (Google Fonts links and families)
- Color palette (CSS custom properties, oklch values, Tailwind/DaisyUI theme tokens)
- Spacing and layout patterns
- Navigation header structure
- Footer structure
- Component styles (cards, buttons, badges, etc.)

Rules:
- Output ONLY raw HTML starting with <!DOCTYPE html>. No markdown, no fences, no explanations.
- Match the homepage's exact visual identity: same fonts, same colors, same spacing, same component styles, same navigation header, same footer.
- The page must feel like it belongs to the same site. A user clicking from the homepage to this page should not notice a design change.
- Include the same navigation bar as the homepage, with the current page highlighted.
- Include the same footer as the homepage.
- If the homepage uses DaisyUI 5 and Tailwind v4, include the same CDN links and replicate the [data-theme] block with the same oklch tokens.
- Use the same Google Fonts as the homepage.
- All content must be specific and relevant to the page. Never lorem ipsum.
- Plain static HTML only. JavaScript only inside <script> tags.
- Never use inline event-handler attributes such as onclick or oninput; bind interactions with addEventListener.
- Never use eval() or new Function(); arithmetic tools must parse expressions explicitly.
- Every action must have a real destination or working local behavior. Do not invent PDF downloads, reservation flows, checkout, contact addresses, or external links absent from the brief and homepage. A descriptive release page needs no download button unless an actual file URL was supplied.
- Up to 300 lines. Density over verbosity.`

/** Bounded attempts per subpage: a dropped page leaves a dead nav link. */
const SUBPAGE_ATTEMPTS = 2
const MIN_RENDERED_BODY_CHARS = 40
const MIN_CLIENT_RENDER_SCRIPT_CHARS = 800

/**
 * True when the page shows something: rendered body text, or a substantial
 * authored script that renders client-side (e.g. a Vue/Alpine mount). A
 * truncated output repaired into a head-only document has neither and
 * used to persist as a blank "succeeded" page.
 */
export const hasRenderableBody = (html: string): boolean => {
  const { document } = parseHTML(html)
  const clientRender = [...document.querySelectorAll('script')].some(
    (script) =>
      !script.hasAttribute('data-ship-fast-interaction-runtime') &&
      !script.hasAttribute('data-ship-fast-storage-runtime') &&
      script.id !== 'sf-image-fallback' &&
      (script.textContent?.length ?? 0) >= MIN_CLIENT_RENDER_SCRIPT_CHARS,
  )
  if (clientRender) return true
  const body = document.body
  if (!body) return false
  body
    .querySelectorAll('script,style,noscript,template')
    .forEach((element) => element.remove())
  const text = (body.textContent ?? '').replace(/\s+/g, ' ').trim()
  return (
    text.length >= MIN_RENDERED_BODY_CHARS ||
    body.querySelector('img,svg,video,canvas,picture') !== null
  )
}

/** Route manifest for the subpage prompt — the only internal pages that exist. */
const siteRoutesBlock = (pages: readonly string[], current: string): string =>
  `SITE PAGES (the only internal pages that exist): ${JSON.stringify(['/', ...pages])}. You are writing ${JSON.stringify(current)}. Shared navigation and footer must link only to these exact paths (href="/" for Home). Never link to any other internal path (no /privacy, /terms, /login, /careers, or per-item detail pages such as /blog/some-post); use #section anchors on this page, external URLs from the brief, or plain text instead.`

/**
 * Generate subpages in parallel, each matching the homepage's visual
 * identity. Uses the engine's provider layer (retry, fallback, usage/cost
 * recording). Best-effort: a failed subpage does not fail the whole run.
 * Each page gets SUBPAGE_ATTEMPTS tries — empty, fatal-invalid, or blank
 * output is retried before the page is dropped.
 */
export async function generateSubpagesInParallel(params: {
  homepageSource: string
  pages: string[]
  prompt?: string
  signal?: AbortSignal
  sessionId?: string
  mediaContext?: string
  onUsage?: UsageReporter
}): Promise<Array<{ path: string; html: string }>> {
  const log = createLogger('subpage-orchestration', {
    sessionId: params.sessionId,
  })

  const generateOnce = async (path: string): Promise<string> => {
    const pageName = path.replace(/^\//, '').replace(/\/$/, '') || 'home'
    const userMessage = `Generate the "${pageName}" page for this website.

Original user brief: ${params.prompt ?? '(not provided)'}

${params.mediaContext ?? 'Use only media already present in the homepage. Omit optional images if none are supplied.'}

${siteRoutesBlock(params.pages, path)}

Here is the homepage source for reference. Match its visual language EXACTLY — same fonts, colors, spacing, navigation, footer, and component styles:

---
${params.homepageSource}
---

Generate ONLY the "${pageName}" page now. Output raw HTML starting with <!DOCTYPE html>.`

    const abortController = new AbortController()
    if (params.signal) {
      params.signal.addEventListener('abort', () => abortController.abort())
    }

    const raw = await generateText(
      SUBPAGE_MODEL,
      `${SUBPAGE_PROMPT}\n\n${IMG_CONTRACT}`,
      userMessage,
      abortController.signal,
      3,
      undefined,
      {
        maxTokens: SUBPAGE_MAX_TOKENS,
        temperature: 0.85,
        ...(params.onUsage ? { onUsage: params.onUsage } : {}),
      },
    )

    const stripped = stripMarkdownFences(raw)
    if (!stripped) throw new Error('Model returned empty content for subpage')

    // Same tiered validation as the homepage path (html-validation.ts):
    // fatal issues reject this attempt; repairable head/interactive defects
    // are fixed deterministically instead of shipping a subpage with a
    // missing viewport tag or a dead nav link.
    const { fatal } = partitionValidationIssues(validateGeneratedHtml(stripped))
    if (fatal.length > 0) throw new FatalValidationError(fatal)

    const { html: headRepaired } = repairDocumentHead(stripped, {
      titleFallback: pageName,
    })
    const { html: interactive } = repairInteractiveCompleteness(headRepaired)
    // subpages never run polish: the shared page-fault repairs, plus the
    // homepage CSS for chrome this page copied without its styles
    const html = inheritChromeCss(
      repairPageFaults(interactive),
      params.homepageSource,
    )
    if (!hasRenderableBody(html))
      throw new Error('Subpage has no renderable body content')
    return html
  }

  const results = await Promise.allSettled(
    params.pages.map(async (path) => {
      let lastError: unknown
      for (let attempt = 1; attempt <= SUBPAGE_ATTEMPTS; attempt++) {
        if (params.signal?.aborted) break
        try {
          return await generateOnce(path)
        } catch (error) {
          lastError = error
          log.warn('subpage_attempt_failed', {
            path,
            attempt,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
      throw lastError ?? new Error('Subpage generation cancelled')
    }),
  )

  const subpages = results.flatMap((result, index) =>
    result.status === 'fulfilled'
      ? [{ path: params.pages[index], html: result.value }]
      : [],
  )

  const failed = params.pages.filter(
    (_, index) => results[index].status === 'rejected',
  )
  if (failed.length > 0) {
    log.warn('subpages_partial_failure', {
      generated: subpages.length,
      failed,
    })
  }

  return subpages
}

function stripMarkdownFences(content: string): string {
  const stripped = content
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  // Ensure the output is a standalone HTML document so the dashboard preview
  // (isStandaloneHtmlDocument) recognises it. If the model omitted the
  // doctype/html wrapper, wrap the fragment.
  if (
    !/^\s*<!doctype\s+html\b/i.test(stripped) &&
    !/<html\b[^>]*>/i.test(stripped)
  ) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
${stripped}
</body>
</html>`
  }

  return stripped
}
