/**
 * MemeLabelVertical — corpus structure #2 (meme-label; Hupp Technologies
 * LeMpmu0M4uQ 6.18M): a white card with a header line, a clip inside it,
 * "me" / "ai" labels on the clip.
 *
 * Clips come only from the licence-proofed manifest (meme-manifest.ts); it
 * ships empty, so this template is off until a clip with paperwork is added.
 * Header = the window's hook. The finished site sits under the card from
 * frame 0 (site-first thumbnail), scrolling, so the meme always lands on
 * the real product.
 */
import React from 'react'
import {
  AbsoluteFill,
  Audio,
  Loop,
  OffthreadVideo,
  staticFile,
  useVideoConfig,
} from 'remotion'
import { UI_FONT } from '../showcase-fonts'
import { siteCtaVideo, siteLinkVideo } from '../cta'
import { displayHook, hookFontSize } from '../reel-layout'
import { memeLabelText, type MemeLabel } from '../meme-manifest'
import { AuroraBackdrop, COLORS, HOOK_SHADOW, fillCover } from './shared'

export type MemeLabelVerticalProps = {
  hookText?: string
  clipSrc: string
  clipSeconds: number
  labels: MemeLabel[]
  /** Winner site scroll capture (path under public/). */
  scrollVideo: string
  /** Scroll capture length; looped under a longer clip. */
  scrollSeconds: number
  /** No longer shown on screen (posts carry no links); kept for callers. */
  siteUrl?: string
  /** Session language; 'hi' gets the Hinglish CTA. */
  language?: string
  /** Generated site URL; when set it replaces the comment CTA (Video Website Link CTA flag). */
  siteLinkUrl?: string
  audioBed?: string
}

const CARD = { top: 96, width: 980, headerHeight: 250, clipHeight: 760 }
const SITE = { top: CARD.top + CARD.headerHeight + CARD.clipHeight + 60 }

export { memeDurationFrames } from '../meme-manifest'

export const MemeLabelVertical: React.FC<MemeLabelVerticalProps> = ({
  hookText,
  clipSrc,
  labels,
  scrollVideo,
  scrollSeconds,
  language,
  siteLinkUrl,
  audioBed,
}) => {
  const { fps } = useVideoConfig()
  const header = displayHook(hookText?.trim() || 'me vs ai', 'person')
  return (
    <AbsoluteFill style={{ background: COLORS.bg }}>
      <AuroraBackdrop />
      {audioBed && <Audio src={staticFile(audioBed)} volume={0.35} />}
      <div
        style={{
          position: 'absolute',
          top: CARD.top,
          left: (1080 - CARD.width) / 2,
          width: CARD.width,
          borderRadius: 36,
          background: '#ffffff',
          overflow: 'hidden',
          boxShadow: '0 30px 80px rgba(0,0,0,0.6)',
        }}
      >
        <div
          style={{
            height: CARD.headerHeight,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 48px',
            fontFamily: UI_FONT,
            fontSize: Math.min(72, hookFontSize(header)),
            fontWeight: 800,
            lineHeight: 1.1,
            color: '#0b0d14',
            textAlign: 'center',
          }}
        >
          {header}
        </div>
        <div style={{ position: 'relative', height: CARD.clipHeight }}>
          <OffthreadVideo
            src={staticFile(clipSrc)}
            style={fillCover('center')}
          />
          {labels.map((l, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: `${l.x * 100}%`,
                top: `${l.y * 100}%`,
                transform: 'translate(-50%, -50%)',
                fontFamily: UI_FONT,
                fontStyle: 'italic',
                fontSize: 64,
                fontWeight: 800,
                color: '#ffffff',
                WebkitTextStroke: '3px #000',
                textShadow: HOOK_SHADOW,
              }}
            >
              {memeLabelText(l.role)}
            </div>
          ))}
        </div>
      </div>
      {/* The real site, on screen from frame 0. */}
      <div
        style={{
          position: 'absolute',
          top: SITE.top,
          left: (1080 - CARD.width) / 2,
          width: CARD.width,
          bottom: 48,
          borderRadius: 28,
          overflow: 'hidden',
          border: `1px solid ${COLORS.accentBorder}`,
        }}
      >
        <Loop
          durationInFrames={Math.max(1, Math.floor(scrollSeconds * fps) - 1)}
        >
          <OffthreadVideo
            src={staticFile(scrollVideo)}
            muted
            style={fillCover('top')}
          />
        </Loop>
        <div
          style={{
            position: 'absolute',
            left: 20,
            bottom: 16,
            padding: '6px 18px',
            borderRadius: 999,
            background: 'rgba(0,8,22,0.8)',
            fontFamily: UI_FONT,
            fontSize: 26,
            fontWeight: 700,
            color: COLORS.text,
          }}
        >
          {siteLinkUrl
            ? siteLinkVideo(siteLinkUrl)
            : siteCtaVideo(language).line}
        </div>
      </div>
    </AbsoluteFill>
  )
}
