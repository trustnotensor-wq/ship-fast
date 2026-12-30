/**
 * GenerationShowcaseVertical — 1080x1920 (9:16) TikTok/Reels/Shorts composition.
 *
 * Format (30fps, 510 frames = 17s by default):
 *   0-240   (8s)       Outcome: the generated site scrolling inside a device
 *                      frame (phone bezel for responsive captures, browser
 *                      chrome for desktop-first ones) with the hook text in
 *                      a reserved band above it. Frame 0 — the thumbnail —
 *                      already shows the site and the hook: never open on a
 *                      logo (viral-corpus research: brand openers flop, the
 *                      artifact must be on screen by 3.5s, ideally frame 0).
 *   240-252 (0.4s)     Flash transition
 *   252-348 (~3.2s)    Prompt: the prompt that built this, typed out
 *   348-510            CTA: brand logo + comment prompt or website URL —
 *                      the brand lives at the end.
 */
import React from 'react'
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Img,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
  Easing,
  staticFile,
  delayRender,
  continueRender,
} from 'remotion'
import { SITE_LINK_SUB, siteCtaVideo, VIDEO_SITE_DOMAIN } from './cta'
import { BUNDLED_FONTS, UI_FONT, WORDMARK_FONT } from './showcase-fonts'
import { FLASH_FRAMES, computeReelTiming, subtitleOpacity } from './reel-timing'
import {
  BROWSER_WIDTH,
  HOOK_BAND,
  HOOK_LINE_HEIGHT,
  HOOK_MAX_WIDTH,
  PHONE,
  PHONE_SCREEN,
  displayHook,
  hookFontSize,
  type HookStyle,
} from './reel-layout'
import { reactionPrefixFrames } from './reaction-clips'

export type CaptureLayout = 'mobile' | 'desktop'

export type GenerationShowcaseVerticalProps = {
  promptText: string
  siteUrl: string
  scrollVideo?: string
  /** Which capture the scrollVideo is — picks the device frame treatment. */
  captureLayout?: CaptureLayout
  /** Duration of the outcome (scrolling) phase in frames. */
  previewDurationFrames?: number
  /** How many seconds the generation took. */
  generationSeconds?: number
  /** TTS reaction voice — pre-generated per language (manifest-driven). */
  reactionLanguage?: string
  reactionVoiceLine1?: string
  reactionVoiceLine2?: string
  reactionSubtitleLine1?: string
  reactionSubtitleLine2?: string
  reactionVoiceLine1Duration?: number
  reactionVoiceLine2Duration?: number
  /**
   * Opening hook from the viral brief (e.g. "Rate this site 👇"). Shown from
   * frame 0 (the thumbnail) in the band above the site for ~2.8s; the prompt
   * chip takes the band after it. Omit for the default opening.
   */
  hookText?: string
  /** Show the generated site URL in the CTA instead of asking viewers to comment. */
  showSiteLinkCta?: boolean
  /** 'person' (default): lower-case creator-style hook; 'as-written' keeps case. */
  hookStyle?: HookStyle
  /**
   * Optional reaction clip (path under public/) prepended for 1.0–1.5s with a
   * hard cut into the hook. Omit for no prefix (the default).
   */
  reactionClipSrc?: string
  reactionClipSeconds?: number
  // Kept for prop compatibility
  brandName?: string
  heroScreenshot?: string
  logo?: string
  generationDurationFrames?: number
  generationVideo?: string
}

// ─── Brand logo ───

// Load bundled fonts with delayRender so Remotion waits for them before
// capturing frames. Every glyph in this composition MUST come from a bundled
// font: the render container (Debian slim, no fontconfig, no /usr/share/fonts)
// has zero system fonts, so `system-ui` / `sans-serif` / `monospace` resolve
// to nothing and the text renders as blank space (empty PROMPT card, missing
// poster pill and CTA line). The font list + stacks live in ./showcase-fonts
// (unit-tested for per-script glyph coverage). Fonts are loaded eagerly: a
// FontFace only added to document.fonts loads lazily on first use, after
// Remotion may already have captured the frame.
if (
  typeof document !== 'undefined' &&
  document.documentElement.dataset.showcaseFonts !== 'registered'
) {
  // Guard against double registration on studio hot reload.
  document.documentElement.dataset.showcaseFonts = 'registered'
  const fontHandle = delayRender('Loading bundled fonts')
  const faces = BUNDLED_FONTS.map(
    (f) =>
      new FontFace(f.family, `url('${staticFile(f.file)}') format('woff2')`, {
        weight: f.weight,
        style: 'normal',
        display: 'block',
      }),
  )
  void Promise.allSettled(faces.map((f) => f.load()))
    .then((results) => {
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') document.fonts.add(faces[i])
        else console.warn('Font failed to load:', faces[i].family, r.reason)
      })
    })
    .finally(() => continueRender(fontHandle))
}

const splitGraphemes = (text: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? Array.from(
        new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
          text,
        ),
        (g) => g.segment,
      )
    : Array.from(text)

export const BrandLogo: React.FC<{ height?: number; glow?: string }> = ({
  height = 80,
  glow,
}) => {
  const iconHeight = height
  const iconWidth = iconHeight * 2.13
  const fontSize = height * 0.62
  const gap = height * 0.18
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap, filter: glow }}>
      <Img
        src={staticFile('assets/logo-icon.png')}
        style={{ height: iconHeight, width: iconWidth, objectFit: 'contain' }}
      />
      <span
        style={{
          fontFamily: WORDMARK_FONT,
          fontSize,
          fontWeight: 800,
          letterSpacing: `${-fontSize * 0.055}px`,
          color: '#f0f0f5',
          whiteSpace: 'nowrap',
          lineHeight: 1,
        }}
      >
        SHIP FAST
      </span>
    </div>
  )
}

export const COLORS = {
  bg: '#020413',
  bgGradient: `
    radial-gradient(circle at 50% 38%, rgba(41,232,255,0.2), transparent 22%),
    radial-gradient(circle at 73% 20%, rgba(166,74,255,0.2), transparent 31%),
    radial-gradient(circle at 22% 78%, rgba(17,72,214,0.2), transparent 34%),
    linear-gradient(180deg, #050714 0%, #0a0e25 46%, #030511 100%)`,
  accent: '#26e7ff',
  accentDim: 'rgba(38, 231, 255, 0.15)',
  accentGlow: 'rgba(38, 231, 255, 0.4)',
  accentBorder: 'rgba(38, 231, 255, 0.2)',
  text: '#f6fdff',
  surface: 'rgba(0, 8, 22, 0.72)',
}

const easeOut = Easing.bezier(0.16, 1, 0.3, 1)

const fadeIn = (frame: number, start: number, duration: number) =>
  interpolate(frame, [start, start + duration], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: easeOut,
  })

// Spring presets from current short-form motion research:
// snappy = default UI entrances, heavy = hero/result landings,
// bouncy = payoff moments only, smooth = subtle reveals
type SpringConfig = { damping: number; stiffness?: number; mass?: number }

const SPRING = {
  snappy: { damping: 20, stiffness: 200 },
  smooth: { damping: 200 },
  bouncy: { damping: 8 },
  heavy: { damping: 15, stiffness: 80, mass: 2 },
} as const

const springIn = (
  frame: number,
  start: number,
  fps: number,
  config: SpringConfig = SPRING.snappy,
) =>
  spring({
    frame: frame - start,
    fps,
    config,
  })

// ─── Aurora backdrop (animated gradient blobs + grid + vignette) ───

export const AuroraBackdrop: React.FC = () => {
  const frame = useCurrentFrame()
  const drift = (speed: number, phase: number, amp: number) =>
    Math.sin(frame * speed + phase) * amp

  const blob = (
    color: string,
    size: number,
    left: number,
    top: number,
    dx: number,
    dy: number,
    opacity: number,
  ): React.CSSProperties => ({
    position: 'absolute',
    left: `${left}%`,
    top: `${top}%`,
    width: size,
    height: size,
    borderRadius: '50%',
    background: `radial-gradient(circle, ${color} 0%, transparent 70%)`,
    filter: 'blur(70px)',
    transform: `translate(${dx}px, ${dy}px)`,
    opacity,
  })

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: COLORS.bgGradient }} />
      <div
        style={blob(
          'rgba(41,232,255,0.55)',
          900,
          18,
          12,
          drift(0.011, 0, 90),
          drift(0.008, 1.3, 60),
          0.5,
        )}
      />
      <div
        style={blob(
          'rgba(166,74,255,0.5)',
          1000,
          62,
          30,
          drift(0.009, 2.1, 110),
          drift(0.012, 0.6, 70),
          0.45,
        )}
      />
      <div
        style={blob(
          'rgba(17,72,214,0.6)',
          1100,
          30,
          68,
          drift(0.01, 4.2, 80),
          drift(0.007, 2.8, 90),
          0.5,
        )}
      />
      {/* Grid overlay */}
      <AbsoluteFill
        style={{
          backgroundImage:
            'linear-gradient(rgba(120,180,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(120,180,255,0.05) 1px, transparent 1px)',
          backgroundSize: '120px 120px',
          maskImage:
            'radial-gradient(ellipse at 50% 45%, black 30%, transparent 78%)',
          WebkitMaskImage:
            'radial-gradient(ellipse at 50% 45%, black 30%, transparent 78%)',
        }}
      />
      {/* Vignette */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.55) 100%)',
        }}
      />
    </div>
  )
}

// ─── Light Beams (ambient backdrop for prompt + CTA phases) ───
const LightBeams: React.FC = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const beamGradient = `linear-gradient(90deg, transparent, rgba(27,229,255,0.96), rgba(236,68,255,0.76), transparent)`
  const beamShadow = '0 0 22px rgba(28,225,255,0.55)'

  const pulse = (delaySec: number) => {
    const cycle = 2 * fps
    const lf = (frame + delaySec * fps) % cycle
    return 0.5 + 0.5 * Math.sin((lf / cycle) * Math.PI * 2 - Math.PI / 2)
  }

  const beamStyle = (
    top: string,
    rotate: string,
    delay: number,
    opacity: number,
  ): React.CSSProperties => {
    const xPercent = interpolate(pulse(delay), [0, 1], [-120, 120])
    return {
      position: 'absolute',
      left: '-18vw',
      top,
      height: 3,
      width: '42vw',
      transform: `translateX(${xPercent}%) ${rotate}`,
      borderRadius: 999,
      background: beamGradient,
      boxShadow: beamShadow,
      opacity: opacity * pulse(delay),
    }
  }

  return (
    <div
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 1 }}
    >
      <span style={beamStyle('24%', 'rotate(-9deg)', 0, 0.55)} />
      <span style={beamStyle('48%', 'rotate(7deg)', 1.4, 0.4)} />
      <span style={beamStyle('70%', 'rotate(-15deg)', 2.9, 0.3)} />
    </div>
  )
}

// ─── Device frames ───

export const PhoneFrame: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div
    style={{
      position: 'relative',
      width: PHONE.width,
      padding: PHONE.padding,
      borderRadius: 72,
      background: 'linear-gradient(160deg, #181b28, #060810)',
      border: '1px solid rgba(140,170,255,0.22)',
      boxShadow:
        '0 0 0 1px rgba(0,0,0,0.6), 0 30px 80px rgba(0,0,0,0.65), 0 0 90px rgba(37,207,255,0.12)',
    }}
  >
    {/* Side buttons */}
    {[
      { left: -5, top: 190, height: 54 },
      { left: -5, top: 280, height: 96 },
      { left: -5, top: 396, height: 96 },
      { right: -5, top: 300, height: 140 },
    ].map((b, i) => (
      <div
        key={i}
        style={{
          position: 'absolute',
          ...b,
          width: 5,
          borderRadius: 3,
          background: 'linear-gradient(180deg, #232839, #0a0d18)',
        }}
      />
    ))}
    <div
      style={{
        position: 'relative',
        borderRadius: 60,
        overflow: 'hidden',
        background: '#000',
        // Shorter than the 390:844 capture: the footage fills the width and
        // is anchored to the top, so the site reads large and its nav stays
        // visible; the bottom of each viewport scrolls into view anyway.
        width: PHONE_SCREEN.width,
        height: PHONE_SCREEN.height,
      }}
    >
      {children}
      {/* Screen glare */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(115deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.02) 22%, transparent 42%)',
          pointerEvents: 'none',
        }}
      />
    </div>
  </div>
)

/** Mock browser window. The address bar is deliberately empty: no link is ever shown in a video. */
export const BrowserFrame: React.FC<{
  children: React.ReactNode
}> = ({ children }) => (
  <div
    style={{
      width: BROWSER_WIDTH,
      borderRadius: 22,
      overflow: 'hidden',
      background: '#0b0d14',
      border: '1px solid rgba(140,170,255,0.22)',
      boxShadow: '0 30px 80px rgba(0,0,0,0.65), 0 0 90px rgba(37,207,255,0.12)',
    }}
  >
    {/* Chrome bar */}
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 64,
        padding: '0 22px',
        gap: 14,
        background: 'linear-gradient(180deg, #141828, #0d1020)',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      <div style={{ display: 'flex', gap: 9 }}>
        {['#ff5f57', '#febc2e', '#28c840'].map((c) => (
          <div
            key={c}
            style={{
              width: 15,
              height: 15,
              borderRadius: '50%',
              background: c,
              opacity: 0.85,
            }}
          />
        ))}
      </div>
      <div
        style={{
          flex: 1,
          marginLeft: 12,
          padding: '9px 20px',
          borderRadius: 999,
          background: 'rgba(255,255,255,0.07)',
          border: '1px solid rgba(255,255,255,0.08)',
          fontFamily: UI_FONT,
          fontSize: 21,
          color: 'rgba(255,255,255,0.65)',
          letterSpacing: '0.01em',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      />
    </div>
    <div style={{ position: 'relative', aspectRatio: '1280 / 800' }}>
      {children}
      {/* Screen glare */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(115deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.015) 25%, transparent 45%)',
          pointerEvents: 'none',
        }}
      />
    </div>
  </div>
)

// ─── Main composition — 15s (450 frames at 30fps) ──────────

/**
 * Composition entry. With `reactionClipSrc`, plays the reaction clip first and
 * hard-cuts into the showcase (Root's calculateMetadata extends the duration
 * by the same frames); without it, renders the showcase unchanged.
 */
export const GenerationShowcaseVertical: React.FC<
  GenerationShowcaseVerticalProps
> = (props) => {
  const { fps, durationInFrames } = useVideoConfig()
  const prefix = reactionPrefixFrames(
    fps,
    props.reactionClipSrc,
    props.reactionClipSeconds,
  )
  if (!props.reactionClipSrc || prefix === 0) return <ShowcaseBody {...props} />
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <Sequence durationInFrames={prefix}>
        <OffthreadVideo
          src={staticFile(props.reactionClipSrc)}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </Sequence>
      <Sequence from={prefix} durationInFrames={durationInFrames - prefix}>
        <ShowcaseBody {...props} />
      </Sequence>
    </AbsoluteFill>
  )
}

const ShowcaseBody: React.FC<GenerationShowcaseVerticalProps> = ({
  promptText,
  scrollVideo,
  captureLayout = 'mobile',
  showSiteLinkCta = false,
  previewDurationFrames = 240,
  reactionVoiceLine1 = 'assets/reaction-en-line1.mp3',
  reactionVoiceLine2 = 'assets/reaction-en-line2.mp3',
  reactionSubtitleLine1 = 'Wait, look at this. I made this whole site from one prompt with Ship Fast.',
  reactionSubtitleLine2 = 'You have to try this.',
  reactionVoiceLine1Duration = 163,
  reactionVoiceLine2Duration = 69,
  reactionLanguage = 'en',
  hookText,
  hookStyle = 'person',
}) => {
  const cta = siteCtaVideo(reactionLanguage)
  const hook = hookText?.trim()
    ? displayHook(hookText.trim(), hookStyle)
    : undefined
  const frame = useCurrentFrame()
  const { fps, durationInFrames } = useVideoConfig()

  // Slow global camera push across the whole video — adds depth to flat UI
  const cameraPush = interpolate(frame, [0, durationInFrames], [1, 1.035], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })

  // Phase boundaries + voice/subtitle windows (shared with render-pipeline,
  // which sizes the composition from the same function).
  const timing = computeReelTiming({
    fps,
    previewDurationFrames,
    line1Frames: reactionVoiceLine1Duration,
    line2Frames: reactionVoiceLine2Duration,
    subtitleLine1:
      reactionLanguage !== 'en' ? reactionSubtitleLine1 : undefined,
    subtitleLine2:
      reactionLanguage !== 'en' ? reactionSubtitleLine2 : undefined,
  })

  // ─── Phase 1: Outcome — generated site scrolling in a device frame ───
  // Fully on screen at frame 0: that frame is the feed thumbnail, and it must
  // be the site + hook, not a brand card (no poster, no fade-in).
  const SCROLL_START = timing.scrollStart
  const OUTCOME_END = timing.outcomeEnd
  const outcomeIn = 1
  const outcomeFadeOut = interpolate(
    frame,
    [OUTCOME_END - 8, OUTCOME_END],
    [1, 0],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  // No entrance animation — the device is in place on the thumbnail frame.
  const deviceScale = 1
  const deviceY = 0
  // Micro-tilt — slow 3D drift on the device reads "premium product video"
  const deviceTilt = Math.sin(frame / 70) * 2
  // Exit drift into the flash — leans toward the camera while lifting away
  const outcomeExit = interpolate(
    frame,
    [OUTCOME_END - 8, OUTCOME_END],
    [0, 1],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  const deviceExitScale = 1 + outcomeExit * 0.06
  const deviceExitY = -outcomeExit * 44
  // Gentle float once the entrance settle completes
  const deviceBob =
    frame > SCROLL_START + 16 ? Math.sin((frame - SCROLL_START) / 18) * 7 : 0
  // Viral hook banner over the opening of the scroll, then hands the slot
  // to the prompt chip. Without a hook the chip appears as before.
  const HOOK_END = SCROLL_START + 84
  // Opaque from frame 0 (thumbnail), fades out into the prompt chip.
  const hookOpacity = hook
    ? interpolate(frame, [HOOK_END - 8, HOOK_END], [1, 0], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 0
  // Prompt chip shown above the device while the site scrolls
  const chipOpacity =
    fadeIn(frame, hook ? HOOK_END : SCROLL_START + 20, 12) * outcomeFadeOut
  // Scroll progress bar along the top edge — retention device
  const outcomeProgress = interpolate(
    frame,
    [SCROLL_START, OUTCOME_END],
    [0, 1],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  const chipGraphemes = splitGraphemes(promptText)
  const chipPrompt =
    chipGraphemes.length > 44
      ? `${chipGraphemes
          .slice(0, 44)
          .join('')
          .replace(/\s+\S*$/, '')}…`
      : promptText

  // ─── Flash transition ───
  const FLASH_FRAME = OUTCOME_END
  const flashOpacity = interpolate(
    frame,
    [FLASH_FRAME, FLASH_FRAME + 2, FLASH_FRAME + FLASH_FRAMES],
    [0, 0.9, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  )

  // ─── Phase 3: Prompt ───
  const PROMPT_START = timing.promptStart
  const PROMPT_END = timing.ctaStart
  const promptOpacity = fadeIn(frame, PROMPT_START, 10)
  const promptFadeOut = interpolate(
    frame,
    [PROMPT_END - 10, PROMPT_END],
    [1, 0],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  // Card springs up into place, then drifts up and out into the CTA
  const promptEntrance = springIn(frame, PROMPT_START, fps)
  const promptCardY = interpolate(promptEntrance, [0, 1], [56, 0])
  const promptCardScale = interpolate(promptEntrance, [0, 1], [0.96, 1])
  const promptExitY = interpolate(
    frame,
    [PROMPT_END - 10, PROMPT_END],
    [0, -36],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  // Morph out — card pushes toward the camera as it hands off to the CTA
  const promptExitScale = interpolate(
    frame,
    [PROMPT_END - 10, PROMPT_END],
    [1, 1.12],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )
  // Generate button pops in with a playful overshoot once typing completes
  const genButtonPop = springIn(frame, PROMPT_START + 68, fps, {
    damping: 12,
    stiffness: 140,
  })
  // Type by grapheme cluster, not UTF-16 unit, so Indic conjuncts and
  // vowel signs never render half-typed (dangling halant / dotted circle).
  const promptGraphemes = splitGraphemes(promptText)
  const typedLength = Math.floor(
    interpolate(
      frame,
      [PROMPT_START + 5, PROMPT_START + 80],
      [0, promptGraphemes.length],
      {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      },
    ),
  )
  const typedText = promptGraphemes.slice(0, typedLength).join('')
  // Shimmer sweep position for the Generate button (loops every 50 frames)
  const genShimmerX = interpolate(frame % 50, [0, 50], [-130, 230], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  const cursorOpacity =
    typedLength < promptGraphemes.length
      ? Math.round(frame / 8) % 2 === 0
        ? 1
        : 0
      : 0

  // ─── Phase 4: CTA ───
  const CTA_START = PROMPT_END
  const ctaOpacity = fadeIn(frame, CTA_START, 15)
  // Logo springs in with overshoot, text and pill stagger in behind it
  const ctaLogoSpring = springIn(frame, CTA_START, fps, {
    damping: 12,
    stiffness: 100,
  })
  const logoZoomIn = interpolate(ctaLogoSpring, [0, 1], [0.3, 1])
  const ctaTextRise = springIn(frame, CTA_START + 18, fps, SPRING.smooth)
  const ctaPillPop = springIn(frame, CTA_START + 30, fps, {
    damping: 12,
    stiffness: 140,
  })
  const logoGlow = interpolate(
    frame,
    [CTA_START, CTA_START + 15, CTA_START + 35],
    [0, 1, 0.3],
    {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    },
  )

  // ─── TTS reaction voice timing ───
  // Line 1 plays during the outcome (site scrolling) — the "hook" reaction.
  // Line 2 plays during the CTA — the closing reaction. Each subtitle stays
  // fully opaque for its whole spoken line (>= 0.3s/word).
  const VOICE_LINE1_START = timing.voiceLine1Start
  const voiceLine2Start = timing.voiceLine2Start
  const showSubtitles = reactionLanguage !== 'en'
  const sub1Opacity = subtitleOpacity(frame, timing.subtitle1)
  const sub2Opacity = subtitleOpacity(frame, timing.subtitle2)

  const SUBTITLE_BOTTOM = 540 // px from top of frame to subtitle baseline box

  const scrollContent = scrollVideo ? (
    <OffthreadVideo
      src={staticFile(scrollVideo)}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: 'top',
      }}
    />
  ) : null

  return (
    <AbsoluteFill
      style={{ background: COLORS.bg, transform: `scale(${cameraPush})` }}
    >
      <AuroraBackdrop />
      <LightBeams />

      {/* TTS reaction voice — line 1 during outcome, line 2 during CTA */}
      <Sequence from={VOICE_LINE1_START}>
        <Audio src={staticFile(reactionVoiceLine1)} volume={0.9} />
      </Sequence>
      <Sequence from={voiceLine2Start}>
        <Audio src={staticFile(reactionVoiceLine2)} volume={0.9} />
      </Sequence>

      {/* ─── Phase 2: Outcome — scrolling site in a device frame ─── */}
      {outcomeIn * outcomeFadeOut > 0 && (
        <Sequence from={0} durationInFrames={OUTCOME_END}>
          <AbsoluteFill
            style={{
              opacity: outcomeIn * outcomeFadeOut,
              zIndex: 3,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Progress bar — how far through the site tour we are */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                height: 6,
                width: `${outcomeProgress * 100}%`,
                background: `linear-gradient(90deg, ${COLORS.accent}, rgba(166,74,255,0.9))`,
                boxShadow: `0 0 18px ${COLORS.accentGlow}`,
              }}
            />
            {/* Pedestal glow under the device */}
            <div
              style={{
                position: 'absolute',
                bottom: '11%',
                left: '50%',
                transform: 'translateX(-50%)',
                width: 820,
                height: 260,
                borderRadius: '50%',
                background: `radial-gradient(ellipse, ${COLORS.accentGlow} 0%, transparent 70%)`,
                filter: 'blur(50px)',
                opacity: 0.35,
              }}
            />
            {/* Viral hook — white sans with shadow, in its own band so it
                never covers the site (frame 0 = thumbnail). */}
            {hookOpacity > 0 && (
              <div
                style={{
                  position: 'absolute',
                  top: HOOK_BAND.top,
                  height: HOOK_BAND.height,
                  left: 0,
                  right: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: hookOpacity,
                  zIndex: 5,
                }}
              >
                <div
                  style={{
                    maxWidth: HOOK_MAX_WIDTH,
                    fontFamily: UI_FONT,
                    fontSize: hookFontSize(hook ?? ''),
                    fontWeight: 800,
                    lineHeight: HOOK_LINE_HEIGHT,
                    letterSpacing: '-0.01em',
                    color: '#ffffff',
                    textAlign: 'center',
                    textShadow:
                      '0 4px 18px rgba(0,0,0,0.85), 0 2px 4px rgba(0,0,0,0.9)',
                  }}
                >
                  {hook}
                </div>
              </div>
            )}
            {/* Prompt chip — what was asked, visible during the scroll */}
            {chipOpacity > 0 && (
              <div
                style={{
                  position: 'absolute',
                  top: HOOK_BAND.top,
                  height: HOOK_BAND.height,
                  left: 0,
                  right: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: chipOpacity,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 18,
                    maxWidth: 980,
                    padding: '18px 34px',
                    borderRadius: 999,
                    background: COLORS.surface,
                    border: `1px solid ${COLORS.accentBorder}`,
                    boxShadow: `0 0 30px ${COLORS.accentDim}`,
                    backdropFilter: 'blur(16px)',
                  }}
                >
                  <Img
                    src={staticFile('assets/logo-icon.png')}
                    style={{ height: 40, width: 85, objectFit: 'contain' }}
                  />
                  <span
                    style={{
                      fontFamily: UI_FONT,
                      fontSize: 36,
                      fontWeight: 500,
                      color: COLORS.text,
                      opacity: 0.92,
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {chipPrompt}
                  </span>
                </div>
              </div>
            )}
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                // Phone: pinned under the hook band. Browser window: centred
                // in the space below the band.
                top: captureLayout === 'desktop' ? undefined : PHONE.top,
                bottom: captureLayout === 'desktop' ? 0 : undefined,
                height:
                  captureLayout === 'desktop'
                    ? 1920 - HOOK_BAND.top - HOOK_BAND.height
                    : undefined,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `perspective(1600px) rotateY(${deviceTilt}deg) scale(${deviceScale * deviceExitScale}) translateY(${deviceY + deviceBob + deviceExitY}px)`,
              }}
            >
              {captureLayout === 'desktop' ? (
                <BrowserFrame>{scrollContent}</BrowserFrame>
              ) : (
                <PhoneFrame>{scrollContent}</PhoneFrame>
              )}
            </div>
          </AbsoluteFill>
        </Sequence>
      )}

      {/* ─── Flash ─── */}
      <AbsoluteFill
        style={{
          background: 'linear-gradient(180deg, #ffffff, #b8f3ff)',
          opacity: flashOpacity,
          zIndex: 50,
        }}
      />

      {/* ─── Subtitles (only for Indian languages) ─── */}
      {showSubtitles && sub1Opacity > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: 1920 - SUBTITLE_BOTTOM,
            left: 0,
            right: 0,
            textAlign: 'center',
            // Above the CTA layer (zIndex 10): line 2 always plays during the
            // CTA and long line-1 clips run into it. SUBTITLE_BOTTOM keeps the
            // text in the empty band above the CTA logo.
            zIndex: 11,
            opacity: sub1Opacity,
            padding: '0 80px',
          }}
        >
          <div
            style={{
              display: 'inline-block',
              fontFamily: UI_FONT,
              fontSize: 44,
              fontWeight: 700,
              color: '#ffffff',
              letterSpacing: '-0.02em',
              textShadow:
                '0 0 30px rgba(38,231,255,0.6), 0 2px 8px rgba(0,0,0,0.9)',
              lineHeight: 1.25,
              background: 'rgba(0,0,0,0.5)',
              borderRadius: 12,
              padding: '8px 20px',
            }}
          >
            {reactionSubtitleLine1}
          </div>
        </div>
      )}
      {showSubtitles && sub2Opacity > 0 && (
        <div
          style={{
            position: 'absolute',
            bottom: 1920 - SUBTITLE_BOTTOM,
            left: 0,
            right: 0,
            textAlign: 'center',
            // Above the CTA layer (zIndex 10): line 2 always plays during the
            // CTA and long line-1 clips run into it. SUBTITLE_BOTTOM keeps the
            // text in the empty band above the CTA logo.
            zIndex: 11,
            opacity: sub2Opacity,
            padding: '0 80px',
          }}
        >
          <div
            style={{
              display: 'inline-block',
              fontFamily: UI_FONT,
              fontSize: 44,
              fontWeight: 700,
              color: '#ffffff',
              letterSpacing: '-0.02em',
              textShadow:
                '0 0 30px rgba(38,231,255,0.6), 0 2px 8px rgba(0,0,0,0.9)',
              lineHeight: 1.25,
              background: 'rgba(0,0,0,0.5)',
              borderRadius: 12,
              padding: '8px 20px',
            }}
          >
            {reactionSubtitleLine2}
          </div>
        </div>
      )}

      {/* ─── Phase 3: Prompt ─── */}
      {promptOpacity * promptFadeOut > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: promptOpacity * promptFadeOut,
            zIndex: 5,
            padding: '0 60px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 920,
              borderRadius: 20,
              background: COLORS.surface,
              border: `1px solid ${COLORS.accentBorder}`,
              boxShadow: `0 0 35px ${COLORS.accentDim}`,
              backdropFilter: 'blur(20px)',
              overflow: 'hidden',
              transform: `translateY(${promptCardY + promptExitY}px) scale(${promptCardScale * promptExitScale})`,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                padding: '18px 28px',
                borderBottom: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <Img
                src={staticFile('assets/logo-icon.png')}
                style={{
                  height: 30,
                  width: 64,
                  objectFit: 'contain',
                  filter: `drop-shadow(0 0 12px ${COLORS.accentGlow})`,
                }}
              />
              <span
                style={{
                  fontFamily: UI_FONT,
                  fontSize: 20,
                  fontWeight: 700,
                  letterSpacing: '0.22em',
                  color: COLORS.accent,
                  textTransform: 'uppercase' as const,
                }}
              >
                Prompt
              </span>
            </div>
            <div style={{ padding: '26px 28px' }}>
              <div
                style={{
                  fontFamily: UI_FONT,
                  fontSize: 34,
                  lineHeight: 1.45,
                  color: COLORS.text,
                  minHeight: 150,
                }}
              >
                {typedText}
                {cursorOpacity === 1 && (
                  <span
                    style={{
                      display: 'inline-block',
                      width: 4,
                      height: 38,
                      borderRadius: 2,
                      background: COLORS.accent,
                      boxShadow: `0 0 14px ${COLORS.accentGlow}`,
                      marginLeft: 2,
                      verticalAlign: 'middle',
                    }}
                  />
                )}
              </div>
              <div
                style={{
                  marginTop: 18,
                  display: 'flex',
                  justifyContent: 'flex-end',
                  opacity: Math.min(genButtonPop, 1),
                  transform: `scale(${interpolate(genButtonPop, [0, 1], [0.6, 1])})`,
                  transformOrigin: '100% 50%',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    overflow: 'hidden',
                    padding: '14px 34px',
                    borderRadius: 12,
                    background: `linear-gradient(135deg, ${COLORS.accent}, #1caaff)`,
                    color: COLORS.bg,
                    fontFamily: UI_FONT,
                    fontSize: 23,
                    fontWeight: 700,
                    boxShadow: `0 6px 24px ${COLORS.accentDim}`,
                  }}
                >
                  Generate →
                  <span
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${genShimmerX}%`,
                      width: '45%',
                      background:
                        'linear-gradient(100deg, transparent, rgba(255,255,255,0.5), transparent)',
                      transform: 'skewX(-18deg)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Phase 4: CTA — comment prompt or website URL + logo ─── */}
      {ctaOpacity > 0 && (
        <AbsoluteFill
          style={{
            background: COLORS.bg,
            opacity: ctaOpacity,
            zIndex: 10,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '190px 0 230px',
          }}
        >
          <AuroraBackdrop />
          {/* Rising particles */}
          {[...Array(14)].map((_, i) => {
            const x = (i * 197 + 60) % 1000
            const speed = 2.2 + (i % 4) * 0.9
            const y = 1980 - ((frame * speed + i * 283) % 2160)
            const size = 4 + (i % 3) * 3
            const edgeFade = interpolate(y, [0, 260, 1700, 1980], [0, 1, 1, 0])
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: x,
                  top: y,
                  width: size,
                  height: size,
                  borderRadius: '50%',
                  background:
                    i % 2 === 0 ? COLORS.accent : 'rgba(166,74,255,0.9)',
                  boxShadow: `0 0 ${size * 2}px ${COLORS.accentGlow}`,
                  opacity: 0.4 * edgeFade,
                }}
              />
            )
          })}
          <div
            style={{
              position: 'absolute',
              width: 800 * logoGlow,
              height: 800 * logoGlow,
              borderRadius: '50%',
              background: `radial-gradient(circle, ${COLORS.accentGlow} 0%, transparent 70%)`,
              opacity: logoGlow * 0.5,
            }}
          />
          <div style={{ textAlign: 'center', position: 'relative' }}>
            <div
              style={{
                transform: `scale(${logoZoomIn})`,
                marginBottom: 160,
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <BrandLogo
                height={130}
                glow={`drop-shadow(0 0 ${50 * logoGlow}px ${COLORS.accentGlow})`}
              />
            </div>
            <div
              style={{
                position: 'relative',
                display: 'inline-block',
                overflow: 'hidden',
                boxSizing: 'border-box',
                padding: '22px 64px',
                borderRadius: 999,
                border: `1.5px solid ${COLORS.accentBorder}`,
                background: COLORS.accentDim,
                boxShadow: `0 0 44px ${COLORS.accentDim}, inset 0 0 26px rgba(38,231,255,0.08)`,
                opacity: Math.min(ctaPillPop, 1),
                transform: `scale(${interpolate(ctaPillPop, [0, 1], [0.75, 1])})`,
              }}
            >
              <span
                style={{
                  fontFamily: WORDMARK_FONT,
                  fontSize: 52,
                  fontWeight: 800,
                  color: COLORS.accent,
                  letterSpacing: '0.02em',
                  lineHeight: 1.3,
                }}
              >
                {showSiteLinkCta ? VIDEO_SITE_DOMAIN : cta.line}
              </span>
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${genShimmerX}%`,
                  width: '40%',
                  background:
                    'linear-gradient(100deg, transparent, rgba(255,255,255,0.35), transparent)',
                  transform: 'skewX(-18deg)',
                }}
              />
            </div>
            <div
              style={{
                fontFamily: UI_FONT,
                fontSize: 46,
                fontWeight: 600,
                color: COLORS.text,
                marginTop: 70,
                opacity: Math.min(ctaTextRise, 1),
                transform: `translateY(${interpolate(ctaTextRise, [0, 1], [28, 0])}px)`,
              }}
            >
              {showSiteLinkCta ? SITE_LINK_SUB : cta.sub}
            </div>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  )
}
