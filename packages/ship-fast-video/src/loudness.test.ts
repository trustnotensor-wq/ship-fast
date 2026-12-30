import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, it, expect } from 'vite-plus/test'
import {
  LOUDNESS_TARGET,
  buildLoudnormApplyFilter,
  correctSetpoint,
  meetsLoudnessTarget,
  normalizeLoudnessInPlace,
  parseLoudnormJson,
} from './loudness'

const SAMPLE_STDERR = `[Parsed_loudnorm_0 @ 0x1]
{
	"input_i" : "-23.36",
	"input_tp" : "-6.25",
	"input_lra" : "6.80",
	"input_thresh" : "-33.79",
	"output_i" : "-14.87",
	"output_tp" : "-1.50",
	"output_lra" : "6.10",
	"output_thresh" : "-25.23",
	"normalization_type" : "dynamic",
	"target_offset" : "0.87"
}
[out#0/null @ 0x2] video:0KiB audio:12736KiB`

describe('parseLoudnormJson', () => {
  it('reads the pass-1 measurement (staging reel, 2026-10-19)', () => {
    expect(parseLoudnormJson(SAMPLE_STDERR)).toEqual({
      integratedLufs: -23.36,
      truePeakDbtp: -6.25,
      lra: 6.8,
      threshold: -33.79,
      targetOffset: 0.87,
    })
  })

  it('throws when ffmpeg printed no measurement', () => {
    expect(() => parseLoudnormJson('Error opening input')).toThrow(/no JSON/)
  })
})

describe('buildLoudnormApplyFilter', () => {
  it('feeds the measured values into a linear second pass', () => {
    const f = buildLoudnormApplyFilter(parseLoudnormJson(SAMPLE_STDERR), {
      integratedLufs: -14,
      truePeakDbtp: -1.5,
    })
    expect(f).toBe(
      'loudnorm=I=-14.00:TP=-1.50:LRA=11:measured_I=-23.36:measured_TP=-6.25:measured_LRA=6.8:measured_thresh=-33.79:offset=0.87:linear=true:print_format=json',
    )
  })
})

describe('correctSetpoint / meetsLoudnessTarget', () => {
  it('shifts the integrated setpoint by the residual', () => {
    const next = correctSetpoint(
      { integratedLufs: -14, truePeakDbtp: -1.5 },
      { integratedLufs: -14.4, truePeakDbtp: -1.6 },
    )
    expect(next.integratedLufs).toBeCloseTo(-13.6)
    expect(next.truePeakDbtp).toBe(-1.5)
  })

  it('lowers the peak ceiling after an overshoot, never raises it', () => {
    const next = correctSetpoint(
      { integratedLufs: -14, truePeakDbtp: -1.5 },
      { integratedLufs: -14, truePeakDbtp: -1.1 },
    )
    expect(next.truePeakDbtp).toBeCloseTo(-1.9)
  })

  it('accepts ±0.5 LU and a true peak at or under −1.5 dBTP', () => {
    expect(
      meetsLoudnessTarget({ integratedLufs: -14.4, truePeakDbtp: -1.5 }),
    ).toBe(true)
    expect(
      meetsLoudnessTarget({ integratedLufs: -14.6, truePeakDbtp: -2 }),
    ).toBe(false)
    expect(
      meetsLoudnessTarget({ integratedLufs: -14, truePeakDbtp: -1.4 }),
    ).toBe(false)
  })
})

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

describe.skipIf(!hasFfmpeg)('normalizeLoudnessInPlace (real ffmpeg)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'loudness-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  // Fixture shaped like a reel mix: quiet, speech-like bursts over silence
  // with a high peak-to-loudness ratio (~−25 LUFS, peaks near −6 dBFS).
  const fixture = path.join(dir, 'quiet-reel.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=128x228:r=30:d=6',
    '-f',
    'lavfi',
    '-i',
    "aevalsrc='0.5*sin(2*PI*220*t)*sin(2*PI*3*t)*lt(mod(t,1),0.6)+0.15*sin(2*PI*660*t)':s=48000:d=6",
    '-af',
    'volume=-12dB',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    fixture,
  ])

  it('lands −14 LUFS ±0.5 with true peak ≤ −1.5 dBTP, keeping video', async () => {
    const result = await normalizeLoudnessInPlace(fixture)
    expect(result.before.integratedLufs).toBeLessThan(-18)
    expect(result.metTarget).toBe(true)
    expect(
      Math.abs(result.after.integratedLufs - LOUDNESS_TARGET.integratedLufs),
    ).toBeLessThanOrEqual(0.5)
    expect(result.after.truePeakDbtp).toBeLessThanOrEqual(-1.5)
    const streams = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_type,sample_rate',
        '-of',
        'csv=p=0',
        fixture,
      ],
      { encoding: 'utf-8' },
    )
    expect(streams).toContain('video')
    expect(streams).toContain('audio,48000')
    expect(statSync(fixture).size).toBeGreaterThan(0)
  }, 60_000)
})
