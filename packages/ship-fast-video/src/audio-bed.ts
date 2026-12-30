/**
 * Synthesised music bed for the corpus templates (no voice-over: the top
 * three organic corpus videos have none). Generated per render with ffmpeg
 * `aevalsrc` — our own audio, so no track licence is involved — then the
 * whole mix is loudness-normalised to −14 LUFS / ≤ −1.5 dBTP like every reel.
 *
 * Layers: a sustained pad chord, a soft pitched kick on every beat, a quiet off-beat hat, optional
 * stopwatch ticks over the timed build, and a two-tone chime when the
 * stopwatch stops.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { requireFfmpeg, stagedRuntimeEnv } from './ffmpeg.ts'

const execFileP = promisify(execFile)

export type AudioBedSpec = {
  durationSeconds: number
  bpm?: number
  /** Comp-time windows (seconds) with stopwatch ticks. */
  tickWindows?: Array<[number, number]>
  /** Comp time (seconds) of the "done" chime. */
  chimeAt?: number
}

const n = (x: number) => (Math.round(x * 1000) / 1000).toString()

/** The aevalsrc expression (mono, t in seconds). Pure — unit-tested. */
export const buildAudioBedExpression = ({
  bpm = 100,
  tickWindows = [],
  chimeAt,
}: AudioBedSpec): string => {
  const beat = 60 / bpm
  const ph = `mod(t,${n(beat)})`
  const kick = `0.2*sin(2*PI*(48+90*exp(-28*${ph}))*${ph})*exp(-8*${ph})`
  // Sustained pad (A–C#–E): steady energy keeps the peak-to-loudness ratio
  // low enough for −14 LUFS at ≤ −1.5 dBTP without heavy limiting.
  const pad = `(0.09+0.03*sin(2*PI*t/${n(beat * 8)}))*(sin(2*PI*220*t)+0.8*sin(2*PI*277.18*t)+0.7*sin(2*PI*329.63*t)+0.5*sin(2*PI*110*t))`
  const hatPh = `mod(t+${n(beat / 2)},${n(beat)})`
  const hat = `0.05*(2*random(0)-1)*exp(-70*${hatPh})`
  const parts = [pad, kick, hat]
  for (const [a, b] of tickWindows) {
    if (!(b > a)) continue
    parts.push(
      `between(t,${n(a)},${n(b)})*0.07*sin(2*PI*2600*t)*exp(-140*mod(t-${n(a)},0.5))`,
    )
  }
  if (chimeAt !== undefined && Number.isFinite(chimeAt)) {
    const c = n(chimeAt)
    parts.push(
      `between(t,${c},${c}+1.4)*0.1*(sin(2*PI*1318.5*t)+0.6*sin(2*PI*1975.5*t))*exp(-3.2*(t-${c}))`,
    )
  }
  return parts.join('+')
}

/** Writes a 48 kHz stereo WAV of the bed to `outPath`. */
export const writeAudioBed = async (
  outPath: string,
  spec: AudioBedSpec,
): Promise<void> => {
  if (!(spec.durationSeconds > 0))
    throw new Error(`audio bed: bad duration ${spec.durationSeconds}`)
  const { ffmpeg } = requireFfmpeg()
  await execFileP(
    ffmpeg,
    [
      '-hide_banner',
      '-nostats',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc='${buildAudioBedExpression(spec)}':s=48000:d=${n(spec.durationSeconds)}`,
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      outPath,
    ],
    { env: stagedRuntimeEnv(), maxBuffer: 16 * 1024 * 1024 },
  )
}
