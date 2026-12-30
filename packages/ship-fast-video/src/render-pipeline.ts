import { bundle } from '@remotion/bundler'
import { renderMedia, selectComposition } from '@remotion/renderer'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getReactionVoice } from './reaction-voices.ts'
import { applyStagedRuntimeEnv } from './ffmpeg.ts'
import { normalizeLoudnessInPlace, type LoudnessResult } from './loudness.ts'
import { writeAudioBed, type AudioBedSpec } from './audio-bed.ts'
import { computeRealtimePhases } from './realtime-timing.ts'
import {
  COMPOSITION_FOR_TEMPLATE,
  type ReelTemplateId,
} from './reel-templates.ts'
import type { RealtimeBuildVerticalProps } from './templates/RealtimeBuildVertical.tsx'
import type { SiteTapThroughVerticalProps } from './templates/SiteTapThroughVertical.tsx'
import type { MemeLabelVerticalProps } from './templates/MemeLabelVertical.tsx'
import { tapThroughDurationFrames } from './tapthrough-plan.ts'
import { memeDurationFrames } from './meme-manifest.ts'
import {
  pickReactionClip,
  reactionPrefixFrames,
  type ReactionManifest,
} from './reaction-clips.ts'
import {
  describeHostMemory,
  isRenderBrowserCrash,
  readHostMemory,
  waitForRenderMemory,
  withHostMemoryContext,
} from './render-memory.ts'

/** Wait (bounded) until the host has room for a render, logging the reading. */
async function awaitRenderMemory(attempt: string): Promise<void> {
  const wait = await waitForRenderMemory()
  const reading = describeHostMemory(wait.memory)
  const waited = `${(wait.waitedMs / 1000).toFixed(0)}s`
  if (wait.ready) {
    console.log(
      `🧠 Render memory OK for ${attempt} (${reading}, waited ${waited})`,
    )
  } else {
    console.warn(
      `⚠️  Host still short on memory after ${waited} (${reading}) — starting the ${attempt} anyway`,
    )
  }
}

/**
 * renderMedia behind the host-memory guard (see render-memory.ts): wait for
 * free memory, render, and on a browser crash wait again and retry once with
 * a single tab. A second crash is re-thrown with the host memory reading.
 */
async function renderMediaGuarded(
  options: Parameters<typeof renderMedia>[0],
): Promise<void> {
  await awaitRenderMemory('render')
  try {
    await renderMedia(options)
    return
  } catch (err) {
    if (!isRenderBrowserCrash(err)) throw err
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(
      `⚠️  Render browser crashed (${msg}; ${describeHostMemory(await readHostMemory())}) — retrying once with concurrency 1`,
    )
  }
  await awaitRenderMemory('retry')
  try {
    await renderMedia({ ...options, concurrency: 1 })
  } catch (err) {
    if (!isRenderBrowserCrash(err)) throw err
    throw withHostMemoryContext(err, await readHostMemory())
  }
}

const __dirname_src = path.dirname(fileURLToPath(import.meta.url))
const PKG_ROOT = __dirname_src.endsWith('src')
  ? path.resolve(__dirname_src, '..')
  : path.resolve(process.cwd(), 'packages', 'ship-fast-video')

export type VideoInputProps = {
  promptText: string
  siteUrl: string
  brandName: string
  /** Set by render-for-session.ts after capturing the site. Required for rendering. */
  scrollVideo?: string
  /** Set by render-for-session.ts after capturing the site. Required for rendering. */
  heroScreenshot?: string
  logo: string
  /** Which capture the scrollVideo is — picks the device frame treatment. */
  captureLayout?: 'mobile' | 'desktop'
  /** Duration of the preview scroll video in frames. */
  previewDurationFrames?: number
  /** How many seconds the generation took (for "Built in Xs" text). */
  generationSeconds?: number
  /** TTS reaction voice — auto-resolved from reactionLanguage via manifest. */
  reactionLanguage?: string
  reactionVoiceLine1?: string
  reactionVoiceLine2?: string
  reactionSubtitleLine1?: string
  reactionSubtitleLine2?: string
  reactionVoiceLine1Duration?: number
  reactionVoiceLine2Duration?: number
  /** Opening on-screen hook picked from the viral brief (flywheel winners). */
  hookText?: string
  /** Show the generated site URL in the showcase CTA instead of the DM prompt. */
  showSiteLinkCta?: boolean
  /** Flywheel window spec — its seed picks the optional reaction clip. */
  viralSpec?: { seed: string }
  /** Explicit reaction prefix clip (path under public/); else from manifest. */
  reactionClipSrc?: string
  reactionClipSeconds?: number
}

/** Reads public/reactions/manifest.json; missing/invalid → no clips. */
const loadReactionManifest = async (): Promise<ReactionManifest> => {
  const fs = await import('node:fs/promises')
  try {
    const raw = JSON.parse(
      await fs.readFile(
        path.resolve(PKG_ROOT, 'public', 'reactions', 'manifest.json'),
        'utf-8',
      ),
    ) as Partial<ReactionManifest>
    return { clips: Array.isArray(raw.clips) ? raw.clips : [] }
  } catch {
    return { clips: [] }
  }
}

export type RenderResult = {
  outputPath: string
  durationSeconds: number
  fileSizeBytes: number
  /** The prompt shortened to a one-liner by z.ai (used for video titles). */
  shortenedPrompt: string
  /** Final-mix loudness before/after normalisation. */
  loudness: LoudnessResult
}

/**
 * Shorten a long prompt to a TikTok-friendly one-liner using z.ai.
 * Falls back to simple truncation if the API call fails or no API key.
 *
 * Only calls the AI for prompts longer than 80 chars — short prompts
 * are already fine for the video typing animation.
 */
async function shortenPromptForVideo(prompt: string): Promise<string> {
  const clean = prompt.replace(/\s+/g, ' ').trim()
  // Short prompts don't need AI shortening
  if (clean.length <= 80) return clean

  const apiKey = process.env.ZAI_API_KEY
  if (!apiKey) {
    // Fallback: simple truncation
    return clean.length > 120 ? `${clean.slice(0, 117)}...` : clean
  }

  try {
    const res = await fetch('https://api.z.ai/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'glm-4.5-air',
        messages: [
          {
            role: 'system',
            content:
              'You rewrite website generation prompts as punchy, TikTok-friendly one-liners. Keep it under 80 chars. Capture the essence and excitement. No quotes, no prefixes, no explanation — just the one-liner.',
          },
          { role: 'user', content: clean },
        ],
        temperature: 0.7,
        max_tokens: 100,
        thinking: { type: 'disabled' },
      }),
    })
    const data = await res.json()
    const shortened = (data.choices?.[0]?.message?.content ?? '').trim()
    // Strip quotes if the model wrapped it
    const cleaned = shortened.replace(/^["']|["']$/g, '').trim()
    if (cleaned && cleaned.length <= 120) return cleaned
    // Fallback if AI returned something weird
    return clean.length > 120 ? `${clean.slice(0, 117)}...` : clean
  } catch (err) {
    console.warn(
      '⚠️  z.ai prompt shortening failed, using truncation:',
      err instanceof Error ? err.message : err,
    )
    return clean.length > 120 ? `${clean.slice(0, 117)}...` : clean
  }
}

let bundleLocation: string | null = null

/**
 * Remotion copies public/ into the bundle when it is built, so a bundle made
 * before this job's captures were written cannot serve them. `fresh` rebuilds
 * it (template reels always do: their captures + audio bed are new files).
 */
async function getBundle(fresh = false): Promise<string> {
  if (bundleLocation && !fresh) return bundleLocation
  console.log('📦 Bundling Remotion project...')
  const loc = await bundle({
    entryPoint: path.resolve(PKG_ROOT, 'src', 'index.ts'),
    webpackOverride: (config) => config,
  })
  bundleLocation = loc
  return loc
}

const COMPOSITION_ID = 'GenerationShowcaseVertical'

/**
 * Render a generation showcase video (vertical 1080x1920 only).
 *
 * 17s format (see GenerationShowcaseVertical):
 *   0-8s:     Outcome: generated site scrolling + hook — frame 0 is the site
 *   8-8.4s:   Flash
 *   8.4-11.6s: Prompt: the prompt that built this
 *   11.6-17s: CTA: logo + Comment "SITE" (link via DM)
 * The final mix is loudness-normalised to −14 LUFS / ≤ −1.5 dBTP.
 */
export async function renderGenerationVideo(
  props: VideoInputProps,
  options?: { outputDir?: string },
): Promise<RenderResult> {
  // Headless Chromium links against /app/.runtime/lib (libnspr4, ...); make
  // that independent of whether this process inherited the start-cmd env.
  applyStagedRuntimeEnv()
  const serveUrl = await getBundle()

  // Auto-resolve reaction voice from manifest if a language is specified
  // but no explicit voice files are provided.
  let voiceProps: Pick<
    VideoInputProps,
    | 'reactionVoiceLine1'
    | 'reactionVoiceLine2'
    | 'reactionVoiceLine1Duration'
    | 'reactionVoiceLine2Duration'
    | 'reactionSubtitleLine1'
    | 'reactionSubtitleLine2'
  > = {}

  if (props.reactionLanguage && !props.reactionVoiceLine1) {
    const voice = await getReactionVoice(props.reactionLanguage)
    voiceProps = {
      reactionVoiceLine1: voice.voiceLine1,
      reactionVoiceLine2: voice.voiceLine2,
      reactionVoiceLine1Duration: voice.line1DurationFrames,
      reactionVoiceLine2Duration: voice.line2DurationFrames,
    }
    if (voice.showSubtitles) {
      voiceProps.reactionSubtitleLine1 = voice.subtitleLine1
      voiceProps.reactionSubtitleLine2 = voice.subtitleLine2
    }
    console.log(
      `🎙️  Reaction voice: ${props.reactionLanguage} → ${voice.voiceLine1} (subs: ${voice.showSubtitles})`,
    )
  } else if (props.reactionVoiceLine1) {
    voiceProps = {
      reactionVoiceLine1: props.reactionVoiceLine1,
      reactionVoiceLine2: props.reactionVoiceLine2,
      reactionVoiceLine1Duration: props.reactionVoiceLine1Duration,
      reactionVoiceLine2Duration: props.reactionVoiceLine2Duration,
      reactionSubtitleLine1: props.reactionSubtitleLine1,
      reactionSubtitleLine2: props.reactionSubtitleLine2,
    }
  }

  // Generate a short, TikTok-friendly one-liner from the prompt.
  // Long multi-line prompts make the video look broken — the typing
  // animation can't fit them in the 3.5s prompt phase. Instead of
  // truncating with "...", ask z.ai to rewrite it as a punchy one-liner.
  const promptForVideo = await shortenPromptForVideo(props.promptText)

  // Optional reaction prefix: explicit clip, else a deterministic pick from
  // the manifest by window seed. Empty manifest → no prefix.
  const reactionClip = props.reactionClipSrc
    ? { src: props.reactionClipSrc, durationSeconds: props.reactionClipSeconds }
    : props.viralSpec?.seed
      ? pickReactionClip(await loadReactionManifest(), props.viralSpec.seed)
      : undefined
  const prefixFrames = reactionPrefixFrames(
    30,
    reactionClip?.src,
    reactionClip?.durationSeconds,
  )
  if (reactionClip) {
    console.log(
      `🎭 Reaction prefix: ${reactionClip.src} (${prefixFrames} frames)`,
    )
  }

  const inputProps = {
    promptText: promptForVideo,
    siteUrl: props.siteUrl,
    brandName: props.brandName,
    scrollVideo: props.scrollVideo,
    heroScreenshot: props.heroScreenshot,
    captureLayout: props.captureLayout ?? 'mobile',
    logo: props.logo,
    previewDurationFrames: props.previewDurationFrames ?? 240,
    generationSeconds: props.generationSeconds ?? 6.8,
    reactionLanguage: props.reactionLanguage ?? 'en',
    hookText: props.hookText,
    showSiteLinkCta: props.showSiteLinkCta ?? false,
    reactionClipSrc: reactionClip?.src,
    reactionClipSeconds: reactionClip?.durationSeconds,
    ...voiceProps,
  }

  console.log(`🎬 Selecting composition ${COMPOSITION_ID}...`)
  const composition = await selectComposition({
    serveUrl,
    id: COMPOSITION_ID,
    inputProps,
  })

  // Duration comes from Root's calculateMetadata (reel-timing.ts plus any
  // reaction prefix): 17s, longer only when the reaction voice lines would
  // otherwise be cut off or a reaction clip is prepended.
  console.log(
    `🎞️  ${composition.durationInFrames} frames = ${(composition.durationInFrames / composition.fps).toFixed(1)}s`,
  )

  const dir = options?.outputDir ?? path.resolve(PKG_ROOT, 'out')
  const filename = `showcase-vertical-${Date.now()}.mp4`
  const outputLocation = path.resolve(dir, filename)

  const fs = await import('node:fs/promises')
  await fs.mkdir(dir, { recursive: true })

  console.log(`🎥 Rendering to ${outputLocation}...`)
  const startTime = Date.now()
  await renderMediaGuarded({
    composition,
    serveUrl,
    codec: 'h264',
    outputLocation,
    inputProps,
  })
  // Final mix → −14 LUFS / ≤ −1.5 dBTP. Remotion's mix measured −23.3 LUFS,
  // ~9 dB quieter than the feed around it on every platform.
  const loud = await normalizeLoudnessInPlace(outputLocation)
  console.log(
    `🔊 Loudness ${loud.before.integratedLufs} LUFS / ${loud.before.truePeakDbtp} dBTP → ` +
      `${loud.after.integratedLufs} LUFS / ${loud.after.truePeakDbtp} dBTP ` +
      `(${loud.attempts} pass${loud.attempts === 1 ? '' : 'es'}${loud.metTarget ? '' : ', OFF TARGET'})`,
  )
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)

  const stats = await fs.stat(outputLocation)
  console.log(
    `✅ Render done in ${elapsed}s → ${outputLocation} (${(stats.size / 1024 / 1024).toFixed(1)}MB)`,
  )

  return {
    outputPath: outputLocation,
    durationSeconds: parseFloat(elapsed),
    fileSizeBytes: stats.size,
    shortenedPrompt: promptForVideo,
    loudness: loud,
  }
}

// ─── Corpus templates (reel-templates.ts) ───

export type TemplateRenderInput =
  | { template: 'realtime-build'; props: RealtimeBuildVerticalProps }
  | { template: 'site-tapthrough'; props: SiteTapThroughVerticalProps }
  | { template: 'meme-label'; props: MemeLabelVerticalProps }

/** Bed layers per template: stopwatch ticks + chime only on the real timer. */
export const audioBedFor = (
  input: TemplateRenderInput,
  fps = 30,
): AudioBedSpec => {
  if (input.template === 'realtime-build') {
    const p = computeRealtimePhases({
      timeline: input.props.timeline,
      resultSeconds:
        input.props.resultSeconds - (input.props.resultStartSeconds ?? 0),
      fps,
    })
    return {
      durationSeconds: p.durationInFrames / fps,
      tickWindows: [[p.build.from / fps, p.done.from / fps]],
      chimeAt: p.done.from / fps,
    }
  }
  if (input.template === 'site-tapthrough')
    return {
      durationSeconds: tapThroughDurationFrames(input.props, fps) / fps,
    }
  return {
    durationSeconds: memeDurationFrames(input.props.clipSeconds, fps) / fps,
  }
}

/**
 * Renders one of the corpus templates. Same guarantees as the showcase:
 * site on screen at frame 0 (each comp opens on the finished site + hook
 * band), bundled fonts only, final mix at −14 LUFS / ≤ −1.5 dBTP. Audio is
 * a synthesised bed (no voice-over, no licensed track).
 */
export async function renderTemplateReel(
  input: TemplateRenderInput,
  options?: { outputDir?: string; jobSuffix?: string },
): Promise<RenderResult & { template: ReelTemplateId }> {
  applyStagedRuntimeEnv()
  const fs = await import('node:fs/promises')
  const suffix = options?.jobSuffix ?? String(Date.now())
  const bedRel = `capture/bed-${suffix}.wav`
  const bedAbs = path.resolve(PKG_ROOT, 'public', bedRel)
  await fs.mkdir(path.dirname(bedAbs), { recursive: true })
  const bed = audioBedFor(input)
  await writeAudioBed(bedAbs, bed)
  try {
    // Fresh bundle: this job's captures + bed were written after any
    // earlier bundle in this process.
    const serveUrl = await getBundle(true)
    const id = COMPOSITION_FOR_TEMPLATE[input.template]
    const inputProps = { ...input.props, audioBed: bedRel } as Record<
      string,
      unknown
    >
    console.log(`🎬 Selecting composition ${id}...`)
    const composition = await selectComposition({ serveUrl, id, inputProps })
    console.log(
      `🎞️  ${composition.durationInFrames} frames = ${(composition.durationInFrames / composition.fps).toFixed(1)}s`,
    )
    const dir = options?.outputDir ?? path.resolve(PKG_ROOT, 'out')
    await fs.mkdir(dir, { recursive: true })
    const outputLocation = path.resolve(
      dir,
      `${input.template}-vertical-${Date.now()}.mp4`,
    )
    const startTime = Date.now()
    await renderMediaGuarded({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation,
      inputProps,
    })
    const loud = await normalizeLoudnessInPlace(outputLocation)
    console.log(
      `🔊 Loudness ${loud.before.integratedLufs} LUFS / ${loud.before.truePeakDbtp} dBTP → ` +
        `${loud.after.integratedLufs} LUFS / ${loud.after.truePeakDbtp} dBTP ` +
        `(${loud.attempts} pass${loud.attempts === 1 ? '' : 'es'}${loud.metTarget ? '' : ', OFF TARGET'})`,
    )
    const stats = await fs.stat(outputLocation)
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    console.log(
      `✅ ${input.template} render done in ${elapsed}s → ${outputLocation} (${(stats.size / 1024 / 1024).toFixed(1)}MB)`,
    )
    return {
      template: input.template,
      outputPath: outputLocation,
      durationSeconds: parseFloat(elapsed),
      fileSizeBytes: stats.size,
      // Template reels carry their own titles (platform metadata).
      shortenedPrompt: '',
      loudness: loud,
    }
  } finally {
    await fs.rm(bedAbs, { force: true }).catch(() => {})
  }
}

// ─── CLI entry point ───

async function main() {
  const isDirectEntry = process.argv[1]?.includes('render-pipeline')
  if (!isDirectEntry) return

  const args = process.argv.slice(2)

  let props: VideoInputProps
  if (args[0]) {
    props = JSON.parse(args[0]) as VideoInputProps
  } else {
    props = {
      promptText:
        'A SaaS landing page for an AI-powered project management tool with dark theme, pricing, and testimonials',
      siteUrl: 'ship-fast.ai',
      brandName: 'Ship Fast',
      logo: 'assets/logo-horizontal.png',
    }
  }

  const result = await renderGenerationVideo(props)
  console.log(JSON.stringify(result))
}

main().catch((err) => {
  console.error('❌ Render failed:', err)
  process.exit(1)
})
