/**
 * Site-kind inference and shared structural predicates.
 *
 * The deterministic keyword classifier is intentionally removed entirely.
 * Hardcoded regex patterns for commerce/content/local misclassified too
 * many briefs and were a whack-a-mole maintenance burden. The model
 * (gemini-3.1-flash-lite) infers the interface correctly from the INFER
 * THE INTERFACE instruction in the system prompt alone — verified across
 * 16 diverse prompts with zero hardcoded patterns.
 *
 * The structural predicates below are still used by the engine for
 * candidate scoring and the offline audit. They are HTML structure
 * detectors, not prompt classifiers — they look at what the model
 * actually built, not at trigger words in the prompt.
 */

export type SiteKind = 'unknown'

/**
 * Always returns 'unknown'. Kept as a function for backward compatibility
 * with call sites that expect a SiteKind. The model infers the interface
 * from the prompt — no deterministic routing needed.
 */
export function classifyBrief(_prompt: string): SiteKind {
  return 'unknown'
}

/**
 * Always returns ''. No kind contract — the system prompt's INFER THE
 * INTERFACE instruction is sufficient. Kept for backward compatibility.
 */
export function buildKindContract(_kind: SiteKind): string {
  return ''
}

// ── Shared structural predicates (engine scoring + offline audit) ────────
// These detect HTML structure, not prompt keywords. Used to score
// candidates — a low score still ships; structure is guidance, not a gate.

export const hasFooter = (html: string): boolean =>
  /<footer[\s>]|role="contentinfo"/i.test(html)

export const hasViewportMeta = (html: string): boolean =>
  /width\s*=\s*device-width/i.test(html)

export const hasNav = (html: string): boolean =>
  /<nav[\s>]|<header[\s>]/i.test(html)

export const hasPriceSignal = (html: string): boolean =>
  countPriceSignals(html) > 0

export const countPriceSignals = (html: string): number =>
  (html.match(/[$€£₹¥]\s?\d/g) ?? []).length +
  (html.match(/\b\d+[.,]\d{2}\s?(?:usd|eur|gbp|inr|cad|aud|chf)\b/gi) ?? [])
    .length

export const hasProductGrid = (html: string): boolean => {
  const images = (html.match(/<img[\s>]/gi) ?? []).length
  const cardHeadings = (html.match(/<h[34][\s>]/gi) ?? []).length
  return images >= 3 && cardHeadings >= 3
}

export const hasEditorialStructure = (html: string): boolean =>
  /<article[\s>]|<time[\s>]|byline/i.test(html) ||
  (/subscribe/i.test(html) && /<(?:form|input)[\s>]/i.test(html))

export const hasLocationContact = (html: string): boolean =>
  /tel:|mailto:|<address[\s>]/i.test(html) ||
  /\b(?:hours|directions|visit us|find us|book now|réservation)\b/i.test(html)

const STOCK_MEDIA_HOST_NAMES = [
  'images.unsplash.com',
  'source.unsplash.com',
  'images.pexels.com',
  'picsum.photos',
  'loremflickr.com',
] as const

export const containsStockMediaUrl = (html: string): boolean =>
  STOCK_MEDIA_HOST_NAMES.some((host) => html.includes(host))

export const countImages = (html: string): number =>
  (html.match(/<img[\s>]/gi) ?? []).length

/**
 * Always returns true — no kind-specific structure gating. The model's
 * output is accepted as-is; scoring uses universal checks only.
 */
export function satisfiesKindStructure(
  _kind: SiteKind,
  _html: string,
): boolean {
  return true
}
