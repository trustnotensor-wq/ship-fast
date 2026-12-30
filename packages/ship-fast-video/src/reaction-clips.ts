/**
 * Optional reaction-clip prefix for flywheel reels.
 *
 * Founders record short 9:16 reaction clips into public/reactions/ and list
 * them in public/reactions/manifest.json. When the list is empty (today) the
 * feature is off and reels render exactly as before. Selection is
 * deterministic from the window seed: same seed, same clip.
 */
import { seededRandom } from './platform-metadata'

export type ReactionClip = {
  /** Path under public/, e.g. "reactions/shock-01.mp4". */
  src: string
  durationSeconds?: number
}

export type ReactionManifest = { clips: ReactionClip[] }

export const REACTION_PREFIX_MIN_SECONDS = 1
export const REACTION_PREFIX_MAX_SECONDS = 1.5
const DEFAULT_PREFIX_SECONDS = 1.2

/** Prefix length in frames, clamped to 1.0–1.5s; 0 when there is no clip. */
export const reactionPrefixFrames = (
  fps: number,
  src?: string,
  durationSeconds?: number,
): number => {
  if (!src) return 0
  const seconds = Math.min(
    REACTION_PREFIX_MAX_SECONDS,
    Math.max(
      REACTION_PREFIX_MIN_SECONDS,
      durationSeconds ?? DEFAULT_PREFIX_SECONDS,
    ),
  )
  return Math.round(seconds * fps)
}

/** Deterministic pick; undefined when the manifest has no clips. */
export const pickReactionClip = (
  manifest: ReactionManifest,
  seed: string,
): ReactionClip | undefined => {
  const clips = manifest.clips.filter((c) => c.src?.trim())
  if (clips.length === 0) return undefined
  const i = Math.floor(seededRandom(`${seed}|reaction`)() * clips.length)
  return clips[i % clips.length]
}
