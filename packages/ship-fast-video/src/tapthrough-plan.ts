/**
 * Tap-through plan for the "someone made THIS" reel (corpus Cluster A,
 * gJuEsBP1tco): hero → mid section(s) → CTA/contact, ~1–1.5s per step,
 * ending on the most "final card"-like section.
 *
 * The capture (scripts/capture-tapthrough.ts) probes the page for section
 * candidates, this module picks the stops, and the capture then drives real
 * wheel-scroll input (and a real tap on in-page CTA anchors) between them.
 *
 * No I/O, no Remotion — unit-tested in Node.
 */

export type SectionCandidate = {
  /** Document y of the element's top, CSS px. */
  y: number
  kind: 'section' | 'cta'
  /** Short visible label (heading / button text), for logs only. */
  label: string
  /** Tap target centre in viewport coords at the stop (CTA only). */
  tap?: { x: number; y: number }
  /** In-page anchor ("#contact"): safe to tap for real, no navigation. */
  inPageAnchor?: boolean
}

export type TapStop = {
  /** Scroll position (document y of the viewport top). */
  scrollY: number
  kind: 'hero' | 'section' | 'cta'
  label: string
  tap?: { x: number; y: number }
  inPageAnchor?: boolean
}

/** Seconds of real scroll between stops. */
export const SCROLL_SECONDS = 0.45
/** Seconds held on each stop (≈1.3s per step with the scroll). */
export const DWELL_SECONDS = 0.85
/** Final card holds a little longer before the loop. */
export const FINAL_DWELL_SECONDS = 1.3
export const HERO_DWELL_SECONDS = 0.6
export const MAX_MID_STOPS = 3
/** No step scrolls further than this many viewports (gaps get a stop). */
export const MAX_STEP_VIEWPORTS = 1.6
export const MAX_STOPS = 6
/** Where a section's top lands in the viewport (fraction from the top). */
const SECTION_ANCHOR = 0.08
/** Where a CTA lands (fraction from the top) — mid-screen, thumb height. */
const CTA_ANCHOR = 0.45

const clampScroll = (y: number, maxScroll: number) =>
  Math.max(0, Math.min(maxScroll, Math.round(y)))

/**
 * Picks the stops: hero (0), up to MAX_MID_STOPS sections spread across the
 * page between the hero and the CTA, then the last CTA/contact candidate
 * (or the page end when the page has none). Stops closer than half a
 * viewport to the previous one are dropped so every step visibly moves.
 */
export const planTapStops = ({
  candidates,
  scrollHeight,
  viewportHeight,
}: {
  candidates: SectionCandidate[]
  scrollHeight: number
  viewportHeight: number
}): TapStop[] => {
  const maxScroll = Math.max(0, scrollHeight - viewportHeight)
  const stops: TapStop[] = [{ scrollY: 0, kind: 'hero', label: 'hero' }]
  if (maxScroll <= 0) return stops

  const ctas = candidates
    .filter((c) => c.kind === 'cta')
    .sort((a, b) => a.y - b.y)
  // Last CTA in the page = the closest thing to a "final card" (contact /
  // book / order block near the end).
  const cta = ctas.filter((c) => c.y > viewportHeight * 0.6).at(-1)
  const finalStop: TapStop = cta
    ? {
        scrollY: clampScroll(cta.y - viewportHeight * CTA_ANCHOR, maxScroll),
        kind: 'cta',
        label: cta.label,
        ...(cta.tap ? { tap: cta.tap } : {}),
        ...(cta.inPageAnchor ? { inPageAnchor: true } : {}),
      }
    : { scrollY: maxScroll, kind: 'section', label: 'page end' }

  const minGap = viewportHeight * 0.5
  const midLow = viewportHeight * 0.6
  const midHigh = finalStop.scrollY - minGap
  const sections = candidates
    .filter((c) => c.kind === 'section')
    .map((c) => ({
      ...c,
      scrollY: clampScroll(c.y - viewportHeight * SECTION_ANCHOR, maxScroll),
    }))
    .filter((c) => c.scrollY >= midLow && c.scrollY <= midHigh)
    .sort((a, b) => a.scrollY - b.scrollY)

  // Evenly spaced picks across the available sections (by index).
  const mids: typeof sections = []
  if (sections.length > 0) {
    const n = Math.min(MAX_MID_STOPS, sections.length)
    for (let k = 0; k < n; k++) {
      const idx = Math.round(((k + 1) * (sections.length + 1)) / (n + 1)) - 1
      const pick = sections[Math.max(0, Math.min(sections.length - 1, idx))]!
      if (!mids.includes(pick)) mids.push(pick)
    }
  }
  for (const m of mids) {
    if (m.scrollY - stops.at(-1)!.scrollY >= minGap)
      stops.push({ scrollY: m.scrollY, kind: 'section', label: m.label })
  }
  if (finalStop.scrollY - stops.at(-1)!.scrollY >= minGap * 0.6)
    stops.push(finalStop)
  else if (stops.length > 1) stops[stops.length - 1] = finalStop
  else stops.push(finalStop)
  return fillGaps(stops, viewportHeight)
}

/**
 * Inserts evenly spaced stops wherever two neighbours are more than
 * MAX_STEP_VIEWPORTS apart, so no step is a blurry multi-screen jump.
 * Never exceeds MAX_STOPS (the final stop is always kept).
 */
const fillGaps = (stops: TapStop[], vh: number): TapStop[] => {
  const out: TapStop[] = [stops[0]!]
  for (let i = 1; i < stops.length; i++) {
    const prev = out.at(-1)!
    const next = stops[i]!
    const gap = next.scrollY - prev.scrollY
    const parts = Math.ceil(gap / (vh * MAX_STEP_VIEWPORTS))
    const room = MAX_STOPS - (out.length + (stops.length - i))
    const extra = Math.max(0, Math.min(parts - 1, room))
    for (let k = 1; k <= extra; k++)
      out.push({
        scrollY: Math.round(prev.scrollY + (gap * k) / (extra + 1)),
        kind: 'section',
        label: 'scroll',
      })
    out.push(next)
  }
  return out
}

/** Scroll time grows with distance: 0.45s per viewport-ish, ≤ 0.9s. */
export const scrollSecondsFor = (distance: number, vh: number): number =>
  Math.min(
    0.9,
    Math.max(
      SCROLL_SECONDS,
      SCROLL_SECONDS + 0.15 * (Math.abs(distance) / vh - 1),
    ),
  )

/** Ease-in-out cubic — the scroll curve between two stops. */
export const easeInOut = (p: number): number => {
  const x = Math.max(0, Math.min(1, p))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

export type TapSegment =
  | { type: 'dwell'; stop: number; seconds: number }
  | { type: 'scroll'; from: number; to: number; seconds: number }
  | { type: 'tap'; stop: number; seconds: number }

/** The capture's script: dwell on the hero, scroll → dwell per stop, tap the CTA. */
export const tapSegments = (
  stops: TapStop[],
  opts: { returnToTop?: boolean; viewportHeight?: number } = {},
): TapSegment[] => {
  const segs: TapSegment[] = [
    { type: 'dwell', stop: 0, seconds: HERO_DWELL_SECONDS },
  ]
  for (let i = 1; i < stops.length; i++) {
    segs.push({
      type: 'scroll',
      from: i - 1,
      to: i,
      seconds: scrollSecondsFor(
        stops[i]!.scrollY - stops[i - 1]!.scrollY,
        opts.viewportHeight ?? 932,
      ),
    })
    const last = i === stops.length - 1
    if (last && stops[i]!.tap) {
      segs.push({ type: 'dwell', stop: i, seconds: 0.35 })
      segs.push({ type: 'tap', stop: i, seconds: 0.3 })
      segs.push({
        type: 'dwell',
        stop: i,
        seconds:
          (opts.returnToTop ? DWELL_SECONDS : FINAL_DWELL_SECONDS) - 0.65,
      })
    } else
      segs.push({
        type: 'dwell',
        stop: i,
        seconds:
          last && !opts.returnToTop ? FINAL_DWELL_SECONDS : DWELL_SECONDS,
      })
  }
  if (opts.returnToTop && stops.length > 1) {
    segs.push({
      type: 'scroll',
      from: stops.length - 1,
      to: 0,
      seconds: SCROLL_SECONDS + 0.15,
    })
    segs.push({ type: 'dwell', stop: 0, seconds: 0.5 })
  }
  return segs
}

export const segmentsSeconds = (segs: TapSegment[]): number =>
  segs.reduce((s, x) => s + x.seconds, 0)

/** POV caption hold before the hard cut into the tap-through. */
export const CAPTION_SECONDS = 1.5

/** SiteTapThroughVertical length: caption + the tap footage after its start. */
export const tapThroughDurationFrames = (
  p: { tapSeconds: number; tapStartSeconds?: number },
  fps = 30,
): number =>
  Math.round(CAPTION_SECONDS * fps) +
  Math.max(1, Math.round((p.tapSeconds - (p.tapStartSeconds ?? 0)) * fps))
