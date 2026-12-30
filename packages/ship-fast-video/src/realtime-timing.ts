/**
 * Timeline for the real-time build reel (RealtimeBuildVertical).
 *
 * Honesty rules, enforced here and in realtime-timing.test.ts:
 * - The stopwatch only ever shows measured wall time: footage seconds since
 *   the Generate click (footage time == wall time — the capture keeps every
 *   screencast frame's real timestamp), frozen at the measured build time.
 * - Footage may be sped up, never cut: the build plays at 1×, 2× or 3×
 *   (≤ 3×), and whenever it is not 1× an on-screen label says so next to
 *   "timer is real".
 *
 * Phases (30fps):
 *   hook   — the finished site's hero + the window's hook (frame 0 = thumbnail)
 *   typing — the prompt being typed, 3× (not timed: the timer starts at click)
 *   build  — click → site on screen, uncut, at buildSpeed
 *   done   — 1× hold with the stopwatch frozen + ✅
 *   result — tap-through of the finished site, ending back on its hero
 *            (same picture as frame 0, so the reel loops)
 *
 * No Remotion imports — unit-tested in Node.
 */

export const HOOK_SECONDS = 1.2
export const TYPING_RATE = 3
/** Lead-in before typing starts, so the first keystroke is visible. */
export const TYPING_LEAD_SECONDS = 0.3
export const DONE_HOLD_SECONDS = 0.9
/** Builds this long or shorter play at 1×. */
export const REALTIME_MAX_SECONDS = 8
export const MAX_BUILD_SPEED = 3

/** Footage event times, in seconds into the capture mp4. */
export type RealtimeCaptureTimeline = {
  typeStart: number
  click: number
  /** Generated site fully on screen (stopwatch stop). */
  done: number
  /** Capture mp4 length. */
  duration: number
}

/** 1× up to 8s, 2× up to 16s, else 3× — never faster than 3×. */
export const buildSpeedFor = (buildSeconds: number): 1 | 2 | 3 =>
  buildSeconds <= REALTIME_MAX_SECONDS
    ? 1
    : buildSeconds <= REALTIME_MAX_SECONDS * 2
      ? 2
      : 3

/**
 * Measured build time in 0.1s for text (pill, titles). Floored like the
 * stopwatch, so every number on screen and in captions is the same and
 * never rounds the claim up.
 */
export const measuredBuildSeconds = (t: RealtimeCaptureTimeline): number =>
  floorTenths(t.done - t.click)

export const floorTenths = (seconds: number): number =>
  Math.floor(seconds * 10 + 1e-6) / 10

export type RealtimePhases = {
  fps: number
  buildSeconds: number
  buildSpeed: 1 | 2 | 3
  hook: { from: number; frames: number }
  typing: { from: number; frames: number; sourceStart: number; rate: number }
  build: { from: number; frames: number; sourceStart: number; rate: number }
  done: { from: number; frames: number; sourceStart: number }
  result: { from: number; frames: number }
  durationInFrames: number
}

export const validateRealtimeTimeline = (t: RealtimeCaptureTimeline): void => {
  const ok =
    [t.typeStart, t.click, t.done, t.duration].every(Number.isFinite) &&
    t.typeStart >= 0 &&
    t.typeStart <= t.click &&
    t.click < t.done &&
    t.done <= t.duration
  if (!ok)
    throw new Error(
      `realtime timeline out of order: typeStart=${t.typeStart} click=${t.click} done=${t.done} duration=${t.duration}`,
    )
}

export const computeRealtimePhases = ({
  timeline,
  resultSeconds,
  fps = 30,
}: {
  timeline: RealtimeCaptureTimeline
  /** Tap-through capture length (seconds). */
  resultSeconds: number
  fps?: number
}): RealtimePhases => {
  validateRealtimeTimeline(timeline)
  const buildSeconds = timeline.done - timeline.click
  const buildSpeed = buildSpeedFor(buildSeconds)

  const hookFrames = Math.round(HOOK_SECONDS * fps)
  const typingSource = Math.max(0, timeline.typeStart - TYPING_LEAD_SECONDS)
  const typingFrames = Math.max(
    1,
    Math.round(((timeline.click - typingSource) / TYPING_RATE) * fps),
  )
  const buildFrames = Math.max(1, Math.round((buildSeconds / buildSpeed) * fps))
  // Hold only as long as there is real footage after "done".
  const holdSeconds = Math.min(
    DONE_HOLD_SECONDS,
    Math.max(0, timeline.duration - timeline.done),
  )
  const doneFrames = Math.max(1, Math.round(holdSeconds * fps))
  const resultFrames = Math.max(1, Math.round(resultSeconds * fps))

  const typingFrom = hookFrames
  const buildFrom = typingFrom + typingFrames
  const doneFrom = buildFrom + buildFrames
  const resultFrom = doneFrom + doneFrames
  return {
    fps,
    buildSeconds,
    buildSpeed,
    hook: { from: 0, frames: hookFrames },
    typing: {
      from: typingFrom,
      frames: typingFrames,
      sourceStart: typingSource,
      rate: TYPING_RATE,
    },
    build: {
      from: buildFrom,
      frames: buildFrames,
      sourceStart: timeline.click,
      rate: buildSpeed,
    },
    done: { from: doneFrom, frames: doneFrames, sourceStart: timeline.done },
    result: { from: resultFrom, frames: resultFrames },
    durationInFrames: resultFrom + resultFrames,
  }
}

/**
 * Stopwatch value (seconds) at composition `frame`: 0 before the click,
 * footage seconds since the click during the build (frames × speed / fps),
 * then frozen at the measured build time. Never exceeds the measurement.
 */
export const stopwatchSecondsAt = (
  frame: number,
  p: RealtimePhases,
): number => {
  if (frame < p.build.from) return 0
  if (frame >= p.done.from) return p.buildSeconds
  return Math.min(
    p.buildSeconds,
    ((frame - p.build.from) * p.build.rate) / p.fps,
  )
}

/** "00:07.4" — minutes, seconds, tenths (the capture's real resolution). */
export const formatStopwatch = (seconds: number): string => {
  const tenths = Math.max(0, Math.floor(seconds * 10 + 1e-6))
  const m = Math.floor(tenths / 600)
  const s = Math.floor((tenths % 600) / 10)
  const d = tenths % 10
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`
}

/** Speed label shown while footage plays faster than real time. */
export const speedLabelAt = (
  frame: number,
  p: RealtimePhases,
): string | null => {
  if (frame >= p.typing.from && frame < p.build.from)
    return `${p.typing.rate}x speed`
  if (frame >= p.build.from && frame < p.done.from && p.build.rate > 1)
    return `${p.build.rate}x speed · timer is real`
  return null
}

/**
 * Speed guard default (flag `videoFlywheel.realtimeMaxSeconds`): a real-time
 * take is only published when its measured click → site-on-screen time is at
 * or under this. Slower takes are discarded — the reel never shows a timer
 * above the threshold.
 */
export const DEFAULT_REALTIME_MAX_SECONDS = 12

export type RealtimeTakeDecision =
  | { publish: true; measuredSeconds: number; maxSeconds: number }
  | {
      publish: false
      measuredSeconds: number
      maxSeconds: number
      reason: string
    }

/** Threshold from the flag value; anything unusable → the default. */
export const realtimeMaxSecondsFrom = (raw: unknown): number => {
  const n = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_REALTIME_MAX_SECONDS
}

/**
 * Publish only when the RAW measured build (not the floored display value)
 * is ≤ the threshold, so the frozen stopwatch can never read above it.
 */
export const realtimeTakeDecision = (
  measuredSeconds: number,
  maxSecondsRaw?: unknown,
): RealtimeTakeDecision => {
  const maxSeconds = realtimeMaxSecondsFrom(maxSecondsRaw)
  if (
    Number.isFinite(measuredSeconds) &&
    measuredSeconds > 0 &&
    measuredSeconds <= maxSeconds
  )
    return { publish: true, measuredSeconds, maxSeconds }
  return {
    publish: false,
    measuredSeconds,
    maxSeconds,
    reason: `measured ${floorTenths(measuredSeconds).toFixed(1)}s click → site on screen > ${maxSeconds}s threshold`,
  }
}
