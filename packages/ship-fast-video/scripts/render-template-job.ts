/**
 * Worker side of reel templates: resolves the flywheel's template intent
 * (inputProps.reelTemplate, chosen in convex/flywheel.ts from the window's
 * HackUGC spec) against what can actually be produced now, captures what
 * that template needs, and renders it.
 *
 * Returns null → the caller renders the original showcase (fallback). Every
 * fallback is logged with its reason; nothing is retried around a quota.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import type { RenderResult } from '../src/render-pipeline.ts'
import type { RealtimeCapture } from './capture-realtime-build.ts'
import type {
  PlatformMetadata,
  ViralWindowSpec,
} from '../src/platform-metadata.ts'
import { realtimeMaxSecondsFrom } from '../src/realtime-timing.ts'
import {
  isReelTemplateId,
  pickRealtimePrompt,
  resolveReelTemplate,
  type ReelTemplateId,
} from '../src/reel-templates.ts'

export type TemplateJobResult = {
  template: Exclude<ReelTemplateId, 'showcase'>
  result: RenderResult
  /** Files under public/ to delete after posting. */
  cleanup: string[]
  /** Slack line describing the template + honesty facts. */
  slackLine: string
}

const PUBLIC_DIR = path.resolve(
  process.cwd(),
  'packages',
  'ship-fast-video',
  'public',
)

/** Realtime capture is on unless REEL_REALTIME_CAPTURE=0 (and needs Clerk). */
export const realtimeConfigured = (): boolean =>
  process.env.REEL_REALTIME_CAPTURE !== '0' && !!process.env.CLERK_SECRET_KEY

const languageOf = (p: Record<string, unknown>): string =>
  typeof p.reactionLanguage === 'string' ? p.reactionLanguage : 'en'

const fallback = (intent: string, reason: string) => {
  console.warn(
    `⚠️  Reel template "${intent}" unavailable: ${reason} → falling back to showcase`,
  )
  return null
}

/**
 * Re-derives the window's post metadata for a reel whose subject changed
 * (the real-time build shows a fresh generation, not the winner): same seed,
 * so the hook, hashtags and title arm stay the window's; the title subject
 * and seconds come from what was actually built and measured.
 */
export const patchMetadataForRealtime = async (
  inputProps: Record<string, unknown>,
  prompt: string,
  buildSeconds: number,
): Promise<void> => {
  const spec = inputProps.viralSpec as ViralWindowSpec | undefined
  inputProps.promptText = prompt
  inputProps.generationSeconds = buildSeconds
  if (!spec) return
  const { chooseTitle } = await import('../src/title-arms.ts')
  const { buildPlatformMetadata } = await import('../src/platform-metadata.ts')
  const title = chooseTitle(spec.seed, prompt, buildSeconds)
  const next: ViralWindowSpec = {
    ...spec,
    siteUrl: 'ship-fast.ai',
    titleArm: title.arm,
    titleFrame: title.frame,
    titleSubject: title.subject,
    subjectTitle: title.title,
  }
  if (!title.subject) delete next.titleSubject
  if (!title.title) delete next.subjectTitle
  inputProps.viralSpec = next
  inputProps.platformMetadata = buildPlatformMetadata(next) as PlatformMetadata
}

export async function renderTemplateForJob({
  inputProps,
  sessionId,
  appOrigin,
  siteLinkUrl,
}: {
  inputProps: Record<string, unknown>
  sessionId: string
  appOrigin: string
  /** Winner's site URL when the Video Website Link CTA flag is on; shown instead of the comment CTA. */
  siteLinkUrl?: string
}): Promise<TemplateJobResult | null> {
  const intent = inputProps.reelTemplate
  if (!isReelTemplateId(intent) || intent === 'showcase') return null
  const suffix = `-${sessionId}`
  const spec = inputProps.viralSpec as ViralWindowSpec | undefined
  const hookText = (inputProps.hookText as string | undefined) ?? undefined
  const winnerUrl = `${appOrigin.replace(/\/+$/, '')}/api/sessions/${sessionId}/preview-raw`
  const { renderTemplateReel } = await import('../src/render-pipeline.ts')
  // Set when the speed guard discards a real-time take.
  let slowTakeNote: string | undefined
  let cap: RealtimeCapture | undefined
  // Speed guard threshold (flag videoFlywheel.realtimeMaxSeconds, default 12).
  const maxBuildSeconds = realtimeMaxSecondsFrom(inputProps.realtimeMaxSeconds)

  try {
    if (intent === 'realtime-build') {
      if (
        resolveReelTemplate(intent, {
          realtime: realtimeConfigured(),
          tapthrough: true,
          meme: false,
        }) !== intent
      )
        return fallback(
          intent,
          'realtime capture not configured (CLERK_SECRET_KEY / REEL_REALTIME_CAPTURE=0)',
        )
      const prompt =
        (inputProps.realtimePrompt as string | undefined)?.trim() ||
        pickRealtimePrompt(spec?.seed ?? sessionId)
      const { captureRealtimeBuild, RealtimeTooSlowError } =
        await import('./capture-realtime-build.ts')
      try {
        cap = await captureRealtimeBuild({
          appOrigin,
          prompt,
          outputSuffix: suffix,
          maxBuildSeconds,
        })
      } catch (err) {
        if (!(err instanceof RealtimeTooSlowError)) throw err
        console.warn(
          `⏱️  Real-time take discarded: ${err.message} → site tap-through for this window`,
        )
        slowTakeNote = `real-time take discarded: ${err.message}`
      }
    }
    if (intent === 'realtime-build' && cap) {
      const prompt = cap.prompt
      await patchMetadataForRealtime(inputProps, prompt, cap.buildSeconds)
      const result = await renderTemplateReel(
        {
          template: 'realtime-build',
          props: {
            hookText,
            buildVideo: cap.buildVideoRel,
            timeline: cap.timeline,
            viewport: cap.viewport,
            promptPoint: cap.promptPoint,
            clickPoint: cap.clickPoint,
            resultVideo: cap.result.videoRel,
            resultSeconds: cap.result.seconds,
            resultTaps: cap.result.taps,
            heroImage: cap.result.heroRel,
          },
        },
        { jobSuffix: suffix },
      )
      return {
        template: intent,
        result,
        cleanup: [cap.buildVideoRel, cap.result.videoRel, cap.result.heroRel],
        slackLine: `⏱️ Template: real-time build · "${prompt}" · measured ${cap.buildSeconds}s click → site on screen (≤ ${maxBuildSeconds}s guard; build played at ≤3×, labelled)`,
      }
    }

    if (intent === 'site-tapthrough' || slowTakeNote) {
      const { captureTapThrough } = await import('./capture-tapthrough.ts')
      const cap = await captureTapThrough(winnerUrl, { outputSuffix: suffix })
      const result = await renderTemplateReel(
        {
          template: 'site-tapthrough',
          props: {
            hookText,
            tapVideo: cap.videoRel,
            tapSeconds: cap.seconds,
            tapStartSeconds: cap.motionStartSeconds,
            taps: cap.taps,
            viewport: cap.viewport,
            heroImage: cap.heroRel,
            language: languageOf(inputProps),
            siteLinkUrl,
          },
        },
        { jobSuffix: suffix },
      )
      return {
        template: 'site-tapthrough',
        result,
        cleanup: [cap.videoRel, cap.heroRel],
        slackLine: `👆 Template: site tap-through · ${cap.stops.map((s) => s.kind).join(' → ')}${slowTakeNote ? ` (${slowTakeNote})` : ''}`,
      }
    }

    // meme-label: only licence-proofed manifest clips.
    const { parseMemeManifest, pickMemeClip } =
      await import('../src/meme-manifest.ts')
    const manifest = parseMemeManifest(
      JSON.parse(
        await fs
          .readFile(path.join(PUBLIC_DIR, 'memes', 'manifest.json'), 'utf-8')
          .catch(() => '{}'),
      ),
    )
    const clip = pickMemeClip(manifest, spec?.seed ?? sessionId)
    if (
      resolveReelTemplate(intent, {
        realtime: false,
        tapthrough: false,
        meme: !!clip,
      }) !== intent ||
      !clip
    )
      return fallback(
        intent,
        'no licence-proofed clip in public/memes/manifest.json',
      )
    const { captureAgentVideo } = await import('./capture-agent-video.ts')
    const scroll = await captureAgentVideo(winnerUrl, { outputSuffix: suffix })
    const scrollRel = `capture/scroll-${scroll.layout}${suffix}.mp4`
    const result = await renderTemplateReel(
      {
        template: 'meme-label',
        props: {
          hookText,
          clipSrc: clip.src,
          clipSeconds: clip.durationSeconds,
          labels: clip.labels,
          scrollVideo: scrollRel,
          scrollSeconds: scroll.frames / 24,
          language: languageOf(inputProps),
          siteLinkUrl,
        },
      },
      { jobSuffix: suffix },
    )
    return {
      template: intent,
      result,
      cleanup: [scrollRel, `capture/hero-${scroll.layout}${suffix}.png`],
      slackLine: `🎭 Template: meme-label · clip ${clip.id} (${clip.license.license}; proof ${clip.license.proof})`,
    }
  } catch (err) {
    const name = err instanceof Error ? err.constructor.name : 'Error'
    const msg = err instanceof Error ? err.message : String(err)
    return fallback(intent, `${name}: ${msg}`)
  }
}

export const cleanupTemplateFiles = async (files: string[]) => {
  for (const rel of files)
    await fs.rm(path.join(PUBLIC_DIR, rel), { force: true }).catch(() => {})
}
