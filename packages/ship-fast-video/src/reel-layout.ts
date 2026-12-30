/**
 * Layout of the reel's opening (1080x1920): a reserved hook band on top, the
 * site preview below it. Kept free of Remotion imports so the geometry is
 * unit-tested in Node.
 *
 * Review of three staging reels (2026-10-19) found: the phone frame was 664px
 * wide (61% of the frame) so the site read small; the hook was 56–60px; and a
 * two-line hook banner sat at y=112 directly over the top of the phone, hiding
 * the site's own nav. The band below is reserved for the hook (and later the
 * prompt chip) and the device starts under it.
 */

export const FRAME = { width: 1080, height: 1920 } as const

/** Hook band: room for three lines of the largest hook size. */
export const HOOK_BAND = { top: 96, height: 300 } as const
export const HOOK_LINE_HEIGHT = 1.1
export const HOOK_MAX_WIDTH = 980

/** Phone preview: ≥80% of the frame width, directly under the hook band. */
export const PHONE = {
  width: 900,
  /** Bezel padding around the screen. */
  padding: 12,
  top: HOOK_BAND.top + HOOK_BAND.height + 24,
  bottomMargin: 48,
} as const

export const PHONE_SCREEN = {
  width: PHONE.width - PHONE.padding * 2,
  height: FRAME.height - PHONE.top - PHONE.bottomMargin - PHONE.padding * 2,
} as const

/** Desktop-first captures (1280x800) sit in a browser window this wide. */
export const BROWSER_WIDTH = 1000

/** Hook type size: ≥64px always; 80px when the line is short. */
export const hookFontSize = (text: string): number =>
  [...text].length <= 34 ? 80 : 66

export type HookStyle = 'person' | 'as-written'

/**
 * "person" style (default): lower-case, like a creator typing a caption —
 * the viral-corpus research found brand-voice openers underperform and
 * partner/UGC accounts post lower-case first-person text.
 */
export const displayHook = (text: string, style: HookStyle = 'person') =>
  style === 'person' ? text.toLocaleLowerCase('en-US') : text
