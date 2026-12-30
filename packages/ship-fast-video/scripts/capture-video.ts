/**
 * Capture a real scrolling video of a website using Playwright.
 *
 * Two capture modes:
 *   - captureSiteVideo: Open a URL, smooth-scroll top→bottom. For the
 *     generated site reveal.
 *   - captureGenerationFlow: Open the homepage, type a prompt, click
 *     Generate, record the loader + generation, then scroll the result.
 *     This captures the REAL user experience, not a Remotion mockup.
 *
 * Two viewport modes:
 *   - 'desktop' (default): 1440x900 → scroll.mp4 + hero.png
 *   - 'mobile': 390x844 (iPhone) → scroll-mobile.mp4 + hero-mobile.png
 *
 * Output: webm video in public/capture/ + converted mp4
 */
import { openBrowser } from './browser'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'

const OUT_DIR = import.meta.dirname?.endsWith('scripts')
  ? path.resolve(import.meta.dirname, '..', 'public', 'capture')
  : path.resolve(
      process.cwd(),
      'packages',
      'ship-fast-video',
      'public',
      'capture',
    )

// Browser open prefers the shared browserless fleet — ./browser.ts

const DESKTOP_VIEWPORT = { width: 1440, height: 900 }
const MOBILE_VIEWPORT = { width: 390, height: 844 }

export type CaptureFormat = 'desktop' | 'mobile'

export type CaptureResult = {
  title: string
  url: string
  format: CaptureFormat
  videoPath: string
  heroScreenshot: string
  pageHeight: number
  scrollDurationMs: number
  /** Total duration of the captured video in milliseconds */
  captureDurationMs: number
}

export async function captureSiteVideo(
  url: string,
  options?: {
    scrollDurationMs?: number
    format?: CaptureFormat
    outputSuffix?: string
  },
): Promise<CaptureResult> {
  const format: CaptureFormat = options?.format ?? 'desktop'
  const viewport = format === 'mobile' ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT
  const baseSuffix = format === 'mobile' ? '-mobile' : ''
  const suffix = baseSuffix + (options?.outputSuffix ?? '')

  const browser = await openBrowser()
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()

  console.log(
    `🎬 Recording ${url} (${format} ${viewport.width}x${viewport.height})...`,
  )
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForTimeout(3000)

  const title = await page.title()
  const pageHeight = await page.evaluate(() => document.body.scrollHeight)

  await fs.mkdir(OUT_DIR, { recursive: true })

  // Capture hero screenshot
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  const heroPath = path.join(OUT_DIR, `hero${suffix}.png`)
  await page.screenshot({ path: heroPath, type: 'png' })
  console.log(`  ✓ hero${suffix}.png`)

  // Smooth scroll from top to bottom using screenshot stitching.
  // Instead of recording a video while scrolling (which captures JS
  // animations, React re-renders, and CSS transitions that cause flashing),
  // we take individual screenshots at each scroll position and stitch
  // them into a smooth video with ffmpeg. This produces a perfectly
  // stable, flash-free scroll.
  const scrollDurationMs = options?.scrollDurationMs ?? 6000
  const fps = 30
  const totalFrames = Math.round((scrollDurationMs / 1000) * fps)
  const scrollDistance = pageHeight - viewport.height
  console.log(
    `  📜 Capturing ${totalFrames} frames over ${scrollDurationMs}ms...`,
  )

  // Freeze the page: pause animations only.
  // Do NOT hide fixed elements — the transform: translateY() on body
  // already creates a new containing block, so position:fixed elements
  // move with the body. Hiding them destroys apps that use fixed
  // positioning for their main content (e.g. calculator apps).
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto'
    const css = document.createElement('style')
    css.textContent = `*, *::before, *::after { animation-play-state: paused !important; }`
    document.head.appendChild(css)
  })
  await page.waitForTimeout(200)

  // Apply transform for each frame and screenshot
  const framesDir = path.join(OUT_DIR, `frames${suffix}`)
  await fs.mkdir(framesDir, { recursive: true })

  for (let i = 0; i < totalFrames; i++) {
    const progress = i / (totalFrames - 1)
    const eased =
      progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2
    const y = -eased * scrollDistance

    await page.evaluate((yVal: number) => {
      document.body.style.transform = `translateY(${yVal}px)`
      document.body.style.transformOrigin = 'top left'
    }, y)
    await page.waitForTimeout(1000 / fps) // let the page settle
    const framePath = path.join(
      framesDir,
      `frame_${i.toString().padStart(5, '0')}.png`,
    )
    await page.screenshot({ path: framePath, type: 'png' })
  }

  // Reset transform
  await page.evaluate(() => {
    document.body.style.transform = ''
  })

  // Stitch frames into mp4 with ffmpeg
  const mp4Path = path.join(OUT_DIR, `scroll${suffix}.mp4`)
  const { execSync } = await import('node:child_process')
  try {
    execSync(
      `ffmpeg -y -framerate ${fps} -i "${framesDir}/frame_%05d.png" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p "${mp4Path}"`,
      { stdio: 'pipe' },
    )
    console.log(`  ✓ scroll${suffix}.mp4 (${totalFrames} frames stitched)`)
  } catch {
    console.log(`  ⚠️ ffmpeg stitch failed`)
  }

  // Clean up frame files
  await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})

  // Also save a webm for compatibility
  const webmPath = path.join(OUT_DIR, `scroll${suffix}.webm`)
  try {
    execSync(`ffmpeg -y -i "${mp4Path}" -c:v libvpx-vp9 "${webmPath}"`, {
      stdio: 'pipe',
    })
  } catch {}

  await context.close()
  await browser.close()

  const result: CaptureResult = {
    title,
    url,
    format,
    videoPath: mp4Path,
    heroScreenshot: heroPath,
    pageHeight,
    scrollDurationMs,
    captureDurationMs: scrollDurationMs,
  }
  console.log(
    `✅ Recorded: "${title}" (${format}, ${pageHeight}px, ${scrollDurationMs}ms scroll)`,
  )
  return result
}

/**
 * Capture the REAL generation experience: open homepage, type the prompt,
 * click Generate, record the loader + generation, then scroll the result.
 *
 * Uses a hybrid approach:
 *   - Video recording (Playwright recordVideo) for the dynamic parts:
 *     homepage → type prompt → click Generate → loader → site appears
 *   - Screenshot stitching for the scroll (flash-free, no JS animation issues)
 *   - ffmpeg concatenates the video + scroll frames into one MP4
 */
export async function captureGenerationFlow(
  homepageUrl: string,
  prompt: string,
  options?: { format?: CaptureFormat; scrollDurationMs?: number },
): Promise<CaptureResult> {
  const format: CaptureFormat = options?.format ?? 'mobile'
  const viewport = format === 'mobile' ? MOBILE_VIEWPORT : DESKTOP_VIEWPORT
  const suffix = format === 'mobile' ? '-mobile' : ''
  const { execSync } = await import('node:child_process')

  await fs.mkdir(OUT_DIR, { recursive: true })

  // ─── Phase 1: Video recording of typing + generation ───────────
  const browser = await openBrowser()
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT_DIR, size: viewport },
  })
  const page = await context.newPage()

  console.log(
    `🎬 Capturing generation flow on ${homepageUrl} (${format} ${viewport.width}x${viewport.height})...`,
  )
  // Use domcontentloaded instead of networkidle — staging has HMR
  // that keeps the network busy, causing networkidle to never fire.
  await page.goto(homepageUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  })
  await page.waitForTimeout(3000)

  // Type the prompt character by character
  const textarea = page.locator('#prompt-input')
  await textarea.waitFor({ state: 'visible', timeout: 10_000 })
  console.log(`  ⌨️  Typing prompt: "${prompt.slice(0, 60)}..."`)
  await textarea.click()
  await page.waitForTimeout(300)
  for (const char of prompt) {
    await textarea.type(char, { delay: 50 })
  }
  await page.waitForTimeout(800)

  // Capture hero screenshot (homepage with typed prompt)
  const heroPath = path.join(OUT_DIR, `hero${suffix}.png`)
  await page.screenshot({ path: heroPath, type: 'png' })
  console.log(`  ✓ hero${suffix}.png`)

  // Click Generate and record the generation process
  console.log(`  🚀 Clicking Generate...`)
  const submitBtn = page.locator('#submit-btn')
  await submitBtn.click()

  // Wait for client-side navigation to /generate/ or /preview/
  console.log(`  ⏳ Waiting for generated site to render...`)
  let generatedUrl = page.url()
  try {
    await page.waitForFunction(
      () =>
        window.location.href.includes('/generate/') ||
        window.location.href.includes('/preview/'),
      { timeout: 60_000 },
    )
    generatedUrl = page.url()
    console.log(`  ✅ Generation complete — now on ${generatedUrl}`)
  } catch {
    console.log(
      `  ⚠️  Generation didn't navigate within 60s — continuing with current page`,
    )
  }

  // Wait for the generated site to fully render
  await page.waitForTimeout(3000)

  const title = await page.title()
  const pageHeight = await page.evaluate(() => document.body.scrollHeight)

  // Finalize the video recording (typing + generation part)
  const video = page.video()
  const tempVideoPath = await video?.path()
  await context.close()
  await browser.close()

  const genWebmPath = path.join(OUT_DIR, `generation${suffix}.webm`)
  if (tempVideoPath) {
    await fs.copyFile(tempVideoPath, genWebmPath)
    await fs.unlink(tempVideoPath).catch(() => {})
  }
  const genMp4Path = path.join(OUT_DIR, `generation${suffix}.mp4`)
  try {
    execSync(
      `ffmpeg -y -i "${genWebmPath}" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p "${genMp4Path}"`,
      { stdio: 'pipe' },
    )
  } catch {
    console.log(`  ⚠️  ffmpeg conversion of generation video failed`)
  }

  // Measure the generation video duration
  let genDurationMs = 0
  try {
    const durOut = execSync(
      `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${genMp4Path}"`,
      { encoding: 'utf-8' },
    )
    genDurationMs = Math.round(parseFloat(durOut.trim()) * 1000)
  } catch {}
  console.log(`  📹 Generation video: ${genDurationMs}ms`)

  // ─── Phase 2: Screenshot stitching for the scroll ──────────────
  const scrollDurationMs = options?.scrollDurationMs ?? 6000
  const fps = 30
  const totalFrames = Math.round((scrollDurationMs / 1000) * fps)
  const scrollDistance = pageHeight - viewport.height
  console.log(
    `  📜 Capturing ${totalFrames} scroll frames over ${scrollDurationMs}ms...`,
  )

  // Re-open the generated site for screenshot capture
  const browser2 = await openBrowser()
  const context2 = await browser2.newContext({
    viewport,
    deviceScaleFactor: 2,
  })
  const page2 = await context2.newPage()
  await page2.goto(generatedUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  })
  await page2.waitForTimeout(3000)

  // Freeze the page: pause animations only (see captureSiteVideo for why
  // we don't hide fixed elements).
  await page2.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto'
    const css = document.createElement('style')
    css.textContent = `*, *::before, *::after { animation-play-state: paused !important; }`
    document.head.appendChild(css)
  })
  await page2.waitForTimeout(200)

  // Apply transform for each frame and screenshot
  const framesDir = path.join(OUT_DIR, `frames${suffix}`)
  await fs.mkdir(framesDir, { recursive: true })

  for (let i = 0; i < totalFrames; i++) {
    const progress = i / (totalFrames - 1)
    const eased =
      progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2
    const y = -eased * scrollDistance

    await page2.evaluate((yVal: number) => {
      document.body.style.transform = `translateY(${yVal}px)`
      document.body.style.transformOrigin = 'top left'
    }, y)
    await page2.waitForTimeout(1000 / fps)
    const framePath = path.join(
      framesDir,
      `frame_${i.toString().padStart(5, '0')}.png`,
    )
    await page2.screenshot({ path: framePath, type: 'png' })
  }

  await context2.close()
  await browser2.close()

  // Stitch scroll frames into mp4
  const scrollMp4Path = path.join(OUT_DIR, `scroll-stitch${suffix}.mp4`)
  try {
    execSync(
      `ffmpeg -y -framerate ${fps} -i "${framesDir}/frame_%05d.png" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p "${scrollMp4Path}"`,
      { stdio: 'pipe' },
    )
    console.log(`  ✓ scroll frames stitched (${totalFrames} frames)`)
  } catch {
    console.log(`  ⚠️  ffmpeg scroll stitch failed`)
  }
  await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})

  // ─── Phase 3: Concatenate generation video + scroll video ──────
  const mp4Path = path.join(OUT_DIR, `scroll${suffix}.mp4`)
  const concatListPath = path.join(OUT_DIR, `concat${suffix}.txt`)
  await fs.writeFile(
    concatListPath,
    `file '${genMp4Path}'\nfile '${scrollMp4Path}'\n`,
  )
  try {
    execSync(
      `ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p "${mp4Path}"`,
      { stdio: 'pipe' },
    )
    console.log(`  ✓ Concatenated generation + scroll → scroll${suffix}.mp4`)
  } catch {
    // Fallback: just use the generation video
    console.log(`  ⚠️  Concat failed, using generation video only`)
    await fs.copyFile(genMp4Path, mp4Path)
  }

  // Clean up temp files
  await fs.unlink(genWebmPath).catch(() => {})
  await fs.unlink(genMp4Path).catch(() => {})
  await fs.unlink(scrollMp4Path).catch(() => {})
  await fs.unlink(concatListPath).catch(() => {})

  // Measure total duration
  let totalDurationMs = genDurationMs + scrollDurationMs
  try {
    const durOut = execSync(
      `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${mp4Path}"`,
      { encoding: 'utf-8' },
    )
    totalDurationMs = Math.round(parseFloat(durOut.trim()) * 1000)
  } catch {}

  const result: CaptureResult = {
    title,
    url: generatedUrl,
    format,
    videoPath: mp4Path,
    heroScreenshot: heroPath,
    pageHeight,
    scrollDurationMs,
    captureDurationMs: totalDurationMs,
  }
  console.log(
    `✅ Generation flow captured: "${title}" (${format}, ${pageHeight}px, ${totalDurationMs}ms total)`,
  )
  return result
}

// CLI entry point — only runs when this file is the entry point, not when imported
//   bun run scripts/capture-video.ts <url> [scrollMs] [format]         — scroll mode
//   bun run scripts/capture-video.ts --flow <homepageUrl> <prompt> [format] — generation flow mode
async function main() {
  if (process.argv[2] === '--flow') {
    const homepageUrl = process.argv[3] ?? 'https://staging.ship-fast.ai'
    const prompt =
      process.argv[4] ?? 'A nice looking coffee shop website storefront'
    const format = (process.argv[5] as CaptureFormat | undefined) ?? 'mobile'
    const result = await captureGenerationFlow(homepageUrl, prompt, { format })
    const metaPath = path.join(
      OUT_DIR,
      `meta${result.format === 'mobile' ? '-mobile' : ''}.json`,
    )
    await fs.writeFile(metaPath, JSON.stringify(result, null, 2))
    console.log(`\nMetadata: ${metaPath}`)
    return
  }

  const url = process.argv[2] ?? 'https://ship-fast.ai'
  const scrollDuration = parseInt(process.argv[3] ?? '6000', 10)
  const format = (process.argv[4] as CaptureFormat | undefined) ?? 'desktop'
  const result = await captureSiteVideo(url, {
    scrollDurationMs: scrollDuration,
    format,
  })
  const metaPath = path.join(
    OUT_DIR,
    `meta${result.format === 'mobile' ? '-mobile' : ''}.json`,
  )
  await fs.writeFile(metaPath, JSON.stringify(result, null, 2))
  console.log(`\nMetadata: ${metaPath}`)
}

// Guard: only run CLI when this file is the entry point, not when imported
// by the render worker or other modules.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('❌ Capture failed:', err)
    process.exit(1)
  })
}
