/**
 * Tap-through capture of a generated site on a phone viewport (430×932 CSS,
 * device scale 1.25): hero → mid section(s) → CTA/contact, driven by real
 * input — mouse-wheel scroll events between stops (scroll-driven reveals
 * fire as for a user) and a real touch tap on the CTA when it is an
 * in-page anchor (never on links that leave the page: WhatsApp, tel:, …).
 *
 * One screenshot per output frame (24fps), stitched by ffmpeg — the same
 * deterministic approach as capture-agent-video. Stops come from
 * src/tapthrough-plan.ts (unit-tested).
 *
 * Fails loudly on a blank page; throws DesktopFirstError for desktop-first
 * layouts (the caller falls back to the showcase reel).
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { CdpBrowser, type CdpTarget } from '@ship-fast/engine/sitegen/cdp.ts'
import { waitForCaptureSettled } from '@ship-fast/engine/capture-settle.ts'
import {
  easeInOut,
  planTapStops,
  tapSegments,
  HERO_DWELL_SECONDS,
  type SectionCandidate,
  type TapStop,
} from '../src/tapthrough-plan.ts'

const PUBLIC_DIR = import.meta.dirname?.endsWith('scripts')
  ? path.resolve(import.meta.dirname, '..', 'public')
  : path.resolve(process.cwd(), 'packages', 'ship-fast-video', 'public')
const OUT_DIR = path.join(PUBLIC_DIR, 'capture')

export const PHONE_VIEWPORT = { width: 430, height: 932 } as const
export const PHONE_DSF = 1.25
export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const FPS = 24

export class DesktopFirstError extends Error {}

export type TapThroughCapture = {
  /** Paths under public/ (what the comps load with staticFile). */
  videoRel: string
  heroRel: string
  videoPath: string
  heroPath: string
  seconds: number
  /** Footage start that skips the opening hero dwell (cut lands on motion). */
  motionStartSeconds: number
  taps: Array<{ t: number; x: number; y: number }>
  stops: TapStop[]
  viewport: { width: number; height: number }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Phone emulation: viewport, DSF, touch, iPhone UA. */
export const emulatePhone = async (page: CdpTarget): Promise<void> => {
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: PHONE_VIEWPORT.width,
    height: PHONE_VIEWPORT.height,
    deviceScaleFactor: PHONE_DSF,
    mobile: true,
  })
  await page
    .send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 5,
    })
    .catch(() => {})
  await page
    .send('Emulation.setUserAgentOverride', { userAgent: IPHONE_UA })
    .catch(() => {})
}

/** A real touch tap (touchStart → touchEnd) at viewport coords. */
export const touchTap = async (
  page: CdpTarget,
  x: number,
  y: number,
): Promise<void> => {
  const pt = [{ x: Math.round(x), y: Math.round(y) }]
  await page.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: pt,
  })
  await sleep(60)
  await page.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })
}

const PROBE = `(() => {
  const de = document.documentElement, b = document.body;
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
    hOverflow: de.scrollWidth - de.clientWidth,
    overflowShare: visibleEls ? overflowEls / visibleEls : 0,
  };
})()`

/** Section + CTA candidates in document coordinates. */
const CANDIDATES = `(() => {
  const out = [];
  const vis = (e) => e.checkVisibility ? e.checkVisibility({checkOpacity:true}) : true;
  const seen = new Set();
  for (const e of document.querySelectorAll('section, main > div, [id]:not(html):not(body)')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.height < 160 || r.width < innerWidth * 0.6) continue;
    const y = Math.round(r.top + scrollY);
    if (seen.has(Math.round(y / 40))) continue;
    seen.add(Math.round(y / 40));
    const h = e.querySelector('h1,h2,h3');
    out.push({ y, kind: 'section', label: (h?.innerText || e.id || e.tagName).trim().slice(0, 40) });
  }
  const CTA = /(contact|book|order|call|whatsapp|reserve|get in touch|enquir|visit us|get started|sign up|buy|shop now|schedule|appointment|join|subscribe)/i;
  for (const e of document.querySelectorAll('a, button')) {
    if (!vis(e)) continue;
    const t = (e.innerText || e.getAttribute('aria-label') || '').trim();
    if (!t || t.length > 40 || !CTA.test(t)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 40 || r.height < 24) continue;
    const href = e.tagName === 'A' ? (e.getAttribute('href') || '') : '';
    out.push({
      y: Math.round(r.top + scrollY),
      kind: 'cta',
      label: t.slice(0, 40),
      inPageAnchor: href.startsWith('#') && href.length > 1,
      cx: Math.round(r.left + r.width / 2),
      ch: Math.round(r.height),
    });
  }
  return out;
})()`

type RawCandidate = SectionCandidate & { cx?: number; ch?: number }

const shot = async (page: CdpTarget): Promise<Buffer> =>
  Buffer.from(
    (
      await page.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 88,
      })
    ).data as string,
    'base64',
  )

/** Records the tap-through in its own browser session. */
export async function captureTapThrough(
  url: string,
  opts: { outputSuffix?: string; returnToTop?: boolean } = {},
): Promise<TapThroughCapture> {
  const suffix = opts.outputSuffix ?? ''
  const browser = await CdpBrowser.open()
  const framesDir = path.join(OUT_DIR, `tap-frames${suffix}`)
  try {
    const page = await browser.newPage({ ...PHONE_VIEWPORT, mobile: true })
    await emulatePhone(page)
    await fs.mkdir(framesDir, { recursive: true })

    await page.navigate(url)
    // loader gone, fonts + first-screen photos in — never shoot the brand screen
    await waitForCaptureSettled(page)
    type Probe = {
      textLen: number
      scrollHeight: number
      hOverflow: number
      overflowShare: number
    }
    let m = await page.evaluate<Probe>(PROBE).catch(() => null)
    if (!m || m.textLen < 200) {
      console.log('  [tap] page looks blank — reloading once')
      await page.navigate(url)
      await waitForCaptureSettled(page)
      m = await page.evaluate<Probe>(PROBE).catch(() => null)
      if (!m || m.textLen < 200)
        throw new Error(
          `tap-through: page has no visible content (textLen=${m?.textLen ?? 'n/a'})`,
        )
    }
    if (m.hOverflow > 32 || m.overflowShare > 0.15)
      throw new DesktopFirstError(
        `tap-through: desktop-first layout (hOverflow=${m.hOverflow}, share=${m.overflowShare.toFixed(2)})`,
      )

    // End above the stock-photo credit strip (#321: no Pexels strip).
    const { CREDIT_TOP_PROBE, captureScrollEnd } =
      await import('../src/capture-bounds.ts')
    const creditTop = await page
      .evaluate<number | null>(CREDIT_TOP_PROBE)
      .catch(() => null)
    const vh = PHONE_VIEWPORT.height
    const maxScroll = captureScrollEnd(m.scrollHeight, vh, creditTop)
    const raw = (await page.evaluate<RawCandidate[]>(CANDIDATES)) ?? []
    const stops = planTapStops({
      candidates: raw.filter((c) => c.y < maxScroll + vh * 0.85),
      scrollHeight: maxScroll + vh,
      viewportHeight: vh,
    })
    console.log(
      `  [tap] stops: ${stops.map((s) => `${s.kind}@${s.scrollY}${s.inPageAnchor ? '(anchor)' : ''} "${s.label}"`).join(' → ')}`,
    )

    // Hero still (thumbnail frame of the comps).
    await page.evaluate('window.scrollTo(0,0)').catch(() => {})
    await sleep(500)
    const heroRel = `capture/hero-tap${suffix}.png`
    const heroPath = path.join(PUBLIC_DIR, heroRel)
    await fs.writeFile(
      heroPath,
      Buffer.from(
        (await page.send('Page.captureScreenshot', { format: 'png' }))
          .data as string,
        'base64',
      ),
    )

    // ─── Record: one screenshot per output frame ───
    let n = 0
    const taps: TapThroughCapture['taps'] = []
    const writeFrame = async () => {
      await fs.writeFile(
        path.join(framesDir, `frame_${String(n).padStart(5, '0')}.jpg`),
        await shot(page),
      )
      n++
    }
    const scrollY = async () =>
      (await page.evaluate<number>('scrollY').catch(() => 0)) ?? 0
    const segs = tapSegments(stops, {
      returnToTop: opts.returnToTop,
      viewportHeight: vh,
    })
    for (const seg of segs) {
      const frames = Math.max(1, Math.round(seg.seconds * FPS))
      if (seg.type === 'dwell') {
        for (let i = 0; i < frames; i++) {
          await sleep(25)
          await writeFrame()
        }
      } else if (seg.type === 'scroll') {
        const from = stops[seg.from]!.scrollY
        const to = stops[seg.to]!.scrollY
        for (let i = 1; i <= frames; i++) {
          const target = Math.round(from + (to - from) * easeInOut(i / frames))
          const delta = target - (await scrollY())
          if (delta !== 0)
            await page.send('Input.dispatchMouseEvent', {
              type: 'mouseWheel',
              x: Math.round(PHONE_VIEWPORT.width / 2),
              y: Math.round(vh * 0.6),
              deltaX: 0,
              deltaY: delta,
            })
          await sleep(30)
          await writeFrame()
        }
      } else {
        const stop = stops[seg.stop]!
        // Re-measure the CTA where it sits now; tap for real only when it
        // is an in-page anchor (stays on the page).
        if (stop.inPageAnchor) {
          const at = await page
            .evaluate<{ x: number; y: number } | null>(
              `(() => { const label = ${JSON.stringify(stop.label)};
                for (const e of document.querySelectorAll('a[href^="#"]')) {
                  if ((e.innerText||'').trim().slice(0,40) !== label) continue;
                  const r = e.getBoundingClientRect();
                  if (r.bottom < 0 || r.top > innerHeight) continue;
                  return { x: r.left + r.width/2, y: r.top + r.height/2 };
                } return null; })()`,
            )
            .catch(() => null)
          if (at) {
            taps.push({ t: n / FPS, x: at.x, y: at.y })
            await touchTap(page, at.x, at.y)
          }
        }
        for (let i = 0; i < frames; i++) {
          await sleep(30)
          await writeFrame()
        }
      }
    }
    await page.close()

    // ─── Stitch ───
    const videoRel = `capture/tap${suffix}.mp4`
    const videoPath = path.join(PUBLIC_DIR, videoRel)
    const { execFileSync } = await import('node:child_process')
    const { requireFfmpeg, stagedRuntimeEnv } = await import('../src/ffmpeg.ts')
    const { ffmpeg } = requireFfmpeg()
    execFileSync(
      ffmpeg,
      [
        '-y',
        '-framerate',
        String(FPS),
        '-i',
        path.join(framesDir, 'frame_%05d.jpg'),
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        videoPath,
      ],
      { stdio: 'pipe', env: stagedRuntimeEnv() },
    )
    console.log(
      `  ✓ ${videoRel} (${n} frames @${FPS}fps, ${taps.length} real tap${taps.length === 1 ? '' : 's'})`,
    )
    return {
      videoRel,
      heroRel,
      videoPath,
      heroPath,
      seconds: n / FPS,
      motionStartSeconds: Math.max(0, HERO_DWELL_SECONDS - 0.15),
      taps,
      stops,
      viewport: { ...PHONE_VIEWPORT },
    }
  } finally {
    await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})
    await browser.close().catch(() => {})
  }
}

// CLI: bun|tsx scripts/capture-tapthrough.ts <url> [suffix]
if (process.argv[1]?.includes('capture-tapthrough')) {
  const url = process.argv[2]
  if (!url) {
    console.error('Usage: capture-tapthrough.ts <url> [suffix]')
    process.exit(1)
  }
  captureTapThrough(url, { outputSuffix: process.argv[3] ?? '-cli' })
    .then((r) => {
      console.log(JSON.stringify(r, null, 2))
      process.exit(0)
    })
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e)
      process.exit(1)
    })
}
