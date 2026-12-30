/**
 * Judge frames — what the LLM vision judge looks at.
 *
 * The 800×500 Slack/gallery thumbnail shows only the first screen, so the
 * judge failed `brief_match` for every section below the fold and could not
 * see small-text contrast. The judge instead gets ONE full-page capture at
 * 1280px wide, split into up to three 1280×800 screens.
 *
 * The capture (`captureSiteScreens`, html-ssr-capture.ts) waits for the page
 * to settle first (`@ship-fast/engine/capture-settle.ts`): the loader gone,
 * fonts and photos in, and the page walked down and back up so scroll-reveal
 * sections (IntersectionObserver / GSAP) are painted rather than left at
 * opacity 0 below the fold. The gallery/Slack thumbnail is shot from that
 * same settled page.
 */
import { PNG } from 'pngjs'

export const JUDGE_FRAME_WIDTH = 1280
export const JUDGE_FRAME_HEIGHT = 800
export const JUDGE_MAX_FRAMES = 3

export const splitJudgeFrames = (
  png: Uint8Array,
  maxFrames = JUDGE_MAX_FRAMES,
): Uint8Array[] => {
  const full = PNG.sync.read(Buffer.from(png))
  const frames: Uint8Array[] = []
  for (
    let top = 0;
    top < full.height && frames.length < maxFrames;
    top += JUDGE_FRAME_HEIGHT
  ) {
    const height = Math.min(JUDGE_FRAME_HEIGHT, full.height - top)
    // a sliver at the bottom is footer padding, not a screen worth judging
    if (frames.length > 0 && height < JUDGE_FRAME_HEIGHT / 3) break
    const frame = new PNG({ width: full.width, height })
    PNG.bitblt(full, frame, 0, top, full.width, height, 0, 0)
    frames.push(new Uint8Array(PNG.sync.write(frame)))
  }
  return frames
}
