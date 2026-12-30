/** Browserless-backed capture for the retained Kimi quality loop. */
import { createHash } from 'node:crypto'
import { PNG } from 'pngjs'
import {
  JUDGE_FRAME_HEIGHT,
  JUDGE_FRAME_WIDTH,
} from '@/features/generation/server/judge-frames'
import {
  fetchWithBrowserlessFailover,
  isBrowserlessConfigured,
} from '@ship-fast/engine/browserless-failover.ts'
import {
  buildCaptureSettleFunction,
  captureSettleBudgetMs,
} from '@ship-fast/engine/capture-settle.ts'

// + the shared loader settle gate (≤ ~13.5 s) ahead of the asset checks
const CAPTURE_TIMEOUT_MS = 60_000
const ASSET_SETTLE_TIMEOUT_MS = 8_000
const MAX_REVEAL_CHUNKS = 8
export const CAPTURE_DOCUMENT_URL = 'https://ship-fast-quality-preview.invalid/'
// 12 dropped 1–3 tall pages per breadth run (e.g. 15414px); raised by decision 2026-10-25
export const DEFAULT_CAPTURE_FRAME_BUDGET = 20

export type CaptureGeometry = {
  viewportWidth: number
  viewportHeight: number
  canonicalWidth: number
  canonicalHeight: number
  scrollWidth: number
  scrollHeight: number
  bodyScrollWidth: number
  horizontalOverflow: number
  devicePixelRatio: number
  visibilityState: string
  hasFocus: boolean
  fonts: { status: string; settled: boolean }
  images: { total: number; loaded: number; failed: number; pending: number }
  reveal: { steps: number; chunks: number; complete: boolean }
}

export type CapturedFrame = {
  bytes: Uint8Array
  width: number
  height: number
  physicalWidth: number
  physicalHeight: number
}

export type CaptureArtifact = {
  sourceSha256: string
  expectedUrl: string
  actualUrl: string
  urlMatches: boolean
  geometry: CaptureGeometry
  frameOffsets: number[]
  frameViewportHeights: number[]
  pageCoverage: {
    coveredHeight: number
    totalHeight: number
    ratio: number
    complete: boolean
  }
  frames: CapturedFrame[]
}

type RemoteCapture = {
  expectedUrl: string
  actualUrl: string
  geometry: Omit<
    CaptureGeometry,
    'canonicalWidth' | 'canonicalHeight' | 'horizontalOverflow'
  >
  frameOffsets: number[]
  frameViewportHeights: number[]
  pageCoverage: CaptureArtifact['pageCoverage']
  coverageError?: string
  frames: string[]
}

type BrowserlessFunctionResponse = RemoteCapture | { data: RemoteCapture }

const withCaptureLock = async <T>(task: () => Promise<T>): Promise<T> => {
  const previous = captureTail
  let release = () => {}
  captureTail = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  try {
    return await task()
  } finally {
    release()
  }
}

let captureTail: Promise<void> = Promise.resolve()

const BROWSERLESS_CAPTURE_FUNCTION = `
export default async ({ page, context }) => {
  const { html, width, height, maxFrames, settleTimeoutMs, maxRevealChunks, loaderSettleExpression, loaderSettleTimeoutMs } = context
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  page.setDefaultNavigationTimeout(20000)
  await page.setRequestInterception(true)
  page.on('request', request => {
    const requestUrl = request.url()
    if (requestUrl === '${CAPTURE_DOCUMENT_URL}') {
      void request.respond({ status: 200, contentType: 'text/html', body: html })
      return
    }
    if (requestUrl.startsWith('https://ship-fast-quality-preview.invalid/')) {
      void request.abort()
      return
    }
    void request.continue()
  })
  await page.evaluateOnNewDocument(() => {
    if (location.origin === '${new URL(CAPTURE_DOCUMENT_URL).origin}') {
      try { localStorage.clear() } catch {}
    }
  })
  await page.goto('${CAPTURE_DOCUMENT_URL}', { waitUntil: 'domcontentloaded' })
  // The shared production settle gate: loader gone (a markerless one removed past its deadline),
  // fonts and first-screen photos in. Best effort — the asset checks below still decide.
  await page.waitForFunction(loaderSettleExpression, { timeout: loaderSettleTimeoutMs, polling: 100 }).catch(() => {})
  await page.evaluate(() => { delete window.__sfCaptureRevealY })

  const reveal = { steps: 0, chunks: 0, complete: false }
  let coveredHeight = 0
  const revealPage = async () => {
    let y = 0
    let maxY = 0
    let count = 0
    let complete = false
    while (!complete && reveal.chunks < maxRevealChunks) {
      const chunk = await page.evaluate(async () => {
        const root = document.documentElement
        const body = document.body
        const pageHeight = Math.max(root?.scrollHeight || 0, body?.scrollHeight || 0)
        const maxY = Math.max(0, pageHeight - window.innerHeight)
        const step = Math.max(1, Math.floor(window.innerHeight * 0.7))
        let y = Number(window.__sfCaptureRevealY || 0)
        const deadline = performance.now() + 700
        let count = 0
        while (y < maxY && count < 12 && performance.now() < deadline) {
          y = Math.min(maxY, y + step)
          window.scrollTo(0, y)
          await new Promise(resolve => setTimeout(resolve, 60))
          count += 1
        }
        window.__sfCaptureRevealY = y
        if (y >= maxY) window.scrollTo(0, 0)
        return { y, maxY, count, complete: y >= maxY }
      })
      y = chunk.y
      maxY = chunk.maxY
      count += chunk.count
      complete = chunk.complete
      reveal.chunks += 1
    }
    reveal.steps += count
    reveal.complete = complete
    coveredHeight = maxY + height
    return { y, maxY, complete }
  }

  const waitForAssets = async () => page.evaluate(async timeoutMs => {
    // a font stylesheet still in flight declares no faces yet, so fonts.status reads 'loaded' early; its
    // face landed at load and rewrapped a paragraph 108px taller mid-capture (portfolio, breadth run 32)
    const loaded = document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise(resolve => window.addEventListener('load', resolve, { once: true }))
    const ready = loaded.then(() => Promise.all([
      document.fonts?.ready || Promise.resolve(),
      ...Array.from(document.images).map(image => image.decode().catch(() => undefined)),
    ])).then(() => true)
    const settled = await Promise.race([
      ready,
      new Promise(resolve => setTimeout(() => resolve(false), timeoutMs)),
    ])
    // a dashboard that fakes its fetch (600ms timeout after DOMContentLoaded) grew 183px after load, past the
    // measured height, and its capture failed (breadth run 73): pages fake fetches with 400–1000ms timers, so nothing is
    // measured before 1.5s from navigation, and the height then holds still for 300ms, within 3s
    while (performance.now() < 1500) await new Promise(resolve => setTimeout(resolve, 100))
    for (let last = -1, t0 = performance.now(); performance.now() - t0 < 3000; ) {
      const h = Math.max(document.documentElement?.scrollHeight || 0, document.body?.scrollHeight || 0)
      if (h === last) break
      last = h
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    const images = Array.from(document.images)
    const root = document.documentElement
    const body = document.body
    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollWidth: Math.max(root?.scrollWidth || 0, body?.scrollWidth || 0),
      bodyScrollWidth: body?.scrollWidth || 0,
      scrollHeight: Math.max(root?.scrollHeight || 0, body?.scrollHeight || 0),
      devicePixelRatio: window.devicePixelRatio,
      visibilityState: document.visibilityState,
      hasFocus: document.hasFocus(),
      fonts: { status: document.fonts?.status || 'unavailable', settled },
      images: {
        total: images.length,
        loaded: images.filter(image => image.complete && image.naturalWidth > 0).length,
        failed: images.filter(image => image.complete && image.naturalWidth === 0).length,
        pending: images.filter(image => !image.complete).length,
      },
    }
  }, settleTimeoutMs)

  await revealPage()
  if (!reveal.complete) throw new Error('capture reveal exceeded its bounded chunk limit')
  let geometry = await waitForAssets()
  if (geometry.viewportWidth !== width || geometry.viewportHeight !== height) {
    throw new Error('capture viewport did not match canonical dimensions')
  }
  if (geometry.fonts.status !== 'loaded' || !geometry.fonts.settled || geometry.images.pending !== 0) {
    throw new Error('capture assets did not settle before screenshot')
  }

  if (geometry.scrollHeight > coveredHeight) {
    await revealPage()
    if (!reveal.complete) throw new Error('settled reveal exceeded its bounded chunk limit')
    geometry = await waitForAssets()
  }
  if (geometry.scrollHeight > coveredHeight) {
    throw new Error('settled page height exceeded revealed content')
  }
  if (geometry.fonts.status !== 'loaded' || !geometry.fonts.settled || geometry.images.pending !== 0) {
    throw new Error('capture assets did not remain settled after reveal')
  }

  // A sticky/fixed top bar covers the first pixels of every frame after the first; stepping by the
  // viewport hid that strip and the judge read the content under it as overlapping the nav
  // (logistics, breadth runs 23/25). Frames overlap by the bar's height (decision 2026-10-25).
  const headerHeight = await page.evaluate(() => {
    let bottom = 0
    for (const element of document.querySelectorAll('body *')) {
      const style = getComputedStyle(element)
      if (style.position !== 'fixed' && style.position !== 'sticky') continue
      const top = parseFloat(style.top)
      const rect = element.getBoundingClientRect()
      if (!(top <= 8) || rect.width < window.innerWidth * 0.5 || rect.height >= window.innerHeight * 0.4) continue
      if (style.display === 'none' || style.visibility === 'hidden' || rect.height === 0) continue
      bottom = Math.max(bottom, top + rect.height)
    }
    return Math.min(Math.round(bottom), Math.round(window.innerHeight * 0.25))
  })
  const step = height - headerHeight
  // A heading on a cut showed its top half at one frame's bottom and its bottom half under the bar, and
  // the judge blamed the nav (law firm, hotel, church, breadth run 30): the next frame starts above it
  // instead (decision 2026-10-25). Each frame advances at most one step, so coverage never gaps.
  const headings = await page.evaluate(limit =>
    [...document.querySelectorAll('h1,h2,h3')]
      .map(element => element.getBoundingClientRect())
      .filter(rect => rect.height > 0 && rect.height < limit)
      .map(rect => [rect.top + window.scrollY, rect.bottom + window.scrollY]), height * 0.5)
  const targetOffsets = [0]
  for (let offset = 0; offset + height < geometry.scrollHeight; ) {
    let next = offset + step
    for (const [top, bottom] of headings) {
      const snapped = Math.floor(top - headerHeight - 8)
      if (top < next + headerHeight && bottom > next + headerHeight && snapped > offset) next = Math.min(next, snapped)
    }
    if (next + height >= geometry.scrollHeight) {
      targetOffsets.push(Math.max(0, geometry.scrollHeight - height))
      break
    }
    targetOffsets.push(next)
    offset = next
  }
  const frameCount = targetOffsets.length
  if (frameCount > maxFrames) {
    const coveredHeight = Math.min(geometry.scrollHeight, targetOffsets[maxFrames - 1] + height)
    return {
      data: {
        expectedUrl: '${CAPTURE_DOCUMENT_URL}',
        actualUrl: page.url(),
        geometry: { ...geometry, reveal },
        frameOffsets: [],
        frameViewportHeights: [],
        pageCoverage: {
          coveredHeight,
          totalHeight: geometry.scrollHeight,
          ratio: geometry.scrollHeight === 0 ? 1 : coveredHeight / geometry.scrollHeight,
          complete: false,
        },
        frames: [],
      },
      type: 'application/json',
    }
  }
  const frames = []
  const frameOffsets = []
  // the settled bottom: a page that shrinks a little mid-capture ends here, and its last frame scrolls only this far
  let bottom = geometry.scrollHeight
  const frameViewportHeights = []
  const scrollBehavior = await page.evaluate(() => {
    const root = document.documentElement
    const value = root.style.getPropertyValue('scroll-behavior')
    const priority = root.style.getPropertyPriority('scroll-behavior')
    root.style.setProperty('scroll-behavior', 'auto', 'important')
    return { value, priority }
  })
  let coverageError
  for (let index = 0; index < frameCount; index += 1) {
    const target = targetOffsets[index] ?? 0
    const observed = await page.evaluate(async y => {
      window.scrollTo(0, y)
      // Scroll reveals replay on every jump; a frame shot mid-fade reads to the
      // judge as empty voids and low contrast. Wait for finite tweens/animations
      // (infinite marquees never settle, so the 2s cap bounds them).
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
      const busy = () =>
        (window.gsap?.globalTimeline?.getChildren?.(true, true, false) || [])
          .some(tween => tween.isActive() && tween.repeat() !== -1) ||
        document.getAnimations().some(animation =>
          animation.playState === 'running' &&
          animation.effect?.getComputedTiming?.().iterations !== Infinity) ||
        // the runtime starts the preloader exit on load; photo-heavy pages load late (production judge settles 6s)
        !!document.querySelector('[data-preloader]')
      const deadline = performance.now() + (document.querySelector('[data-preloader]') ? 5000 : 2000)
      await sleep(300)
      while (busy() && performance.now() < deadline) await sleep(100)
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return {
        offset: window.scrollY,
        viewportHeight: window.innerHeight,
        scrollHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0),
      }
    }, target)
    frameOffsets.push(observed.offset)
    frameViewportHeights.push(observed.viewportHeight)
    // a page settling 2px shorter clamped the last frame to 498 of 500 (dashboard, breadth run 55)
    bottom = Math.min(bottom, observed.scrollHeight)
    if (
      observed.offset !== Math.min(target, bottom - observed.viewportHeight) ||
      observed.viewportHeight !== height ||
      // a dashboard settling 10px shorter left its empty chart unjudged (breadth run 48). Shrinking a little keeps every
      // planned interval past the real bottom; any growth could leave the bottom unseen, so it still fails
      observed.scrollHeight > geometry.scrollHeight ||
      geometry.scrollHeight - observed.scrollHeight > Math.max(64, geometry.scrollHeight * 0.05)
    ) {
      coverageError = 'capture scroll position or page dimensions changed before screenshot (offset ' + observed.offset + '/' + target + ', viewport ' + observed.viewportHeight + '/' + height + ', page ' + observed.scrollHeight + '/' + geometry.scrollHeight + ')'
      break
    }
    frames.push(await page.screenshot({ type: 'png', encoding: 'base64', fullPage: false }))
  }
  await page.evaluate(previous => {
    const root = document.documentElement
    if (previous.value) root.style.setProperty('scroll-behavior', previous.value, previous.priority)
    else root.style.removeProperty('scroll-behavior')
  }, scrollBehavior)

  const intervals = frameOffsets
    .map((offset, index) => ({
      start: offset,
      end: Math.min(bottom, offset + (frameViewportHeights[index] ?? 0)),
    }))
    .sort((left, right) => left.start - right.start)
  let frameCoveredHeight = 0
  for (const interval of intervals) {
    if (interval.start > frameCoveredHeight) break
    frameCoveredHeight = Math.max(frameCoveredHeight, interval.end)
  }
  const pageCoverage = {
    coveredHeight: frameCoveredHeight,
    totalHeight: bottom,
    ratio: bottom === 0 ? 1 : frameCoveredHeight / bottom,
    complete: coverageError === undefined && intervals[0]?.start === 0 && frameCoveredHeight >= bottom,
  }

  return {
    data: {
      expectedUrl: '${CAPTURE_DOCUMENT_URL}',
      actualUrl: page.url(),
      geometry: { ...geometry, reveal },
      frameOffsets,
      frameViewportHeights,
      pageCoverage,
      coverageError,
      frames,
    },
    type: 'application/json',
  }
}
`

const normalizeViewportScreenshot = (
  bytes: Uint8Array,
  geometry: CaptureGeometry,
): CapturedFrame => {
  const screenshot = PNG.sync.read(Buffer.from(bytes))
  const scaleX = screenshot.width / geometry.viewportWidth
  const scaleY = screenshot.height / geometry.viewportHeight
  if (
    !Number.isFinite(scaleX) ||
    !Number.isFinite(scaleY) ||
    Math.abs(scaleX - scaleY) > 0.01 ||
    scaleX < 1
  ) {
    throw new Error(
      `screenshot scale does not match viewport (${screenshot.width}x${screenshot.height} for ${geometry.viewportWidth}x${geometry.viewportHeight})`,
    )
  }
  const scale = Math.max(1, Math.round(scaleX))
  if (
    Math.abs(scaleX - scale) > 0.01 ||
    screenshot.width !== geometry.viewportWidth * scale ||
    screenshot.height !== geometry.viewportHeight * scale
  ) {
    throw new Error(
      `screenshot dimensions are not an integer device scale (${screenshot.width}x${screenshot.height})`,
    )
  }
  if (scale === 1) {
    if (
      screenshot.width !== JUDGE_FRAME_WIDTH ||
      screenshot.height !== JUDGE_FRAME_HEIGHT
    ) {
      throw new Error(
        `viewport is ${screenshot.width}x${screenshot.height}, expected ${JUDGE_FRAME_WIDTH}x${JUDGE_FRAME_HEIGHT}`,
      )
    }
    return {
      bytes,
      width: screenshot.width,
      height: screenshot.height,
      physicalWidth: screenshot.width,
      physicalHeight: screenshot.height,
    }
  }

  const normalized = new PNG({
    width: geometry.viewportWidth,
    height: geometry.viewportHeight,
  })
  const samples = scale * scale
  for (let y = 0; y < normalized.height; y += 1) {
    for (let x = 0; x < normalized.width; x += 1) {
      const destination = (y * normalized.width + x) * 4
      let red = 0
      let green = 0
      let blue = 0
      let alpha = 0
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const source =
            ((y * scale + dy) * screenshot.width + x * scale + dx) * 4
          red += screenshot.data[source] ?? 0
          green += screenshot.data[source + 1] ?? 0
          blue += screenshot.data[source + 2] ?? 0
          alpha += screenshot.data[source + 3] ?? 0
        }
      }
      normalized.data[destination] = Math.round(red / samples)
      normalized.data[destination + 1] = Math.round(green / samples)
      normalized.data[destination + 2] = Math.round(blue / samples)
      normalized.data[destination + 3] = Math.round(alpha / samples)
    }
  }
  return {
    bytes: new Uint8Array(PNG.sync.write(normalized)),
    width: normalized.width,
    height: normalized.height,
    physicalWidth: screenshot.width,
    physicalHeight: screenshot.height,
  }
}

const capture = async (
  html: string,
  maxFrames: number,
): Promise<CaptureArtifact> => {
  if (!isBrowserlessConfigured()) {
    throw new Error('Browserless is not configured for art-director captures')
  }
  const sourceSha256 = createHash('sha256').update(html).digest('hex')
  const { response } = await fetchWithBrowserlessFailover('function', {
    body: JSON.stringify({
      code: BROWSERLESS_CAPTURE_FUNCTION,
      context: {
        html,
        width: JUDGE_FRAME_WIDTH,
        height: JUDGE_FRAME_HEIGHT,
        maxFrames,
        settleTimeoutMs: ASSET_SETTLE_TIMEOUT_MS,
        maxRevealChunks: MAX_REVEAL_CHUNKS,
        loaderSettleExpression: `(${buildCaptureSettleFunction()})()`,
        loaderSettleTimeoutMs: captureSettleBudgetMs() + 2_000,
      },
    }),
    headers: { 'Content-Type': 'application/json' },
    method: 'POST',
    signal: AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`Browserless capture failed with HTTP ${response.status}`)
  }
  const payload = (await response.json()) as BrowserlessFunctionResponse
  const remote = 'data' in payload ? payload.data : payload
  if (!remote) throw new Error('Browserless returned an empty capture payload')
  const expectedUrl = remote.expectedUrl
  const actualUrl = remote.actualUrl
  const urlMatches =
    expectedUrl === CAPTURE_DOCUMENT_URL && actualUrl === expectedUrl
  if (!urlMatches) {
    throw new Error(
      `Browserless capture page identity mismatch (expected ${expectedUrl}, received ${actualUrl})`,
    )
  }

  const geometry: CaptureGeometry = {
    ...remote.geometry,
    canonicalWidth: JUDGE_FRAME_WIDTH,
    canonicalHeight: JUDGE_FRAME_HEIGHT,
    horizontalOverflow: Math.max(
      0,
      remote.geometry.scrollWidth - remote.geometry.viewportWidth,
    ),
  }
  const frames = remote.frames.map((frame) =>
    normalizeViewportScreenshot(
      new Uint8Array(Buffer.from(frame, 'base64')),
      geometry,
    ),
  )
  if (remote.pageCoverage.complete !== true) {
    throw new Error(
      `capture could not cover page height ${remote.pageCoverage.totalHeight} (covered ${remote.pageCoverage.coveredHeight}, offsets ${remote.frameOffsets.join(',')}${remote.coverageError ? `: ${remote.coverageError}` : ''})`,
    )
  }
  if (frames.length === 0 || frames.length > maxFrames) {
    throw new Error(
      `Browserless returned ${frames.length} frames; expected 1..${maxFrames}`,
    )
  }
  const intervals = remote.frameOffsets
    .map((offset, index) => ({
      start: offset,
      end: Math.min(
        remote.pageCoverage.totalHeight,
        offset + (remote.frameViewportHeights[index] ?? 0),
      ),
    }))
    .sort((left, right) => left.start - right.start)
  let verifiedCoveredHeight = 0
  for (const interval of intervals) {
    if (interval.start > verifiedCoveredHeight) break
    verifiedCoveredHeight = Math.max(verifiedCoveredHeight, interval.end)
  }
  if (
    remote.frameOffsets.length !== frames.length ||
    remote.frameViewportHeights.length !== frames.length ||
    remote.pageCoverage.coveredHeight < remote.pageCoverage.totalHeight ||
    // the settled bottom: equal, or the same small shrink the remote capture tolerates (breadth run 55)
    remote.pageCoverage.totalHeight > geometry.scrollHeight ||
    geometry.scrollHeight - remote.pageCoverage.totalHeight >
      Math.max(64, geometry.scrollHeight * 0.05) ||
    intervals[0]?.start !== 0 ||
    verifiedCoveredHeight < remote.pageCoverage.totalHeight ||
    verifiedCoveredHeight !== remote.pageCoverage.coveredHeight ||
    remote.frameViewportHeights.some(
      (height) => height !== geometry.viewportHeight,
    ) ||
    remote.frameOffsets.some(
      (offset) => !Number.isFinite(offset) || offset < 0,
    ) ||
    remote.pageCoverage.ratio !==
      (remote.pageCoverage.totalHeight === 0
        ? 1
        : remote.pageCoverage.coveredHeight / remote.pageCoverage.totalHeight)
  ) {
    throw new Error(
      'Browserless capture did not provide complete full-page frame coverage',
    )
  }
  return {
    sourceSha256,
    expectedUrl,
    actualUrl,
    urlMatches,
    geometry,
    frameOffsets: remote.frameOffsets,
    frameViewportHeights: remote.frameViewportHeights,
    pageCoverage: remote.pageCoverage,
    frames,
  }
}

export const captureArtifact = (
  html: string,
  maxFrames = DEFAULT_CAPTURE_FRAME_BUDGET,
): Promise<CaptureArtifact> => withCaptureLock(() => capture(html, maxFrames))

export const captureFrames = async (
  html: string,
  maxFrames = DEFAULT_CAPTURE_FRAME_BUDGET,
): Promise<Uint8Array[]> => {
  const artifact = await captureArtifact(html, maxFrames)
  return artifact.frames.map((frame) => frame.bytes)
}
