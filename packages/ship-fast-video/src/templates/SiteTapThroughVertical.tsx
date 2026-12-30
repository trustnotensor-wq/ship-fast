/**
 * SiteTapThroughVertical — corpus structure #1, "someone made THIS" →
 * website click-through (gJuEsBP1tco 8.06M), faceless variant:
 *
 *   0–1.5s  person-style "pov: …" caption over the finished site's hero
 *           (frame 0 = thumbnail = site + caption, in the reserved band)
 *   cut     hard cut into a real tap-through: wheel-scroll input between
 *           hero → mid section(s) → CTA/contact, ~1–1.5s per step, a real
 *           tap ring on the CTA, ending on that "final card" — then loops.
 *
 * The caption is a POV frame of the window's hook (reel-templates.povCaption)
 * — it never claims a real person built the site.
 */
import React from 'react'
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  staticFile,
  useVideoConfig,
} from 'remotion'
import { siteCtaVideo, siteLinkVideo } from '../cta'
import { PHONE_SCREEN } from '../reel-layout'
import { povCaption } from '../reel-templates'
import { CAPTION_SECONDS, tapThroughDurationFrames } from '../tapthrough-plan'

export { tapThroughDurationFrames } from '../tapthrough-plan'
import {
  AuroraBackdrop,
  COLORS,
  HookBand,
  HookText,
  Pill,
  PhoneSlot,
  TapRing,
  fillCover,
  viewportToScreen,
} from './shared'

export type SiteTapThroughVerticalProps = {
  hookText?: string
  /** Tap-through capture (path under public/). */
  tapVideo: string
  tapSeconds: number
  /** Footage start: skip the capture's hero dwell so the cut lands on motion. */
  tapStartSeconds?: number
  taps?: Array<{ t: number; x: number; y: number }>
  viewport: { width: number; height: number }
  /** Finished site hero (path under public/). */
  heroImage: string
  /** No longer shown on screen (posts carry no links); kept for callers. */
  siteUrl?: string
  /** Session language; 'hi' gets the Hinglish CTA. */
  language?: string
  /** Generated site URL; when set it replaces the comment CTA (Video Website Link CTA flag). */
  siteLinkUrl?: string
  audioBed?: string
}

export const SiteTapThroughVertical: React.FC<SiteTapThroughVerticalProps> = ({
  hookText,
  tapVideo,
  tapSeconds,
  tapStartSeconds = 0,
  taps = [],
  viewport,
  heroImage,
  language,
  siteLinkUrl,
  audioBed,
}) => {
  const { fps } = useVideoConfig()
  const captionFrames = Math.round(CAPTION_SECONDS * fps)
  const tapFrames =
    tapThroughDurationFrames({ tapSeconds, tapStartSeconds }, fps) -
    captionFrames
  const caption = povCaption(hookText ?? '')
  return (
    <AbsoluteFill style={{ background: COLORS.bg }}>
      <AuroraBackdrop />
      {audioBed && <Audio src={staticFile(audioBed)} volume={0.9} />}

      {/* 0–1.5s: POV caption over the finished site (thumbnail frame) */}
      <Sequence durationInFrames={captionFrames}>
        <HookBand>
          <HookText text={caption} />
        </HookBand>
        <PhoneSlot>
          <Img src={staticFile(heroImage)} style={fillCover('top')} />
        </PhoneSlot>
      </Sequence>

      {/* hard cut → real tap-through, ending on the CTA "final card" */}
      <Sequence from={captionFrames} durationInFrames={tapFrames}>
        <HookBand>
          <Pill fontSize={30}>
            {siteLinkUrl
              ? siteLinkVideo(siteLinkUrl)
              : siteCtaVideo(language).line}
          </Pill>
        </HookBand>
        <PhoneSlot>
          <OffthreadVideo
            src={staticFile(tapVideo)}
            startFrom={Math.round(tapStartSeconds * fps)}
            muted
            style={fillCover('top')}
          />
          {taps
            .filter((t) => t.t >= tapStartSeconds)
            .map((t, i) => {
              const at = viewportToScreen(t, viewport, PHONE_SCREEN, 0)
              return (
                <TapRing
                  key={i}
                  at={Math.round((t.t - tapStartSeconds) * fps)}
                  x={at.x}
                  y={at.y}
                />
              )
            })}
        </PhoneSlot>
      </Sequence>
    </AbsoluteFill>
  )
}
