/**
 * RealtimeBuildVertical — corpus structure #4/#5 ("hands-on-device" build
 * demo with a number in the hook; 1n4a-wzhEJc 10.06M, yrvQQ-kxrcQ "in 16
 * seconds"), honest version: a REAL generation recorded live on a phone
 * viewport, with a stopwatch that only shows measured wall time.
 *
 *   hook   (1.2s) finished site hero + window hook          ← frame 0
 *   typing (3×)   prompt typed into the real prompt box
 *   build         click → site on screen, uncut, ≤3×, labelled when sped up
 *   done          stopwatch frozen at the measured value ✅
 *   result        real tap-through of the finished site, back to its hero
 *                 (= frame 0, so it loops)
 *
 * Timing math lives in ../realtime-timing (unit-tested).
 */
import React from 'react'
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion'
import { UI_FONT, WORDMARK_FONT } from '../showcase-fonts'
import { displayHook, type HookStyle } from '../reel-layout'
import {
  computeRealtimePhases,
  floorTenths,
  formatStopwatch,
  speedLabelAt,
  stopwatchSecondsAt,
  type RealtimeCaptureTimeline,
} from '../realtime-timing'
import {
  AuroraBackdrop,
  COLORS,
  HOOK_SHADOW,
  HookBand,
  HookText,
  Pill,
  DeviceSlot,
  screenFor,
  TapRing,
  fillCover,
  viewportToScreen,
} from './shared'

export type RealtimeBuildVerticalProps = {
  hookText?: string
  hookStyle?: HookStyle
  /** Live capture of the generation (path under public/). */
  buildVideo: string
  timeline: RealtimeCaptureTimeline
  /** Capture viewport (CSS px). */
  viewport: { width: number; height: number }
  /** Prompt box centre in the viewport (keeps it on screen while typing). */
  promptPoint?: { x: number; y: number }
  /** Generate button centre in the viewport (tap ring at the click). */
  clickPoint?: { x: number; y: number }
  /** Tap-through capture of the generated site (path under public/). */
  resultVideo: string
  resultSeconds: number
  /** Where the tap-through capture's footage begins (seconds). */
  resultStartSeconds?: number
  /** Real taps in the tap-through capture (seconds, viewport px). */
  resultTaps?: Array<{ t: number; x: number; y: number }>
  /** Finished site hero (path under public/) — the thumbnail frame. */
  heroImage: string
  /** Not rendered (videos show no link); kept for existing callers. */
  siteUrl?: string
  /** Synthesised bed (path under public/). */
  audioBed?: string
}

export const realtimeDurationFrames = (
  p: Pick<
    RealtimeBuildVerticalProps,
    'timeline' | 'resultSeconds' | 'resultStartSeconds'
  >,
  fps = 30,
) =>
  computeRealtimePhases({
    timeline: p.timeline,
    resultSeconds: p.resultSeconds - (p.resultStartSeconds ?? 0),
    fps,
  }).durationInFrames

const Stopwatch: React.FC<{ value: string; done: boolean; size: number }> = ({
  value,
  done,
  size,
}) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 18,
      padding: '10px 34px',
      borderRadius: 26,
      background: done ? 'rgba(14,60,30,0.86)' : 'rgba(0,8,22,0.82)',
      border: `2px solid ${done ? 'rgba(80,240,140,0.8)' : COLORS.accentBorder}`,
      boxShadow: done
        ? '0 0 40px rgba(80,240,140,0.35)'
        : `0 0 30px ${COLORS.accentDim}`,
    }}
  >
    <span
      style={{
        fontFamily: WORDMARK_FONT,
        fontSize: size,
        fontWeight: 800,
        color: '#ffffff',
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: '0.02em',
        textShadow: HOOK_SHADOW,
      }}
    >
      {value}
    </span>
    {done && (
      <span
        style={{
          fontFamily: UI_FONT,
          fontSize: size * 0.7,
          fontWeight: 800,
          color: 'rgb(110,250,160)',
        }}
      >
        ✓
      </span>
    )}
  </div>
)

export const RealtimeBuildVertical: React.FC<RealtimeBuildVerticalProps> = ({
  hookText,
  hookStyle = 'person',
  buildVideo,
  timeline,
  viewport,
  promptPoint,
  clickPoint,
  resultVideo,
  resultSeconds,
  resultStartSeconds = 0,
  resultTaps = [],
  heroImage,
  audioBed,
}) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const p = computeRealtimePhases({
    timeline,
    resultSeconds: resultSeconds - resultStartSeconds,
    fps,
  })
  const hook = hookText?.trim() ? displayHook(hookText.trim(), hookStyle) : ''
  const secs = stopwatchSecondsAt(frame, p)
  const label = speedLabelAt(frame, p)
  const isDone = frame >= p.done.from
  const measured = floorTenths(p.buildSeconds).toFixed(1)

  // Keep the prompt box on screen while typing: anchor the cover crop on it.
  const typingAnchor = promptPoint
    ? Math.max(0, Math.min(1, promptPoint.y / viewport.height))
    : 0
  const clickRing = clickPoint
    ? viewportToScreen(clickPoint, viewport, screenFor(viewport), 0)
    : undefined

  const donePop = spring({
    frame: frame - p.done.from,
    fps,
    config: { damping: 9, stiffness: 160 },
  })
  const stopwatchScale = isDone ? interpolate(donePop, [0, 1], [1.25, 1]) : 1

  return (
    <AbsoluteFill style={{ background: COLORS.bg }}>
      <AuroraBackdrop />
      {audioBed && <Audio src={staticFile(audioBed)} volume={0.9} />}

      {/* ── hook: finished site + window hook (frame 0 = thumbnail) ── */}
      <Sequence durationInFrames={p.hook.frames}>
        <HookBand>
          <HookText text={hook || 'one prompt. real timer.'} />
          <Pill fontSize={30}>built in {measured}s · timer is real</Pill>
        </HookBand>
        <DeviceSlot viewport={viewport}>
          <Img src={staticFile(heroImage)} style={fillCover('top')} />
        </DeviceSlot>
      </Sequence>

      {/* ── typing (3×) ── */}
      <Sequence from={p.typing.from} durationInFrames={p.typing.frames}>
        <DeviceSlot viewport={viewport}>
          <OffthreadVideo
            src={staticFile(buildVideo)}
            startFrom={Math.round(p.typing.sourceStart * fps)}
            playbackRate={p.typing.rate}
            muted
            style={fillCover(`50% ${typingAnchor * 100}%`)}
          />
        </DeviceSlot>
      </Sequence>

      {/* ── build: click → site on screen, uncut ── */}
      <Sequence from={p.build.from} durationInFrames={p.build.frames}>
        <DeviceSlot viewport={viewport}>
          <OffthreadVideo
            src={staticFile(buildVideo)}
            startFrom={Math.round(p.build.sourceStart * fps)}
            playbackRate={p.build.rate}
            muted
            style={fillCover('top')}
          />
          {clickRing && <TapRing at={0} x={clickRing.x} y={clickRing.y} />}
        </DeviceSlot>
      </Sequence>

      {/* ── done: 1× hold, stopwatch frozen ── */}
      <Sequence from={p.done.from} durationInFrames={p.done.frames}>
        <DeviceSlot viewport={viewport}>
          <OffthreadVideo
            src={staticFile(buildVideo)}
            startFrom={Math.round(p.done.sourceStart * fps)}
            muted
            style={fillCover('top')}
          />
        </DeviceSlot>
      </Sequence>

      {/* ── result: real tap-through, back to the hero (loop) ── */}
      <Sequence from={p.result.from} durationInFrames={p.result.frames}>
        <DeviceSlot viewport={viewport}>
          <OffthreadVideo
            src={staticFile(resultVideo)}
            startFrom={Math.round(resultStartSeconds * fps)}
            muted
            style={fillCover('top')}
          />
          {resultTaps
            .filter((t) => t.t >= resultStartSeconds)
            .map((t, i) => {
              const at = viewportToScreen(t, viewport, screenFor(viewport), 0)
              return (
                <TapRing
                  key={i}
                  at={Math.round((t.t - resultStartSeconds) * fps)}
                  x={at.x}
                  y={at.y}
                />
              )
            })}
        </DeviceSlot>
      </Sequence>

      {/* ── stopwatch band: typing → result ── */}
      {frame >= p.typing.from && (
        <HookBand>
          <div style={{ transform: `scale(${stopwatchScale})` }}>
            <Stopwatch
              value={formatStopwatch(secs)}
              done={isDone}
              size={frame >= p.result.from ? 78 : 104}
            />
          </div>
          <div
            style={{
              fontFamily: UI_FONT,
              fontSize: 32,
              fontWeight: 700,
              color: '#ffffff',
              textShadow: HOOK_SHADOW,
              minHeight: 40,
            }}
          >
            {label ??
              (frame < p.build.from
                ? 'timer starts at the click'
                : isDone
                  ? 'real timer · click → site on screen'
                  : 'real time')}
          </div>
        </HookBand>
      )}
    </AbsoluteFill>
  )
}
