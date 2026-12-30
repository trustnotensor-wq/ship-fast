/**
 * Meme-label clips (corpus Cluster D, LeMpmu0M4uQ 6.18M): a short clip in a
 * white card with a header line and "me" / "ai" labels on it.
 *
 * Clips come ONLY from public/memes/manifest.json, and only entries with a
 * license record survive validation: where the clip came from, the license it
 * is used under, and a proof link/file (receipt, licence page, release form,
 * "own recording" note). The manifest ships EMPTY, so the template is
 * disabled until someone adds a clip with that paperwork. Nothing is ever
 * scraped or downloaded by the pipeline.
 *
 * No I/O — unit-tested in Node; render-pipeline reads the file.
 */
import { seededRandom } from './hash'

export type MemeLabel = {
  role: 'me' | 'ai'
  /** Label position in the clip, 0..1 of its width / height. */
  x: number
  y: number
}

export type MemeLicense = {
  /** Where the clip came from (URL, or "own recording"). */
  source: string
  /** License it is used under, e.g. "CC0-1.0", "Storyblocks standard". */
  license: string
  /** Proof: licence page / receipt / signed release (URL or repo path). */
  proof: string
}

export type MemeClip = {
  id: string
  /** Path under public/, e.g. "memes/airline-steward.mp4". */
  src: string
  durationSeconds: number
  license: MemeLicense
  labels: MemeLabel[]
}

export type MemeManifest = { clips: MemeClip[] }

export const MEME_MIN_SECONDS = 4
export const MEME_MAX_SECONDS = 20

const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0

const inUnit = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1

/** Why an entry is rejected, or null when it is usable. */
export const memeClipProblem = (raw: unknown): string | null => {
  if (!raw || typeof raw !== 'object') return 'not an object'
  const c = raw as Partial<MemeClip>
  if (!nonEmpty(c.id)) return 'missing id'
  if (!nonEmpty(c.src) || !/^memes\/[\w.-]+\.(mp4|webm|mov)$/i.test(c.src))
    return 'src must be memes/<file>.mp4|webm|mov'
  if (
    typeof c.durationSeconds !== 'number' ||
    !(c.durationSeconds >= MEME_MIN_SECONDS) ||
    !(c.durationSeconds <= MEME_MAX_SECONDS)
  )
    return `durationSeconds must be ${MEME_MIN_SECONDS}–${MEME_MAX_SECONDS}`
  const l = c.license as Partial<MemeLicense> | undefined
  if (!l || !nonEmpty(l.source) || !nonEmpty(l.license) || !nonEmpty(l.proof))
    return 'license.source, license.license and license.proof are required'
  if (!Array.isArray(c.labels) || c.labels.length === 0)
    return 'at least one label'
  for (const lb of c.labels) {
    if (!lb || (lb.role !== 'me' && lb.role !== 'ai'))
      return 'label role must be me|ai'
    if (!inUnit(lb.x) || !inUnit(lb.y)) return 'label x/y must be 0..1'
  }
  return null
}

/** Keeps only licence-proofed, well-formed clips. Garbage → empty. */
export const parseMemeManifest = (raw: unknown): MemeManifest => {
  const clips =
    raw && typeof raw === 'object' && Array.isArray((raw as MemeManifest).clips)
      ? (raw as MemeManifest).clips
      : []
  return { clips: clips.filter((c) => memeClipProblem(c) === null) }
}

/** Deterministic pick by window seed; undefined when the manifest is empty. */
export const pickMemeClip = (
  manifest: MemeManifest,
  seed: string,
): MemeClip | undefined => {
  if (manifest.clips.length === 0) return undefined
  const i = Math.floor(seededRandom(`${seed}|meme`)() * manifest.clips.length)
  return manifest.clips[i % manifest.clips.length]
}

/** On-clip label text. Lower-case, like the corpus examples. */
export const memeLabelText = (role: MemeLabel['role']): string =>
  role === 'me' ? 'me' : 'ai'

/** MemeLabelVertical length = the clip. */
export const memeDurationFrames = (clipSeconds: number, fps = 30): number =>
  Math.round(clipSeconds * fps)
