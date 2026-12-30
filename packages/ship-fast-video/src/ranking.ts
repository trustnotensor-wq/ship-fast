/**
 * AI ranking for the video flywheel.
 *
 * Two-stage ranking:
 * 1. Deterministic pre-filter: score all candidates by extracted HTML signals
 *    (content variety, visual richness, prompt novelty). Free, scales to any
 *    volume. Keeps only top N for AI.
 * 2. AI ranking: GLM-4.5-Air via z.ai direct API ranks the pre-filtered top N
 *    by scroll-stopping potential. Free (z.ai API key), no OpenRouter middleman.
 *
 * Also generates a deterministic social media caption for the winner.
 */

import { siteCtaLines } from './cta'

export type RankingCandidate = {
  sessionId: string
  prompt: string
  brandName: string
  generationMs: number
  deploymentSlug: string
  deploymentUrl: string
  htmlLength: number
  htmlSnippet: string
  createdAt: number
}

export type RankedResult = {
  sessionId: string
  reason: string
  rank: number
}

/**
 * Extract compact signals from the HTML snippet for scoring.
 * We don't send raw HTML to the AI — just derived signals.
 */
function extractSignals(candidate: RankingCandidate, index: number) {
  const html = candidate.htmlSnippet
  return {
    id: index,
    prompt: candidate.prompt.slice(0, 150),
    brand: candidate.brandName,
    htmlChars: candidate.htmlLength,
    genSec:
      candidate.generationMs > 0
        ? Math.round((candidate.generationMs / 1000) * 10) / 10
        : null,
    sections: (html.match(/<section/gi) ?? []).length,
    hasHero: /hero|<header/i.test(html),
    hasPricing: /pricing|price/i.test(html),
    hasTestimonials: /testimonial|review/i.test(html),
    hasGallery: /gallery|grid/i.test(html),
    hasContact: /contact|form/i.test(html),
    hasFooter: /<footer/i.test(html),
    hasNav: /<nav/i.test(html),
    colorCount: new Set(
      (html.match(/#[0-9a-f]{3,6}/gi) ?? []).map((c) => c.toLowerCase()),
    ).size,
    imageCount: (html.match(/<img/gi) ?? []).length,
    hasAnimation: /animation|@keyframes/i.test(html),
    hasGradient: /gradient/i.test(html),
  }
}

// ─── Stage 1: Deterministic pre-filter ───

/**
 * Deterministic score for a candidate based on extracted HTML signals.
 *
 * The goal is to shortlist sites that can carry a vertical short. The reel is
 * a phone screen recording, so this deliberately rewards signals that survive
 * a 390px crop -- deliberate responsive work, real imagery, motion -- and
 * penalises the desktop furniture that looks broken once squeezed.
 *
 * Content-variety flags (pricing, testimonials, nav, footer, multi-column
 * structure) used to score here. They are gone: on a phone they collapse into
 * stacked, cramped sections, and rewarding them actively selected the sites
 * that looked worst as reels. Structure is judged visually in stage 2 now.
 */
function deterministicScore(candidate: RankingCandidate): number {
  const html = candidate.htmlSnippet

  // --- Mobile craft ---
  // Every one of these is a proxy for "was this composed for a phone".
  const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(html)
  const hasResponsiveQueries = /@media[^{]*\(.*(max-width|min-width)/i.test(
    html,
  )
  const hasFluidType = /clamp\(|min\(|max\(|vw\b/.test(html)
  // A hard min-width on a container is what produces horizontal scroll.
  const hasDesktopMinWidth = /min-width:\s*\d{3,}px/i.test(html)
  const mobileScore =
    (hasViewportMeta ? 3 : 0) +
    (hasResponsiveQueries ? 3 : 0) +
    (hasFluidType ? 2 : 0) +
    (hasDesktopMinWidth ? -3 : 0) +
    // max-width is the mobile-safe pattern; its absence is a mild negative.
    (/max-width:\s*100%/i.test(html) ? 2 : 0)

  // --- Visual richness ---
  const colorCount = new Set(
    (html.match(/#[0-9a-f]{3,6}/gi) ?? []).map((c) => c.toLowerCase()),
  ).size
  const imageCount = (html.match(/<img/gi) ?? []).length
  const hasGradient = /gradient/i.test(html)
  const hasAnimation = /animation|@keyframes|transition/i.test(html)

  // Colours: 1-10+ is good, cap at 10.
  const colorScore = Math.min(colorCount / 10, 1) * 2
  // Real imagery is most of what makes a scroll worth watching.
  const imageScore = Math.min(imageCount / 6, 1) * 3
  const visualScore =
    colorScore + imageScore + (hasGradient ? 1 : 0) + (hasAnimation ? 2 : 0)

  // --- Completeness: HTML size as a proxy for a fully-rendered site ---
  const htmlSize = candidate.htmlLength
  let completenessScore: number
  if (htmlSize < 3000) completenessScore = 0.5
  else if (htmlSize < 5000) completenessScore = 1
  else if (htmlSize < 15000) completenessScore = 2
  else completenessScore = 3

  // --- Section rhythm ---
  // The reel is ~6.5s of scroll, so it needs enough distinct sections to
  // reveal. Capped so one enormous page cannot dominate the shortlist.
  const sectionCount = (html.match(/<section/gi) ?? []).length
  const sectionScore = Math.min(sectionCount / 6, 1) * 3

  return mobileScore + visualScore + completenessScore + sectionScore
}

/**
 * Pre-filter candidates using deterministic scoring.
 * Returns the top N candidates, best first.
 */
export function preFilterCandidates(
  candidates: RankingCandidate[],
  topN: number = 50,
): RankingCandidate[] {
  // Always score, even when the pool already fits in topN: returning the pool
  // unscored handed stage 2 an arbitrary order (creation-time, newest first)
  // instead of a ranked one.
  const scored = candidates.map((c, i) => ({
    candidate: c,
    originalIndex: i,
    score: deterministicScore(c),
  }))

  scored.sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex)

  return scored.slice(0, topN).map((s) => s.candidate)
}

// ─── Stage 2: AI ranking via Jev (TypeSafe) ───

/**
 * Rank candidates by scroll-stopping potential using Jev.
 * One judge call: each candidate gets a noul ("would this stop a scroll?"),
 * top 3 by probability win. Reasons are derived from the candidate's own
 * signals, so the caption still has something human to say.
 */
export async function rankCandidates(
  candidates: RankingCandidate[],
  _zaiApiKey: string,
): Promise<RankedResult[]> {
  if (candidates.length === 0) return []

  const { TypeSafeClient, noul } = await import('@typesafe-ai/sdk')
  const client = new TypeSafeClient()
  const compact = candidates.map(extractSignals)

  const questions = Object.fromEntries(
    compact.map((c, i) => [
      `c${i}`,
      noul(
        `Would this generated site stop a scroll on TikTok/Reels? Prompt: "${c.prompt}" — signals: ${JSON.stringify(c)}`,
      ),
    ]),
  )
  const res = await client.systemOne({
    state: { candidates: compact } as never,
    questions,
  })
  const answers = res.answers as Record<string, { noul?: number }>

  const scored = compact.map((_c, i) => ({
    i,
    p: answers[`c${i}`]?.noul ?? 0,
  }))
  scored.sort((a, b) => b.p - a.p)

  const reasonFor = (c: ReturnType<typeof extractSignals>) =>
    [
      c.hasHero && 'strong hero',
      c.hasGallery && 'visual gallery',
      c.hasPricing && 'pricing section',
      c.hasTestimonials && 'testimonials',
      c.hasAnimation && 'animated',
      c.imageCount > 2 && 'rich imagery',
    ]
      .filter(Boolean)
      .join(', ') || 'novel prompt'

  return scored
    .slice(0, 3)
    .map((s, rank) => ({
      sessionId: candidates[s.i]?.sessionId ?? '',
      reason: reasonFor(compact[s.i]!),
      rank: rank + 1,
    }))
    .filter((r) => r.sessionId)
}

// ─── Full pipeline: pre-filter + AI rank ───

/**
 * Full ranking pipeline: deterministic pre-filter → AI ranking.
 *
 * At scale (10k+ candidates), the pre-filter keeps only the top 50 for AI,
 * so cost stays flat at ~$0.0002/req regardless of volume.
 */
export async function rankWithPreFilter(
  candidates: RankingCandidate[],
  zaiApiKey: string,
  preFilterTopN: number = 50,
): Promise<RankedResult[]> {
  const filtered = preFilterCandidates(candidates, preFilterTopN)
  console.log(
    `📊 Pre-filter: ${candidates.length} → ${filtered.length} candidates for AI ranking`,
  )
  return rankCandidates(filtered, zaiApiKey)
}

/**
 * Generate a deterministic social media caption for the winner.
 * This is the same caption that will be used across X, LinkedIn, TikTok, etc.
 */
export function generateSocialCaption(
  candidate: RankingCandidate,
  _reason: string,
  /** Viral-brief hook shown on screen; leads the caption when present. */
  hookText?: string,
  language?: string,
): string {
  const genSec =
    candidate.generationMs > 0
      ? Math.round((candidate.generationMs / 1000) * 10) / 10
      : null
  // Collapse multi-line prompts to a single line and truncate
  const promptClean = candidate.prompt.replace(/\s+/g, ' ').trim()
  const promptShort =
    promptClean.length > 80 ? `${promptClean.slice(0, 77)}...` : promptClean

  const builtLine = genSec
    ? `Built "${promptShort}" in ${genSec}s.`
    : `Built "${promptShort}" from a single prompt.`

  const lines = [
    ...(hookText ? [hookText, ``] : []),
    builtLine,
    ``,
    ...siteCtaLines(language),
    ``,
    `#ShipFast #NoCode #WebsiteBuilder #AIGeneration`,
  ]

  return lines.join('\n')
}
