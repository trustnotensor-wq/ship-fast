/**
 * Reel templates — which layout a flywheel window renders, chosen
 * deterministically from that window's HackUGC spec.
 *
 * Three structures from the viral corpus (brag-output/research/viral-corpus.md
 * §2–4) next to the original showcase:
 *
 * | template          | corpus structure                                   | evidence                                  |
 * |-------------------|----------------------------------------------------|-------------------------------------------|
 * | `realtime-build`  | #4 hands-on-device build demo + #5 number-in-hook  | 1n4a-wzhEJc 10.06M; yrvQQ-kxrcQ "in 16 seconds" |
 * | `site-tapthrough` | #1 "someone made THIS" → site click-through        | gJuEsBP1tco 8.06M (+4 watched clones)     |
 * | `meme-label`      | #2 borrowed clip + "me"/"ai" labels                | LeMpmu0M4uQ 6.18M (+5 channels)           |
 * | `showcase`        | original scroll + prompt + CTA reel (fallback)     | —                                         |
 *
 * Mapping (spec → template). The hook archetype decides first, because it is
 * the on-screen promise the layout has to pay off:
 *
 * | HackUGC hook archetype | template          | why                                                                 |
 * |------------------------|-------------------|---------------------------------------------------------------------|
 * | `instant-result`       | `realtime-build`  | a speed hook only holds as on-screen proof: the timer is measured    |
 * |                        |                   | (bare "built in 30 seconds" captions sat at 0.31% eng, HackUGC §2.11) |
 * | `builder-story`        | `realtime-build`  | 1n4a "so i made my own version": the product being used IS the story |
 * | `rate-this`            | `site-tapthrough` | Cluster A: the artifact is the protagonist; the viewer judges it     |
 * | `side-hustle`          | `site-tapthrough` | outcome-first: show the finished thing, not the tool                 |
 * | `question-debate`      | `meme-label`      | Cluster D: one relatable AI joke ("Is this cheating?")               |
 * | `curated-list`         | `showcase`        | tool-intro framing: prompt card + "try it" CTA                       |
 *
 * Unknown archetype → by HackUGC format label: App Demo / Hook+Demo →
 * `realtime-build`; Reaction+Demo / Silent UGC → `site-tapthrough`;
 * Text-Heavy → `meme-label`; anything else → `showcase`.
 *
 * The flywheel (Convex) records this *intent*; the render worker then
 * resolves it against what it can actually produce right now
 * (`resolveReelTemplate`). Any unavailable template — realtime capture
 * disabled / out of quota, empty meme manifest, failed capture — falls back
 * to `showcase`, so a window never goes unposted because a template is off.
 *
 * No Convex, no env, no I/O — safe everywhere.
 */
import { mixedHash } from './hash'

export type ReelTemplateId =
  | 'showcase'
  | 'realtime-build'
  | 'site-tapthrough'
  | 'meme-label'

export const REEL_TEMPLATE_IDS: ReelTemplateId[] = [
  'showcase',
  'realtime-build',
  'site-tapthrough',
  'meme-label',
]

/** Remotion composition id per template. */
export const COMPOSITION_FOR_TEMPLATE: Record<ReelTemplateId, string> = {
  showcase: 'GenerationShowcaseVertical',
  'realtime-build': 'RealtimeBuildVertical',
  'site-tapthrough': 'SiteTapThroughVertical',
  'meme-label': 'MemeLabelVertical',
}

export const TEMPLATE_BY_ARCHETYPE: Record<string, ReelTemplateId> = {
  'instant-result': 'realtime-build',
  'builder-story': 'realtime-build',
  'rate-this': 'site-tapthrough',
  'side-hustle': 'site-tapthrough',
  'question-debate': 'meme-label',
  'curated-list': 'showcase',
}

export const TEMPLATE_BY_FORMAT: Record<string, ReelTemplateId> = {
  'App Demo': 'realtime-build',
  'Hook+Demo': 'realtime-build',
  'Reaction+Demo': 'site-tapthrough',
  'Silent UGC': 'site-tapthrough',
  'Text-Heavy': 'meme-label',
}

export type ReelTemplateSpec = {
  hookArchetypeId?: string
  formatLabel?: string
}

/** The template a window's spec asks for (before runtime availability). */
export const selectReelTemplate = (
  spec: ReelTemplateSpec | undefined,
): ReelTemplateId => {
  if (!spec) return 'showcase'
  const byArchetype = spec.hookArchetypeId
    ? TEMPLATE_BY_ARCHETYPE[spec.hookArchetypeId]
    : undefined
  if (byArchetype) return byArchetype
  const byFormat = spec.formatLabel
    ? TEMPLATE_BY_FORMAT[spec.formatLabel]
    : undefined
  return byFormat ?? 'showcase'
}

export type TemplateAvailability = {
  /** Worker can run a real generation (service account, not paywalled). */
  realtime: boolean
  /** Winner site captured as a tap-through (mobile layout). */
  tapthrough: boolean
  /** License-proofed meme clip available (public/memes/manifest.json). */
  meme: boolean
}

export const isReelTemplateId = (v: unknown): v is ReelTemplateId =>
  typeof v === 'string' && (REEL_TEMPLATE_IDS as string[]).includes(v)

/** Intent → what renders. Every unavailable template falls back to showcase. */
export const resolveReelTemplate = (
  intent: unknown,
  available: TemplateAvailability,
): ReelTemplateId => {
  if (!isReelTemplateId(intent)) return 'showcase'
  switch (intent) {
    case 'realtime-build':
      return available.realtime ? intent : 'showcase'
    case 'site-tapthrough':
      return available.tapthrough ? intent : 'showcase'
    case 'meme-label':
      return available.meme ? intent : 'showcase'
    default:
      return 'showcase'
  }
}

/**
 * Curated prompts for the real-time build. Claim-safe on purpose: generic
 * local businesses (no real names, owners, prices or places that imply a
 * real customer), each one short enough to type on screen in ~3s at 3×.
 * The prompt is shown as typed — it is an input, never a claim.
 */
export const REALTIME_PROMPTS = [
  'website for a chai stall in Pune with a WhatsApp order button',
  'website for a momo restaurant in Kathmandu',
  'website for a tailoring shop that does wedding blouses',
  'website for a neighbourhood bakery with a cake order form',
  'website for a yoga studio with a class timetable',
  'website for a two-wheeler repair garage',
  'website for a home tiffin service with a weekly menu',
  'website for a hair salon with online booking',
  'website for a sweet shop that ships Diwali boxes',
  'website for a dental clinic with appointment booking',
  'website for a coaching centre for maths tuition',
  'website for a flower shop that does wedding decor',
] as const

/**
 * Deterministic prompt for a window: hash(seed) indexes the list, skipping
 * prompts used in `recent` (newest-first). `extra` (e.g. top public gallery
 * prompts, later comment prompts) are appended after the curated list.
 */
export const pickRealtimePrompt = (
  seed: string,
  recent: readonly string[] = [],
  extra: readonly string[] = [],
): string => {
  const pool = [...REALTIME_PROMPTS, ...extra]
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p, i, a) => p.length > 0 && a.indexOf(p) === i)
  const unused = pool.filter((p) => !recent.includes(p))
  const from = unused.length > 0 ? unused : pool
  return from[mixedHash(`${seed}|realtime-prompt`) % from.length]!
}

/**
 * Cluster A caption, faceless + claim-safe: person-style lower-case with a
 * "pov:" frame, built from the spec's hook. Never "my sister / bestie /
 * friend made this" — a POV frame puts the viewer in the scene without
 * asserting that a real person did anything.
 */
export const povCaption = (hook: string): string => {
  const clean = hook.replace(/\s+/g, ' ').trim()
  if (!clean) return 'pov: you found this site'
  const lower = clean.toLocaleLowerCase('en-US')
  return /^pov\b/.test(lower)
    ? lower.replace(/^pov\s*:?\s*/, 'pov: ')
    : `pov: ${lower}`
}

/** Words that would claim a real third person built / owns the site. */
export const PERSON_CLAIM_PATTERN =
  /\b(my|our|his|her)\s+(sister|brother|bestie|friend|cousin|mom|mum|dad|uncle|aunt|wife|husband|boyfriend|girlfriend|client|boss)\b/i
