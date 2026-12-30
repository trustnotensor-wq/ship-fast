import { describe, it, expect } from 'vite-plus/test'
import {
  MAX_STEP_VIEWPORTS,
  MAX_STOPS,
  scrollSecondsFor,
  DWELL_SECONDS,
  FINAL_DWELL_SECONDS,
  easeInOut,
  planTapStops,
  segmentsSeconds,
  tapSegments,
  type SectionCandidate,
} from './tapthrough-plan'

const VH = 932
const sections = (ys: number[]): SectionCandidate[] =>
  ys.map((y, i) => ({ y, kind: 'section', label: `s${i}` }))

describe('planTapStops', () => {
  it('hero → mids → CTA, ending on the last CTA', () => {
    const stops = planTapStops({
      candidates: [
        ...sections([900, 1800, 2700, 3600, 4500]),
        { y: 600, kind: 'cta', label: 'Order now (hero)' },
        { y: 5200, kind: 'cta', label: 'Contact us', inPageAnchor: true },
      ],
      scrollHeight: 6000,
      viewportHeight: VH,
    })
    expect(stops[0]).toMatchObject({ scrollY: 0, kind: 'hero' })
    expect(stops.at(-1)).toMatchObject({ kind: 'cta', label: 'Contact us' })
    expect(stops.length).toBeGreaterThanOrEqual(3)
    expect(stops.length).toBeLessThanOrEqual(MAX_STOPS)
    for (let i = 1; i < stops.length; i++)
      expect(stops[i]!.scrollY).toBeGreaterThan(stops[i - 1]!.scrollY)
  })

  it('every step moves at least ~half a viewport', () => {
    const stops = planTapStops({
      candidates: sections([1000, 1100, 1200, 1300, 3000]),
      scrollHeight: 4000,
      viewportHeight: VH,
    })
    for (let i = 1; i < stops.length; i++)
      expect(stops[i]!.scrollY - stops[i - 1]!.scrollY).toBeGreaterThanOrEqual(
        VH * 0.3,
      )
  })

  it('no CTA → ends at the page end', () => {
    const stops = planTapStops({
      candidates: sections([1200, 2400]),
      scrollHeight: 4000,
      viewportHeight: VH,
    })
    expect(stops.at(-1)).toMatchObject({ scrollY: 4000 - VH })
  })

  it('single-screen page → hero only', () => {
    expect(
      planTapStops({ candidates: [], scrollHeight: VH, viewportHeight: VH }),
    ).toEqual([{ scrollY: 0, kind: 'hero', label: 'hero' }])
  })

  it('never scrolls past the page end', () => {
    const stops = planTapStops({
      candidates: [{ y: 3990, kind: 'cta', label: 'Call' }],
      scrollHeight: 4000,
      viewportHeight: VH,
    })
    for (const s of stops) expect(s.scrollY).toBeLessThanOrEqual(4000 - VH)
  })
})

describe('gap filling', () => {
  it('a long page with few sections gets intermediate stops', () => {
    // The 2026-10-19 staging momo site: hero → "Menu"@797 → end@4987.
    const stops = planTapStops({
      candidates: sections([877]),
      scrollHeight: 4987 + VH,
      viewportHeight: VH,
    })
    for (let i = 1; i < stops.length; i++)
      expect(stops[i]!.scrollY - stops[i - 1]!.scrollY).toBeLessThanOrEqual(
        VH * MAX_STEP_VIEWPORTS + 1,
      )
    expect(stops.at(-1)!.scrollY).toBe(4987)
    expect(stops.length).toBeLessThanOrEqual(MAX_STOPS)
  })

  it('caps the stop count on very long pages, keeping the final stop', () => {
    const stops = planTapStops({
      candidates: [{ y: 40000, kind: 'cta', label: 'Contact' }],
      scrollHeight: 42000,
      viewportHeight: VH,
    })
    expect(stops.length).toBe(MAX_STOPS)
    expect(stops.at(-1)).toMatchObject({ kind: 'cta' })
  })

  it('scroll time grows with distance, 0.45–0.9s', () => {
    expect(scrollSecondsFor(VH, VH)).toBeCloseTo(0.45)
    expect(scrollSecondsFor(VH * 1.6, VH)).toBeGreaterThan(0.45)
    expect(scrollSecondsFor(VH * 20, VH)).toBe(0.9)
    expect(scrollSecondsFor(100, VH)).toBe(0.45)
  })
})

describe('tapSegments', () => {
  const stops = planTapStops({
    candidates: [
      ...sections([1500, 3000]),
      {
        y: 4300,
        kind: 'cta',
        label: 'Book',
        tap: { x: 200, y: 420 },
        inPageAnchor: true,
      },
    ],
    scrollHeight: 5000,
    viewportHeight: VH,
  })

  it('each step is ~1–1.5s (scroll + dwell)', () => {
    const segs = tapSegments(stops)
    const steps = segs.filter((s) => s.type === 'scroll').length
    expect(steps).toBe(stops.length - 1)
    for (const seg of segs.filter((x) => x.type === 'scroll')) {
      const perStep = seg.seconds + DWELL_SECONDS
      expect(perStep).toBeGreaterThanOrEqual(1)
      expect(perStep).toBeLessThanOrEqual(1.8)
    }
  })

  it('ends on the CTA (tap, then hold) for the tap-through reel', () => {
    const segs = tapSegments(stops)
    expect(segs.some((s) => s.type === 'tap')).toBe(true)
    const last = segs.at(-1)!
    expect(last).toMatchObject({ type: 'dwell', stop: stops.length - 1 })
    expect(segmentsSeconds(segs)).toBeGreaterThan(FINAL_DWELL_SECONDS)
  })

  it('returnToTop ends back on the hero (loops to frame 0)', () => {
    const segs = tapSegments(stops, { returnToTop: true })
    expect(segs.at(-1)).toMatchObject({ type: 'dwell', stop: 0 })
    expect(segs.at(-2)).toMatchObject({ type: 'scroll', to: 0 })
  })
})

describe('easeInOut', () => {
  it('is clamped and monotonic', () => {
    expect(easeInOut(-1)).toBe(0)
    expect(easeInOut(2)).toBe(1)
    let prev = 0
    for (let i = 0; i <= 20; i++) {
      const v = easeInOut(i / 20)
      expect(v).toBeGreaterThanOrEqual(prev)
      prev = v
    }
  })
})
