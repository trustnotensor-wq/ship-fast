/**
 * Frame timeline for the showcase reel, shared by the composition and the
 * render pipeline (which must size the composition before rendering).
 *
 * Kept free of Remotion imports so it can be unit-tested in Node.
 */

/** Default reel length: 17s at 30fps. Only grows when the voice lines need it. */
export const BASE_DURATION_FRAMES = 510
export const FLASH_FRAMES = 12
export const PROMPT_FRAMES = 96
/** Pause between the end of voice line 1 and the start of voice line 2. */
export const VOICE_PAUSE = 60
/** Minimum on-screen time per subtitle word (0.3s), so short clips stay readable. */
export const SUBTITLE_SECONDS_PER_WORD = 0.3
export const SUBTITLE_FADE_IN = 6
export const SUBTITLE_FADE_OUT = 10
/** Frames the CTA holds after the last subtitle has faded out. */
export const END_HOLD_FRAMES = 15

export type SubtitleWindow = {
  /** Frame the voice line starts; fully opaque from here (fade-in runs
   *  [start - SUBTITLE_FADE_IN, start)). */
  start: number
  /** First frame after full opacity; fade-out runs [end, end + SUBTITLE_FADE_OUT). */
  end: number
}

export type ReelTiming = {
  scrollStart: number
  outcomeEnd: number
  promptStart: number
  ctaStart: number
  voiceLine1Start: number
  voiceLine2Start: number
  subtitle1: SubtitleWindow
  subtitle2: SubtitleWindow
  durationInFrames: number
}

const wordCount = (text: string | undefined) =>
  (text ?? '').trim().split(/\s+/).filter(Boolean).length

/** Subtitle is fully opaque for the whole spoken line, and never shorter than
 *  SUBTITLE_SECONDS_PER_WORD per word. Fade-in happens before the audio. */
const subtitleWindow = (
  audioStart: number,
  audioFrames: number,
  text: string | undefined,
  fps: number,
): SubtitleWindow => {
  const minReadFrames = Math.ceil(
    wordCount(text) * SUBTITLE_SECONDS_PER_WORD * fps,
  )
  return {
    start: audioStart,
    end: audioStart + Math.max(audioFrames, minReadFrames),
  }
}

export const computeReelTiming = ({
  fps = 30,
  previewDurationFrames = 240,
  line1Frames,
  line2Frames,
  subtitleLine1,
  subtitleLine2,
}: {
  fps?: number
  previewDurationFrames?: number
  line1Frames: number
  line2Frames: number
  subtitleLine1?: string
  subtitleLine2?: string
}): ReelTiming => {
  // The site is on screen from frame 0 (the thumbnail frame) — no brand
  // poster before it.
  const scrollStart = 0
  const outcomeEnd = scrollStart + previewDurationFrames
  const promptStart = outcomeEnd + FLASH_FRAMES
  const ctaStart = promptStart + PROMPT_FRAMES

  // Line 1 is the hook during the outcome; line 2 is the closer during the
  // CTA, once the CTA has faded in (15 frames).
  const voiceLine1Start = scrollStart + 12
  const subtitle1 = subtitleWindow(
    voiceLine1Start,
    line1Frames,
    subtitleLine1,
    fps,
  )
  const voiceLine2Start = Math.max(
    subtitle1.end + SUBTITLE_FADE_OUT,
    voiceLine1Start + line1Frames + VOICE_PAUSE,
    ctaStart + 15,
  )
  const subtitle2 = subtitleWindow(
    voiceLine2Start,
    line2Frames,
    subtitleLine2,
    fps,
  )

  // Keep 17s unless the voice + subtitles need longer (long Odia / Santali /
  // Manipuri lines would otherwise be cut off mid-sentence).
  const durationInFrames = Math.max(
    BASE_DURATION_FRAMES,
    subtitle2.end + SUBTITLE_FADE_OUT + END_HOLD_FRAMES,
  )

  return {
    scrollStart,
    outcomeEnd,
    promptStart,
    ctaStart,
    voiceLine1Start,
    voiceLine2Start,
    subtitle1,
    subtitle2,
    durationInFrames,
  }
}

/** Opacity of a subtitle at `frame`: fades in just before the line starts,
 *  holds at 1 for the whole window, fades out after. */
export const subtitleOpacity = (frame: number, w: SubtitleWindow): number => {
  if (frame < w.start - SUBTITLE_FADE_IN) return 0
  if (frame < w.start)
    return (frame - (w.start - SUBTITLE_FADE_IN)) / SUBTITLE_FADE_IN
  if (frame < w.end) return 1
  if (frame < w.end + SUBTITLE_FADE_OUT)
    return 1 - (frame - w.end) / SUBTITLE_FADE_OUT
  return 0
}
