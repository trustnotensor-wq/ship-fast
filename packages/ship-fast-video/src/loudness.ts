import { execFile } from 'node:child_process'
import { rename, rm } from 'node:fs/promises'
import { promisify } from 'node:util'
import { requireFfmpeg, stagedRuntimeEnv } from './ffmpeg.ts'

/**
 * Final-mix loudness for reels: −14 LUFS integrated, true peak ≤ −1.5 dBTP
 * (the Reels/Shorts/TikTok playback target). Remotion's mix lands far below
 * it — a staging reel measured −23.3 LUFS / −6.3 dBTP — so on a phone the
 * reel plays ~9 dB quieter than the videos around it.
 *
 * Method: EBU R128 two-pass `loudnorm` (pass 1 measures, pass 2 applies the
 * measured values). A voice-over reel's peak-to-loudness ratio (~17 dB) is
 * above what −14 / −1.5 allows, so loudnorm runs in its dynamic (limiting)
 * mode, which lands a few tenths of a dB off the integrated target. Each
 * attempt is therefore re-measured and the integrated / true-peak setpoints
 * corrected by the residual, up to MAX_ATTEMPTS. Video is stream-copied.
 */

const execFileP = promisify(execFile)

export const LOUDNESS_TARGET = {
  integratedLufs: -14,
  truePeakDbtp: -1.5,
  lra: 11,
} as const

/** Accepted distance from the integrated target, in LU. */
export const INTEGRATED_TOLERANCE_LU = 0.5

const MAX_ATTEMPTS = 3

/** Internal TP aim below the −1.5 ceiling (see normalizeLoudnessInPlace). */
const TRUE_PEAK_HEADROOM_DB = 0.5

export type LoudnormMeasurement = {
  integratedLufs: number
  truePeakDbtp: number
  lra: number
  threshold: number
  targetOffset: number
}

/** Parses the JSON block `loudnorm=…:print_format=json` writes to stderr. */
export const parseLoudnormJson = (stderr: string): LoudnormMeasurement => {
  const start = stderr.lastIndexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end < start)
    throw new Error('loudnorm: no JSON measurement in ffmpeg output')
  const raw = JSON.parse(stderr.slice(start, end + 1)) as Record<string, string>
  const num = (k: string) => {
    const n = Number(raw[k])
    if (!Number.isFinite(n)) throw new Error(`loudnorm: bad ${k}=${raw[k]}`)
    return n
  }
  return {
    integratedLufs: num('input_i'),
    truePeakDbtp: num('input_tp'),
    lra: num('input_lra'),
    threshold: num('input_thresh'),
    targetOffset: num('target_offset'),
  }
}

export type LoudnormSetpoint = { integratedLufs: number; truePeakDbtp: number }

/** Second-pass filter: apply `setpoint` given pass-1 `measured` values. */
export const buildLoudnormApplyFilter = (
  measured: LoudnormMeasurement,
  setpoint: LoudnormSetpoint,
): string =>
  [
    `loudnorm=I=${setpoint.integratedLufs.toFixed(2)}`,
    `TP=${setpoint.truePeakDbtp.toFixed(2)}`,
    `LRA=${LOUDNESS_TARGET.lra}`,
    `measured_I=${measured.integratedLufs}`,
    `measured_TP=${measured.truePeakDbtp}`,
    `measured_LRA=${measured.lra}`,
    `measured_thresh=${measured.threshold}`,
    `offset=${measured.targetOffset}`,
    'linear=true',
    'print_format=json',
  ].join(':')

export const meetsLoudnessTarget = (m: {
  integratedLufs: number
  truePeakDbtp: number
}): boolean =>
  Math.abs(m.integratedLufs - LOUDNESS_TARGET.integratedLufs) <=
    INTEGRATED_TOLERANCE_LU && m.truePeakDbtp <= LOUDNESS_TARGET.truePeakDbtp

/**
 * Next setpoint after an attempt landed at `result`: shift the integrated
 * setpoint by the residual, and pull the true-peak ceiling down by any
 * overshoot (never above the target ceiling).
 */
export const correctSetpoint = (
  setpoint: LoudnormSetpoint,
  result: { integratedLufs: number; truePeakDbtp: number },
): LoudnormSetpoint => ({
  integratedLufs: Math.min(
    -5,
    setpoint.integratedLufs +
      (LOUDNESS_TARGET.integratedLufs - result.integratedLufs),
  ),
  truePeakDbtp: Math.min(
    LOUDNESS_TARGET.truePeakDbtp,
    setpoint.truePeakDbtp -
      Math.max(0, result.truePeakDbtp - LOUDNESS_TARGET.truePeakDbtp),
  ),
})

const measure = async (
  ffmpeg: string,
  file: string,
): Promise<LoudnormMeasurement> => {
  const { stderr } = await execFileP(
    ffmpeg,
    [
      '-hide_banner',
      '-nostats',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-af',
      `loudnorm=I=${LOUDNESS_TARGET.integratedLufs}:TP=${LOUDNESS_TARGET.truePeakDbtp}:LRA=${LOUDNESS_TARGET.lra}:print_format=json`,
      '-f',
      'null',
      '-',
    ],
    { env: stagedRuntimeEnv(), maxBuffer: 16 * 1024 * 1024 },
  )
  return parseLoudnormJson(stderr)
}

export type LoudnessResult = {
  before: LoudnormMeasurement
  after: LoudnormMeasurement
  attempts: number
  metTarget: boolean
}

/**
 * Normalises `file` in place (video stream-copied, audio re-encoded AAC
 * 48 kHz). Throws only when ffmpeg itself fails; a result that misses the
 * tolerance after MAX_ATTEMPTS keeps the closest attempt and reports
 * `metTarget: false` so the caller can log it.
 */
export const normalizeLoudnessInPlace = async (
  file: string,
): Promise<LoudnessResult> => {
  const { ffmpeg } = requireFfmpeg()
  const before = await measure(ffmpeg, file)
  let setpoint: LoudnormSetpoint = {
    integratedLufs: LOUDNESS_TARGET.integratedLufs,
    // Dynamic-mode loudnorm overshoots its TP ceiling by a few hundredths
    // after AAC re-encode (a staging render landed at −1.49 dBTP aiming at
    // −1.5), so aim below the ceiling.
    truePeakDbtp: LOUDNESS_TARGET.truePeakDbtp - TRUE_PEAK_HEADROOM_DB,
  }
  let best: { path: string; m: LoudnormMeasurement } | undefined
  const tmp = (i: number) => file.replace(/(\.\w+)$/, `.loudnorm${i}$1`)
  let attempts = 0
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    attempts++
    const out = tmp(i)
    await execFileP(
      ffmpeg,
      [
        '-hide_banner',
        '-nostats',
        '-y',
        '-i',
        file,
        '-map',
        '0:v?',
        '-map',
        '0:a:0',
        '-c:v',
        'copy',
        '-af',
        buildLoudnormApplyFilter(before, setpoint),
        // Dynamic loudnorm resamples to 192 kHz internally.
        '-ar',
        '48000',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        out,
      ],
      { env: stagedRuntimeEnv(), maxBuffer: 16 * 1024 * 1024 },
    )
    const m = await measure(ffmpeg, out)
    const distance = (x: LoudnormMeasurement) =>
      Math.abs(x.integratedLufs - LOUDNESS_TARGET.integratedLufs) +
      Math.max(0, x.truePeakDbtp - LOUDNESS_TARGET.truePeakDbtp) * 10
    if (!best || distance(m) < distance(best.m)) {
      if (best) await rm(best.path, { force: true })
      best = { path: out, m }
    } else await rm(out, { force: true })
    if (meetsLoudnessTarget(m)) break
    setpoint = correctSetpoint(setpoint, m)
  }
  await rename(best!.path, file)
  return {
    before,
    after: best!.m,
    attempts,
    metTarget: meetsLoudnessTarget(best!.m),
  }
}
