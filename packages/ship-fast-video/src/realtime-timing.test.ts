import { describe, it, expect } from 'vite-plus/test'
import {
  DEFAULT_REALTIME_MAX_SECONDS,
  HOOK_SECONDS,
  realtimeMaxSecondsFrom,
  realtimeTakeDecision,
  MAX_BUILD_SPEED,
  buildSpeedFor,
  computeRealtimePhases,
  formatStopwatch,
  measuredBuildSeconds,
  speedLabelAt,
  stopwatchSecondsAt,
  type RealtimeCaptureTimeline,
} from './realtime-timing'

// Real staging take (brag-output/realtime-capture/timing.json, take1-momo):
// click at 6.68s of the mp4, site on screen at 29.04s.
const momo: RealtimeCaptureTimeline = {
  typeStart: 3.3,
  click: 6.68,
  done: 29.04,
  duration: 42.31,
}

describe('buildSpeedFor', () => {
  it('plays ≤8s builds at 1×, never above 3×', () => {
    expect(buildSpeedFor(4)).toBe(1)
    expect(buildSpeedFor(8)).toBe(1)
    expect(buildSpeedFor(8.1)).toBe(2)
    expect(buildSpeedFor(16)).toBe(2)
    expect(buildSpeedFor(22.36)).toBe(3)
    expect(buildSpeedFor(600)).toBe(MAX_BUILD_SPEED)
  })
})

describe('computeRealtimePhases', () => {
  const p = computeRealtimePhases({ timeline: momo, resultSeconds: 5 })

  it('opens on the result hero for the hook, then typing, build, hold, result', () => {
    expect(p.hook).toEqual({ from: 0, frames: Math.round(HOOK_SECONDS * 30) })
    expect(p.typing.from).toBe(p.hook.frames)
    expect(p.build.from).toBe(p.typing.from + p.typing.frames)
    expect(p.done.from).toBe(p.build.from + p.build.frames)
    expect(p.result.from).toBe(p.done.from + p.done.frames)
    expect(p.durationInFrames).toBe(p.result.from + p.result.frames)
  })

  it('build is uncut: frames × speed covers exactly the measured seconds', () => {
    expect(p.buildSpeed).toBe(3)
    expect(p.build.sourceStart).toBe(momo.click)
    expect((p.build.frames * p.build.rate) / 30).toBeCloseTo(
      momo.done - momo.click,
      1,
    )
  })

  it('rejects out-of-order timelines (no invented timings)', () => {
    expect(() =>
      computeRealtimePhases({
        timeline: { ...momo, done: momo.click - 1 },
        resultSeconds: 5,
      }),
    ).toThrow(/out of order/)
    expect(() =>
      computeRealtimePhases({
        timeline: { ...momo, done: momo.duration + 1 },
        resultSeconds: 5,
      }),
    ).toThrow()
  })

  it('a fast build plays at 1× with no speed label', () => {
    const fast = computeRealtimePhases({
      timeline: { typeStart: 1, click: 3, done: 9.5, duration: 12 },
      resultSeconds: 4,
    })
    expect(fast.buildSpeed).toBe(1)
    for (let f = fast.build.from; f < fast.done.from; f++)
      expect(speedLabelAt(f, fast)).toBeNull()
  })

  it('never holds past the end of the real footage', () => {
    const short = computeRealtimePhases({
      timeline: { typeStart: 1, click: 3, done: 9.5, duration: 9.8 },
      resultSeconds: 4,
    })
    expect(short.done.frames).toBe(Math.round(0.3 * 30))
  })
})

describe('stopwatch', () => {
  const p = computeRealtimePhases({ timeline: momo, resultSeconds: 5 })
  const measured = momo.done - momo.click

  it('reads 0 before the click, rises monotonically, freezes at the measurement', () => {
    expect(stopwatchSecondsAt(0, p)).toBe(0)
    expect(stopwatchSecondsAt(p.build.from - 1, p)).toBe(0)
    let prev = -1
    for (let f = p.build.from; f < p.done.from; f++) {
      const v = stopwatchSecondsAt(f, p)
      expect(v).toBeGreaterThanOrEqual(prev)
      expect(v).toBeLessThanOrEqual(measured)
      prev = v
    }
    expect(stopwatchSecondsAt(p.done.from, p)).toBe(measured)
    expect(stopwatchSecondsAt(p.durationInFrames - 1, p)).toBe(measured)
  })

  it('advances at the footage speed (timer is real time, not comp time)', () => {
    const f = p.build.from + 30
    expect(stopwatchSecondsAt(f, p)).toBeCloseTo(p.buildSpeed, 5)
  })

  it('labels sped-up footage', () => {
    expect(speedLabelAt(p.typing.from, p)).toBe('3x speed')
    expect(speedLabelAt(p.build.from, p)).toBe('3x speed · timer is real')
    expect(speedLabelAt(p.done.from, p)).toBeNull()
    expect(speedLabelAt(0, p)).toBeNull()
  })

  it('formats mm:ss.d without rounding up', () => {
    expect(formatStopwatch(0)).toBe('00:00.0')
    expect(formatStopwatch(22.36)).toBe('00:22.3')
    expect(formatStopwatch(9.99)).toBe('00:09.9')
    expect(formatStopwatch(61.25)).toBe('01:01.2')
    // Same number as the frozen stopwatch (00:22.3), never rounded up.
    expect(measuredBuildSeconds(momo)).toBe(22.3)
    expect(formatStopwatch(momo.done - momo.click)).toBe('00:22.3')
  })
})

describe('speed guard (videoFlywheel.realtimeMaxSeconds)', () => {
  it('publishes at or under the threshold (default 12s)', () => {
    expect(DEFAULT_REALTIME_MAX_SECONDS).toBe(12)
    expect(realtimeTakeDecision(9.5)).toMatchObject({
      publish: true,
      maxSeconds: 12,
    })
    expect(realtimeTakeDecision(12).publish).toBe(true)
  })

  it('discards slower takes, naming the measured time', () => {
    expect(realtimeTakeDecision(12.01).publish).toBe(false)
    // Today's staging takes run 17–30s, e.g. take1-momo at 22.36s.
    const d = realtimeTakeDecision(momo.done - momo.click)
    expect(d.publish).toBe(false)
    if (!d.publish)
      expect(d.reason).toBe(
        'measured 22.3s click → site on screen > 12s threshold',
      )
  })

  it('reads the flag value; unusable values fall back to 12', () => {
    expect(realtimeTakeDecision(14, '15').publish).toBe(true)
    expect(realtimeTakeDecision(14, 15).publish).toBe(true)
    expect(realtimeTakeDecision(14, '10').publish).toBe(false)
    for (const bad of [undefined, '', 'abc', 0, -3, Number.NaN])
      expect(realtimeMaxSecondsFrom(bad)).toBe(12)
  })

  it('never publishes a missing / invalid measurement', () => {
    for (const bad of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY])
      expect(realtimeTakeDecision(bad).publish).toBe(false)
  })

  it('a published take never shows a timer above the threshold', () => {
    for (const build of [3.2, 7.9, 8.1, 11.99, 12]) {
      const d = realtimeTakeDecision(build)
      expect(d.publish).toBe(true)
      const p = computeRealtimePhases({
        timeline: {
          typeStart: 1,
          click: 2,
          done: 2 + build,
          duration: 3 + build,
        },
        resultSeconds: 5,
      })
      let max = 0
      for (let f = 0; f < p.durationInFrames; f++)
        max = Math.max(max, stopwatchSecondsAt(f, p))
      expect(max).toBeLessThanOrEqual(d.maxSeconds)
    }
  })
})
