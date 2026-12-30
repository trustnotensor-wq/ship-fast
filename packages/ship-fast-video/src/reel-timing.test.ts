import { describe, it, expect } from 'vite-plus/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BASE_DURATION_FRAMES,
  SUBTITLE_FADE_OUT,
  computeReelTiming,
  subtitleOpacity,
} from './reel-timing'

type ManifestEntry = {
  line1DurationFrames: number
  line2DurationFrames: number
  showSubtitles: boolean
  subtitleLine1?: string
  subtitleLine2?: string
}
const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(
  fs.readFileSync(
    path.join(here, '..', 'public', 'assets', 'reaction-manifest.json'),
    'utf8',
  ),
) as Record<string, ManifestEntry>

const timingFor = (v: ManifestEntry) =>
  computeReelTiming({
    line1Frames: v.line1DurationFrames,
    line2Frames: v.line2DurationFrames,
    subtitleLine1: v.showSubtitles ? v.subtitleLine1 : undefined,
    subtitleLine2: v.showSubtitles ? v.subtitleLine2 : undefined,
  })

const words = (s?: string) =>
  (s ?? '').trim().split(/\s+/).filter(Boolean).length

describe('reel timing', () => {
  it('keeps the standard 17s reel for English and Hindi', () => {
    expect(timingFor(manifest.en).durationInFrames).toBe(BASE_DURATION_FRAMES)
    expect(timingFor(manifest.hi).durationInFrames).toBe(BASE_DURATION_FRAMES)
  })

  it('opens on the site at frame 0; English line 2 at CTA + 15', () => {
    const t = timingFor(manifest.en)
    // No brand poster: the outcome (site + hook) starts at frame 0.
    expect(t.scrollStart).toBe(0)
    expect(t.voiceLine1Start).toBe(12)
    expect(t.ctaStart).toBe(348)
    expect(t.voiceLine2Start).toBe(363)
  })

  it.each(Object.entries(manifest))(
    '%s: every voice line and subtitle fits and is readable',
    (_lang, v) => {
      const t = timingFor(v)
      const s1 = t.subtitle1
      const s2 = t.subtitle2
      // Subtitle fully opaque for the whole spoken line…
      expect(s1.end - s1.start).toBeGreaterThanOrEqual(v.line1DurationFrames)
      expect(s2.end - s2.start).toBeGreaterThanOrEqual(v.line2DurationFrames)
      // …and at least 0.3s per word.
      if (v.showSubtitles) {
        expect(s1.end - s1.start).toBeGreaterThanOrEqual(
          words(v.subtitleLine1) * 9,
        )
        expect(s2.end - s2.start).toBeGreaterThanOrEqual(
          words(v.subtitleLine2) * 9,
        )
      }
      // Lines never overlap; line 2 is the CTA closer.
      expect(t.voiceLine2Start).toBeGreaterThanOrEqual(
        s1.end + SUBTITLE_FADE_OUT,
      )
      expect(t.voiceLine2Start).toBeGreaterThanOrEqual(t.ctaStart + 15)
      // Neither the audio nor the subtitle fade-out is cut off by the end.
      expect(t.voiceLine2Start + v.line2DurationFrames).toBeLessThan(
        t.durationInFrames,
      )
      expect(s2.end + SUBTITLE_FADE_OUT).toBeLessThanOrEqual(t.durationInFrames)
    },
  )

  it('extends the reel only when a language needs it (Santali)', () => {
    const t = timingFor(manifest.sat)
    expect(t.durationInFrames).toBeGreaterThan(BASE_DURATION_FRAMES)
    expect(t.durationInFrames).toBe(
      t.voiceLine2Start +
        manifest.sat.line2DurationFrames +
        SUBTITLE_FADE_OUT +
        15,
    )
  })

  it('subtitle opacity holds at 1 for the whole window', () => {
    const w = { start: 100, end: 160 }
    expect(subtitleOpacity(90, w)).toBe(0)
    expect(subtitleOpacity(97, w)).toBeGreaterThan(0)
    for (let f = 100; f < 160; f++) expect(subtitleOpacity(f, w)).toBe(1)
    expect(subtitleOpacity(165, w)).toBeCloseTo(0.5)
    expect(subtitleOpacity(170, w)).toBe(0)
  })
})
