/**
 * Deterministic video capture — real `scrollTo` stitching over raw CDP.
 *
 * The site is scrolled with real scroll events (IntersectionObserver and
 * scroll-driven reveals fire exactly like a user scrolling), one screenshot
 * per display frame, stitched to mp4 by ffmpeg. No agent, no screencast —
 * both were flakiness sources (blank captures, dead-state clicks, mid-air
 * reveals frozen invisible).
 *
 * Layout: probes the page at mobile first. Sites with real horizontal
 * overflow or a large share of overflowing elements are desktop-first —
 * they are recaptured at a desktop viewport and the Remotion comp frames
 * them in a browser window instead of a phone bezel.
 *
 * Validation: a page with near-zero visible text (or one that never grows
 * past the viewport) is reloaded once, then rejected — the job fails loudly
 * instead of shipping a video of nothing.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { CdpBrowser, type CdpTarget } from '@ship-fast/engine/sitegen/cdp.ts'
import { waitForCaptureSettled } from '@ship-fast/engine/capture-settle.ts'
import {
  createDocumentStatusRecorder,
  previewNavigationError,
} from '../src/capture-navigation.ts'

const OUT_DIR = import.meta.dirname?.endsWith('scripts')
  ? path.resolve(import.meta.dirname, '..', 'public', 'capture')
  : path.resolve(
      process.cwd(),
      'packages',
      'ship-fast-video',
      'public',
      'capture',
    )

export type CaptureLayout = 'mobile' | 'desktop'

export type AgentCaptureResult = {
  url: string
  videoPath: string
  heroPath: string
  frames: number
  actions: number
  findings: string[]
  layout: CaptureLayout
}

const MOBILE = { width: 390, height: 844 }
const DESKTOP = { width: 1280, height: 800 }
/** ~6.5s of outcome footage at 24fps. */
const TARGET_FRAMES = 156
const FRAME_SETTLE_MS = 90

const PROBE = `(() => {
  const de = document.documentElement, b = document.body;
  const hOverflow = de.scrollWidth - de.clientWidth;
  let overflowEls = 0, visibleEls = 0;
  for (const e of document.querySelectorAll('body *')) {
    if (!e.checkVisibility || !e.checkVisibility({checkOpacity:true})) continue;
    visibleEls++;
    const r = e.getBoundingClientRect();
    if (r.width > 0 && r.right > innerWidth + 4) overflowEls++;
  }
  return {
    textLen: (b?.innerText ?? '').trim().length,
    scrollHeight: de.scrollHeight,
    innerW: innerWidth,
    hOverflow,
    overflowShare: visibleEls ? overflowEls / visibleEls : 0,
    imgsTotal: document.images.length,
    imgsBroken: [...document.images].filter(i => !i.complete || i.naturalWidth === 0).length,
  };
})()`

type ProbeResult = {
  textLen: number
  scrollHeight: number
  innerW: number
  hOverflow: number
  overflowShare: number
  imgsTotal: number
  imgsBroken: number
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const probe = async (page: CdpTarget): Promise<ProbeResult | null> =>
  page.evaluate<ProbeResult>(PROBE).catch(() => null)

const isBlank = (m: ProbeResult | null, viewportH: number): boolean =>
  !m || m.textLen < 200 || m.scrollHeight <= viewportH - 4

const isDesktopFirst = (m: ProbeResult): boolean =>
  m.hOverflow > 32 || m.overflowShare > 0.15

/**
 * Record the generated site at `url` as a smooth scrolling mp4 plus a hero
 * PNG (first settled frame, used as the comp's poster/thumbnail fallback).
 */
export async function captureAgentVideo(
  url: string,
  opts: {
    steps?: number
    width?: number
    height?: number
    outputSuffix?: string
  } = {},
): Promise<AgentCaptureResult> {
  const suffix = opts.outputSuffix ?? ''
  const browser = await CdpBrowser.open()
  const page = await browser.newPage({
    width: MOBILE.width,
    height: MOBILE.height,
    mobile: true,
  })

  const framesDir = path.join(OUT_DIR, `agent-frames${suffix}`)
  await fs.mkdir(framesDir, { recursive: true })

  // ─── Load + validate content ───
  // A non-2xx preview-raw document (e.g. a 404 body) fails with its real
  // status instead of reaching the blank-content check below.
  const mainFrameId = await page
    .send('Page.getFrameTree')
    .then(
      (tree: { frameTree?: { frame?: { id?: string } } }) =>
        tree.frameTree?.frame?.id,
    )
    .catch(() => undefined)
  const documentStatus = createDocumentStatusRecorder(mainFrameId)
  page.on('Network.responseReceived', documentStatus.onResponseReceived)
  const navigateOrThrow = async () => {
    documentStatus.reset()
    await page.navigate(url)
    const httpError = previewNavigationError(documentStatus.status(), url)
    if (httpError) {
      await page.close().catch(() => {})
      await browser.close().catch(() => {})
      throw httpError
    }
  }

  await navigateOrThrow()
  // loader gone, fonts + first-screen photos in — never shoot the brand screen
  await waitForCaptureSettled(page)

  let m = await probe(page)
  let layout: CaptureLayout = 'mobile'
  let vw = MOBILE.width
  let vh = MOBILE.height

  if (isBlank(m, vh)) {
    console.log('  [capture] page looks blank — reloading once')
    await navigateOrThrow()
    await waitForCaptureSettled(page)
    m = await probe(page)
    if (isBlank(m, vh)) {
      await page.close().catch(() => {})
      await browser.close().catch(() => {})
      throw new Error(
        `Page has no visible content (textLen=${m?.textLen ?? 'n/a'}, scrollHeight=${m?.scrollHeight ?? 'n/a'})`,
      )
    }
  }

  // ─── Desktop-first detection ───
  if (isDesktopFirst(m!)) {
    console.log(
      `  [capture] desktop-first layout (hOverflow=${m!.hOverflow}px, share=${m!.overflowShare.toFixed(2)}) — recapturing at ${DESKTOP.width}×${DESKTOP.height}`,
    )
    await page.setViewport(DESKTOP.width, DESKTOP.height)
    await sleep(1500)
    const dm = await probe(page)
    if (dm && !isBlank(dm, DESKTOP.height)) {
      m = dm
      layout = 'desktop'
      vw = DESKTOP.width
      vh = DESKTOP.height
    } else {
      // Desktop view is somehow worse — stay mobile rather than fail.
      await page.setViewport(MOBILE.width, MOBILE.height)
      await sleep(1000)
      console.log('  [capture] desktop probe failed — keeping mobile layout')
    }
  }

  // ─── Hero shot (poster frame for the comp) ───
  await page.evaluate('window.scrollTo(0,0)').catch(() => {})
  await sleep(400)
  const heroPath = path.join(OUT_DIR, `hero-${layout}${suffix}.png`)
  await fs.writeFile(heroPath, Buffer.from(await page.screenshot(), 'base64'))
  console.log(`  ✓ hero-${layout}${suffix}.png`)

  // ─── Scroll-stitch capture ───
  // End above the stock-photo credit strip: the attribution stays on the
  // site, the reel just doesn't close on it.
  const { CREDIT_TOP_PROBE, captureScrollEnd } =
    await import('../src/capture-bounds.ts')
  const creditTop = await page
    .evaluate<number | null>(CREDIT_TOP_PROBE)
    .catch(() => null)
  const scrollDistance = captureScrollEnd(m!.scrollHeight, vh, creditTop)
  if (creditTop != null)
    console.log(
      `  [capture] credit strip at y=${creditTop} — scroll ends at ${scrollDistance} (page end ${Math.max(0, m!.scrollHeight - vh)})`,
    )
  const frames =
    scrollDistance <= 0
      ? Math.min(48, TARGET_FRAMES) // single-screen site: hold the hero
      : TARGET_FRAMES

  for (let i = 0; i < frames; i++) {
    const progress = frames === 1 ? 0 : i / (frames - 1)
    // Ease-in-out: slow start, cruise, gentle settle — reads as a human scroll.
    const eased =
      progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2
    const y = Math.round(eased * scrollDistance)
    await page
      .evaluate(`window.scrollTo({top:${y},behavior:'instant'})`)
      .catch(() => {})
    await sleep(FRAME_SETTLE_MS)
    const jpeg = await page.screenshot()
    await fs.writeFile(
      path.join(framesDir, `frame_${String(i).padStart(5, '0')}.jpg`),
      Buffer.from(jpeg, 'base64'),
    )
  }

  await page.close()
  await browser.close()

  // ─── Stitch ───
  const mp4Path = path.join(OUT_DIR, `scroll-${layout}${suffix}.mp4`)
  const { execFileSync } = await import('node:child_process')
  const { requireFfmpeg, stagedRuntimeEnv } = await import('../src/ffmpeg.ts')
  // Fail here, with a message naming the missing layer, rather than at the
  // exec below where the only symptom is `/bin/sh: 1: ffprobe: not found`.
  const { ffmpeg, ffprobe } = requireFfmpeg()

  const frameZero = path.join(framesDir, 'frame_00000.jpg')
  const frameDims = execFileSync(
    ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      frameZero,
    ],
    { encoding: 'utf-8', env: stagedRuntimeEnv() },
  ).trim()
  const [fw, fh] = frameDims.split(',').map(Number)
  // Old-headless surfaces capture a framebuffer wider than the emulated
  // viewport — the page renders at the top-left origin, so crop the viewport
  // rect. No-op at the correct size.
  const crop = fw > vw || fh > vh ? ['-vf', `crop=${vw}:${vh}:0:0`] : []
  if (crop.length)
    console.log(
      `  [capture] frame ${frameDims} > viewport ${vw}x${vh} — cropping`,
    )

  execFileSync(
    ffmpeg,
    [
      '-y',
      '-framerate',
      '24',
      '-i',
      path.join(framesDir, 'frame_%05d.jpg'),
      ...crop,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      mp4Path,
    ],
    { stdio: 'pipe', env: stagedRuntimeEnv() },
  )
  await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})
  console.log(`  ✓ scroll-${layout}${suffix}.mp4 (${frames} frames @24fps)`)

  return {
    url,
    videoPath: mp4Path,
    heroPath,
    frames,
    actions: 0,
    findings: [],
    layout,
  }
}
