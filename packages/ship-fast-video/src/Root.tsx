import { Composition, type CalculateMetadataFunction } from 'remotion'
import {
  GenerationShowcaseVertical,
  type GenerationShowcaseVerticalProps,
} from './GenerationShowcaseVertical'
import { BASE_DURATION_FRAMES, computeReelTiming } from './reel-timing'
import { reactionPrefixFrames } from './reaction-clips'
import {
  RealtimeBuildVertical,
  realtimeDurationFrames,
  type RealtimeBuildVerticalProps,
} from './templates/RealtimeBuildVertical'
import {
  SiteTapThroughVertical,
  tapThroughDurationFrames,
  type SiteTapThroughVerticalProps,
} from './templates/SiteTapThroughVertical'
import {
  MemeLabelVertical,
  memeDurationFrames,
  type MemeLabelVerticalProps,
} from './templates/MemeLabelVertical'

// 17s (510 frames at 30fps) unless the reaction voice lines need longer —
// computed from the same timeline the composition uses — plus any reaction
// clip prefix (0 when there is none).
const calculateMetadata: CalculateMetadataFunction<
  GenerationShowcaseVerticalProps
> = ({ props }) => {
  const subs = (props.reactionLanguage ?? 'en') !== 'en'
  return {
    durationInFrames:
      computeReelTiming({
        fps: 30,
        previewDurationFrames: props.previewDurationFrames ?? 240,
        line1Frames: props.reactionVoiceLine1Duration ?? 163,
        line2Frames: props.reactionVoiceLine2Duration ?? 69,
        subtitleLine1: subs ? props.reactionSubtitleLine1 : undefined,
        subtitleLine2: subs ? props.reactionSubtitleLine2 : undefined,
      }).durationInFrames +
      reactionPrefixFrames(
        30,
        props.reactionClipSrc,
        props.reactionClipSeconds,
      ),
  }
}

const verticalProps: GenerationShowcaseVerticalProps = {
  promptText:
    'A SaaS landing page for an AI-powered project management tool with dark theme, pricing, and testimonials',
  siteUrl: 'ship-fast.ai',
  brandName: 'Ship Fast',
  reactionLanguage: 'en',
  reactionVoiceLine1: 'assets/reaction-en-line1.mp3',
  reactionVoiceLine2: 'assets/reaction-en-line2.mp3',
  reactionVoiceLine1Duration: 163,
  reactionVoiceLine2Duration: 69,
  reactionSubtitleLine1:
    'Wait, look at this. I made this whole site from one prompt with Ship Fast.',
  reactionSubtitleLine2: 'You have to try this.',
}

// Corpus templates (reel-templates.ts). Durations come from the same
// unit-tested timing functions the compositions use. Default props are
// placeholders for the studio only — the worker always passes real captures.
const realtimeDefaults: RealtimeBuildVerticalProps = {
  hookText: 'Full website in seconds',
  buildVideo: 'capture/realtime-build.mp4',
  timeline: { typeStart: 1, click: 4, done: 16, duration: 18 },
  viewport: { width: 430, height: 932 },
  resultVideo: 'capture/tap-realtime.mp4',
  resultSeconds: 6,
  heroImage: 'capture/hero-realtime.png',
}

const tapDefaults: SiteTapThroughVerticalProps = {
  hookText: 'Rate this site 👇',
  tapVideo: 'capture/tap.mp4',
  tapSeconds: 6,
  viewport: { width: 430, height: 932 },
  heroImage: 'capture/hero-tap.png',
  siteUrl: 'ship-fast.ai',
}

const memeDefaults: MemeLabelVerticalProps = {
  hookText: 'Is this cheating? 🤔',
  clipSrc: 'memes/example.mp4',
  clipSeconds: 8,
  labels: [
    { role: 'me', x: 0.3, y: 0.6 },
    { role: 'ai', x: 0.7, y: 0.4 },
  ],
  scrollVideo: 'capture/scroll-mobile.mp4',
  scrollSeconds: 6.5,
  siteUrl: 'ship-fast.ai',
}

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="RealtimeBuildVertical"
        component={RealtimeBuildVertical}
        durationInFrames={realtimeDurationFrames(realtimeDefaults)}
        calculateMetadata={({ props }) => ({
          durationInFrames: realtimeDurationFrames(props),
        })}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={realtimeDefaults}
      />
      <Composition
        id="SiteTapThroughVertical"
        component={SiteTapThroughVertical}
        durationInFrames={tapThroughDurationFrames(tapDefaults)}
        calculateMetadata={({ props }) => ({
          durationInFrames: tapThroughDurationFrames(props),
        })}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={tapDefaults}
      />
      <Composition
        id="MemeLabelVertical"
        component={MemeLabelVertical}
        durationInFrames={memeDurationFrames(memeDefaults.clipSeconds)}
        calculateMetadata={({ props }) => ({
          durationInFrames: memeDurationFrames(props.clipSeconds),
        })}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={memeDefaults}
      />
      <Composition
        id="GenerationShowcaseVertical"
        component={GenerationShowcaseVertical}
        durationInFrames={BASE_DURATION_FRAMES}
        calculateMetadata={calculateMetadata}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={verticalProps}
      />
    </>
  )
}
