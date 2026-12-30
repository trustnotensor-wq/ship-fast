/**
 * Pieces shared by the corpus templates. Importing GenerationShowcaseVertical
 * also registers the bundled fonts (module side effect) — every glyph here
 * must come from those fonts; the render container has no system fonts.
 */
import React from 'react'
import { interpolate, useCurrentFrame } from 'remotion'
import { UI_FONT, WORDMARK_FONT } from '../showcase-fonts'
import {
  HOOK_BAND,
  HOOK_LINE_HEIGHT,
  HOOK_MAX_WIDTH,
  BROWSER_WIDTH,
  FRAME,
  PHONE,
  PHONE_SCREEN,
  hookFontSize,
} from '../reel-layout'
import { BrowserFrame, COLORS, PhoneFrame } from '../GenerationShowcaseVertical'

export {
  AuroraBackdrop,
  COLORS,
  PhoneFrame,
} from '../GenerationShowcaseVertical'

/** The reserved band above the site (#321): text never covers the site. */
export const HookBand: React.FC<{
  children: React.ReactNode
  opacity?: number
}> = ({ children, opacity = 1 }) => (
  <div
    style={{
      position: 'absolute',
      top: HOOK_BAND.top,
      height: HOOK_BAND.height,
      left: 0,
      right: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 14,
      opacity,
      zIndex: 5,
    }}
  >
    {children}
  </div>
)

export const HOOK_SHADOW =
  '0 4px 18px rgba(0,0,0,0.85), 0 2px 4px rgba(0,0,0,0.9)'

/** Cluster A caption style: white sans with shadow, centred. */
export const HookText: React.FC<{ text: string }> = ({ text }) => (
  <div
    style={{
      maxWidth: HOOK_MAX_WIDTH,
      fontFamily: UI_FONT,
      fontSize: hookFontSize(text),
      fontWeight: 800,
      lineHeight: HOOK_LINE_HEIGHT,
      letterSpacing: '-0.01em',
      color: '#ffffff',
      textAlign: 'center',
      textShadow: HOOK_SHADOW,
    }}
  >
    {text}
  </div>
)

export const Pill: React.FC<{
  children: React.ReactNode
  fontSize?: number
  mono?: boolean
}> = ({ children, fontSize = 34, mono }) => (
  <div
    style={{
      padding: '12px 30px',
      borderRadius: 999,
      background: COLORS.surface,
      border: `1px solid ${COLORS.accentBorder}`,
      boxShadow: `0 0 30px ${COLORS.accentDim}`,
      fontFamily: mono ? WORDMARK_FONT : UI_FONT,
      fontSize,
      fontWeight: 700,
      color: COLORS.text,
      whiteSpace: 'nowrap',
      maxWidth: 980,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }}
  >
    {children}
  </div>
)

/** Phone pinned under the hook band (same geometry as the showcase). */
export const PhoneSlot: React.FC<{
  children: React.ReactNode
  scale?: number
}> = ({ children, scale = 1 }) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      right: 0,
      top: PHONE.top,
      display: 'flex',
      justifyContent: 'center',
      transform: `scale(${scale})`,
      transformOrigin: '50% 0%',
      zIndex: 3,
    }}
  >
    <PhoneFrame>{children}</PhoneFrame>
  </div>
)

/** Desktop-first footage (landscape viewport): browser window under the band. */
export const BrowserSlot: React.FC<{
  children: React.ReactNode
}> = ({ children }) => (
  <div
    style={{
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: FRAME.height - HOOK_BAND.top - HOOK_BAND.height,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 3,
    }}
  >
    <BrowserFrame>{children}</BrowserFrame>
  </div>
)

/** Device slot for a capture viewport: phone (portrait) or browser (landscape). */
export const DeviceSlot: React.FC<{
  children: React.ReactNode
  viewport: { width: number; height: number }
}> = ({ children, viewport }) =>
  viewport.width > viewport.height ? (
    <BrowserSlot>{children}</BrowserSlot>
  ) : (
    <PhoneSlot>{children}</PhoneSlot>
  )

/** Screen box (px) the footage is drawn into, for tap-ring mapping. */
export const screenFor = (viewport: { width: number; height: number }) =>
  viewport.width > viewport.height
    ? { width: BROWSER_WIDTH, height: (BROWSER_WIDTH * 800) / 1280 }
    : PHONE_SCREEN

/** Expanding ring where a real tap happened (px inside the phone screen). */
export const TapRing: React.FC<{ at: number; x: number; y: number }> = ({
  at,
  x,
  y,
}) => {
  const frame = useCurrentFrame()
  const t = frame - at
  if (t < 0 || t > 14) return null
  const size = interpolate(t, [0, 14], [40, 150])
  const opacity = interpolate(t, [0, 3, 14], [0, 0.95, 0])
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: size,
        height: size,
        marginLeft: -size / 2,
        marginTop: -size / 2,
        borderRadius: '50%',
        border: '6px solid rgba(255,255,255,0.95)',
        background: 'rgba(255,255,255,0.25)',
        boxShadow: '0 0 24px rgba(0,0,0,0.5)',
        opacity,
        zIndex: 4,
      }}
    />
  )
}

/**
 * Maps a capture-viewport point to px inside the phone screen, for footage
 * drawn with object-fit: cover anchored at `anchorY` (0 = top).
 */
export const viewportToScreen = (
  p: { x: number; y: number },
  viewport: { width: number; height: number },
  screen: { width: number; height: number },
  anchorY = 0,
): { x: number; y: number } => {
  const k = Math.max(
    screen.width / viewport.width,
    screen.height / viewport.height,
  )
  const drawnH = viewport.height * k
  const drawnW = viewport.width * k
  const offY = (screen.height - drawnH) * anchorY
  const offX = (screen.width - drawnW) / 2
  return { x: offX + p.x * k, y: offY + p.y * k }
}

export const fillCover = (objectPosition = 'top'): React.CSSProperties => ({
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  objectPosition,
})
