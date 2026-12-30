/**
 * Session capture + showcase render steps shared by render-for-session.ts
 * (production worker) and verify-metricool-publish-live.ts (live harness).
 * render-for-session is a top-level script with side effects, so the steps
 * both need live here as plain functions.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import type { RenderResult } from '../src/render-pipeline.ts'

export type SessionCapture = {
  appOrigin: string
  captureUrl: string
  /** Session-specific suffix so concurrent renders don't overwrite captures. */
  captureSuffix: string
}

export const resolveSessionCapture = (
  sessionId: string,
  inputProps: Record<string, unknown>,
): SessionCapture => {
  // Capture scrolling video of the generated site (mobile format only).
  // Use a session-specific filename so concurrent renders don't overwrite
  // each other's capture files.
  const captureSuffix = `-${sessionId}`
  // `preview-raw` is served by the app, not by the deployed static site, so
  // the origin must be the app's. `APP_BASE_URL` is a deployment-wide
  // setting and has been observed as `http://localhost:3000` in production,
  // which the capture browser — a separate fleet that reaches the site over
  // the public internet — can never load; every capture died on a URL
  // pointing at the render container's own loopback. The origin recorded on
  // the job at creation time is authoritative.
  const appOrigin =
    (inputProps.appBaseUrl && String(inputProps.appBaseUrl).trim()) ||
    process.env.APP_BASE_URL ||
    'https://staging.ship-fast.ai'
  const captureUrl = `${appOrigin.replace(/\/+$/, '')}/api/sessions/${sessionId}/preview-raw`
  return { appOrigin, captureUrl, captureSuffix }
}

/** Capture the site scroll video, then render the vertical showcase. Mutates inputProps' capture paths. */
export async function captureAndRenderShowcase({
  captureUrl,
  captureSuffix,
  inputProps,
  showSiteLinkCta,
}: {
  captureUrl: string
  captureSuffix: string
  inputProps: Record<string, unknown>
  showSiteLinkCta: boolean
}): Promise<RenderResult> {
  console.log(`🎬 Capturing site scroll video of ${captureUrl}...`)
  try {
    const { captureAgentVideo } = await import('./capture-agent-video.ts')
    const cap = await captureAgentVideo(captureUrl, {
      outputSuffix: captureSuffix,
    })
    console.log(
      `✅ Video captured (${cap.frames} frames, ${cap.layout} layout)`,
    )
    // Update inputProps to point to the session-specific capture file
    inputProps.scrollVideo = `capture/scroll-${cap.layout}${captureSuffix}.mp4`
    inputProps.heroScreenshot = `capture/hero-${cap.layout}${captureSuffix}.png`
    inputProps.captureLayout = cap.layout
  } catch (captureErr) {
    const msg =
      captureErr instanceof Error ? captureErr.message : String(captureErr)
    throw new Error(`Video capture failed for ${captureUrl}: ${msg}`)
  }

  // Render (vertical only)
  console.log(`🎥 Starting render...`)
  const { renderGenerationVideo } = await import('../src/render-pipeline.ts')
  return renderGenerationVideo({ ...inputProps, showSiteLinkCta })
}

/** Delete the rendered MP4 (the Slack copy is the retained one). */
export async function deleteRenderedVideo(outputPath: string): Promise<void> {
  try {
    await fs.unlink(outputPath)
    console.log(`🗑️  Deleted temporary MP4: ${outputPath}`)
  } catch (cleanupErr) {
    const msg =
      cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
    console.warn(`⚠️  Failed to delete MP4 (${msg}) — may need manual cleanup`)
  }
}

/**
 * Clean up session-specific capture files (incl. any partial template
 * capture that fell back to the showcase).
 */
export async function cleanupCaptureFiles(
  captureSuffix: string,
): Promise<void> {
  const captureDir = path.resolve(
    process.cwd(),
    'packages',
    'ship-fast-video',
    'public',
    'capture',
  )
  for (const fname of [
    `scroll-mobile${captureSuffix}.mp4`,
    `hero-mobile${captureSuffix}.png`,
    `scroll-mobile${captureSuffix}.webm`,
    `scroll-desktop${captureSuffix}.mp4`,
    `hero-desktop${captureSuffix}.png`,
    `scroll-desktop${captureSuffix}.webm`,
  ]) {
    await fs.unlink(path.join(captureDir, fname)).catch(() => {})
  }
  for (const fname of await fs.readdir(captureDir).catch(() => [] as string[]))
    if (fname.includes(captureSuffix))
      await fs
        .rm(path.join(captureDir, fname), { recursive: true, force: true })
        .catch(() => {})
}
