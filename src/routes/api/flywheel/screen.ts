import { createFileRoute } from '@tanstack/react-router'
import { requireServerCaller } from '@/lib/serverMutationSecret'
import { waitForCaptureSettled } from '@ship-fast/engine/capture-settle.ts'
import {
  REEL_KEYFRAMES,
  REEL_MIN_SCORE,
  REEL_VIEWPORT,
  buildReelScreenPrompt,
  parseVisionScore,
  settleAtScrollScript,
} from '../../../../packages/ship-fast-video/src/reel-screen'

type ScreenedCandidate = {
  sessionId: string
  prompt?: string
  /** Base64 JPEG keyframes at the reel viewport — the frames the video shows. */
  keyframes: string[]
  facts: Record<string, unknown>
}

/**
 * Mobile layout probe. Run at the reel viewport so the numbers describe the
 * crop the video actually shows, not a desktop page that will be squeezed.
 */
const FIT_PROBE = `(() => {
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
    viewportH: innerHeight,
    viewportW: innerWidth,
    hOverflow: de.scrollWidth - de.clientWidth,
    overflowShare: visibleEls ? overflowEls / visibleEls : 0,
    imgsTotal: document.images.length,
    imgsBroken: [...document.images].filter(i => !i.complete || i.naturalWidth === 0).length,
  };
})()`

type FitProbe = {
  textLen: number
  scrollHeight: number
  viewportH: number
  viewportW: number
  hOverflow: number
  overflowShare: number
  imgsTotal: number
  imgsBroken: number
}

// REEL_VIEWPORT: capture-agent-video.ts records the site at exactly this
// size and GenerationShowcaseVertical plays that footage inside a phone
// frame, so screening at any other width judges pixels the reel never shows.

/** Any horizontal scroll at phone width means the reel crops the layout. */
const MAX_H_OVERFLOW_PX = 0
const MAX_OVERFLOW_SHARE = 0.02

/** A one-screen page has nothing to reveal — it cannot make a reel. */
const MIN_SCROLL_DEPTH = 1.15

const MIN_TEXT_LEN = 200
const MAX_BROKEN_IMAGE_SHARE = 0.2

/**
 * Vision judge — scores the site's craft on a phone, on the frames the reel
 * will contain. It judges the website only: the reel adds hook text, motion
 * and branding, so still frames must not be marked down for lacking them
 * (rubric + evidence in packages/ship-fast-video/src/reel-screen.ts).
 * Broken, cramped or squeezed-desktop layouts still score 0–4.
 */
async function visionScore(
  keyframesJpeg: string[],
  prompt: string | undefined,
): Promise<{ score: number | null; note: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) return { score: null, note: 'no_openrouter_key' }
  if (!keyframesJpeg.length) return { score: null, note: 'no_frames' }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'google/gemini-3.1-flash-lite',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: buildReelScreenPrompt(prompt),
              },
              ...keyframesJpeg.map((jpeg) => ({
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${jpeg}` },
              })),
            ],
          },
        ],
        temperature: 0.2,
        max_tokens: 80,
      }),
    })
    if (!res.ok) return { score: null, note: `http_${res.status}` }
    const data = await res.json()
    return parseVisionScore(String(data.choices?.[0]?.message?.content ?? ''))
  } catch {
    return { score: null, note: 'error' }
  }
}

/**
 * Candidate screening for the reel flywheel.
 *
 * Every candidate is judged at the reel viewport, on the same frames the
 * video will contain. A deterministic mobile-fit gate runs first: anything
 * that overflows horizontally, is thin on content, has broken imagery or
 * does not scroll cannot make a good vertical short, and no vision score is
 * allowed to rescue it.
 *
 * Response: { pass: string[] (score desc), scores, notes, rejected, facts }
 * -- the flywheel picks the argmax, not the first pass.
 */

export const Route = createFileRoute('/api/flywheel/screen')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = requireServerCaller(request)
        if (denied) return denied

        let body: { candidates?: { sessionId: string; prompt?: string }[] }
        try {
          body = await request.json()
        } catch {
          return Response.json({ error: 'Invalid JSON' }, { status: 400 })
        }
        const candidates = (body.candidates ?? []).slice(0, 8)
        if (!candidates.length) return Response.json({ pass: [], scores: {} })

        const appBaseUrl =
          process.env.APP_BASE_URL ?? new URL(request.url).origin

        const { CdpBrowser } = await import('@ship-fast/engine/sitegen/cdp.ts')

        const browser = await CdpBrowser.open()
        const screened: ScreenedCandidate[] = []

        try {
          for (const c of candidates) {
            const url = `${appBaseUrl}/api/sessions/${c.sessionId}/preview-raw`
            const facts: Record<string, unknown> = { url }
            const keyframes: string[] = []

            const page = await browser
              .newPage({
                width: REEL_VIEWPORT.width,
                height: REEL_VIEWPORT.height,
                mobile: true,
              })
              .catch(() => null)
            if (!page) {
              facts.loadable = false
              screened.push({
                sessionId: c.sessionId,
                prompt: c.prompt,
                keyframes,
                facts,
              })
              continue
            }
            const errs: string[] = []
            page.on('Runtime.exceptionThrown', () => errs.push('js exception'))
            try {
              await page.navigate(url)
              // loader gone, fonts + first-screen photos in
              await waitForCaptureSettled(page)
              const fit = await page
                .evaluate<FitProbe>(FIT_PROBE)
                .catch(() => null)
              Object.assign(facts, {
                loadable: true,
                errors: errs.length,
                ...fit,
              })

              // Capture the frames the reel will contain, at the reel
              // viewport. Same viewport and scroll positions as the
              // capture-and-render path.
              if (fit) {
                const scrollable = Math.max(0, fit.scrollHeight - fit.viewportH)
                for (const fraction of REEL_KEYFRAMES) {
                  const y = Math.round(scrollable * fraction)
                  // Settle (walk there, wait for images, finish reveal
                  // transitions) — a bare jump + 250ms shot sections
                  // mid-fade and lazy images still empty.
                  await page
                    .evaluate(settleAtScrollScript(y), true)
                    .catch(() => {})
                  const shot = await page.screenshot().catch(() => undefined)
                  // CdpBrowser.screenshot already returns base64 JPEG.
                  if (shot) keyframes.push(shot)
                }
                await page.evaluate('window.scrollTo({top:0})').catch(() => {})
              }
            } catch (e) {
              facts.loadable = false
              facts.error = String(e).slice(0, 150)
            }
            await page.close().catch(() => {})
            screened.push({
              sessionId: c.sessionId,
              prompt: c.prompt,
              keyframes,
              facts,
            })
          }
        } finally {
          await browser.close().catch(() => {})
        }

        // Deterministic mobile-fit gate. These are hard rejects -- a page that
        // does not survive a phone cannot become a good vertical short.
        const scores: Record<string, number> = {}
        const notes: Record<string, string> = {}
        const rejected: { sessionId: string; reason: string }[] = []

        for (const s of screened) {
          const f = s.facts as Partial<FitProbe> & {
            loadable?: boolean
            errors?: number
          }
          const reject = (reason: string) => {
            rejected.push({ sessionId: s.sessionId, reason })
          }

          if (f.loadable !== true) {
            reject('not_loadable')
            continue
          }
          // NOT a reject. A thrown exception says nothing about how the page
          // looks, and generated sites throw routinely — a blocked CDN asset,
          // a missing favicon, an analytics beacon. Gating on this rejected
          // 8 of 8 candidates on staging while perfectly filmable pages sat
          // there, so the flywheel could never pick a winner. Visible breakage
          // is already covered by the gates below (blank/thin, horizontal
          // overflow, clipped elements, broken imagery, no scroll depth), and
          // the vision judge scores what the reel actually shows. The count
          // stays in `facts` for diagnostics.
          if ((f.textLen ?? 0) < MIN_TEXT_LEN) {
            reject('too_thin')
            continue
          }
          // Horizontal overflow at phone width is the desktop-to-mobile
          // failure that looks worst in a vertical crop. Reject outright --
          // the previous desktop-recapture fallback rescued exactly the
          // layouts that should never have been published.
          if ((f.hOverflow ?? 0) > MAX_H_OVERFLOW_PX) {
            reject(`horizontal_overflow_${f.hOverflow}px`)
            continue
          }
          if ((f.overflowShare ?? 0) > MAX_OVERFLOW_SHARE) {
            reject(
              `elements_clipped_${Math.round((f.overflowShare ?? 0) * 100)}pct`,
            )
            continue
          }
          if (
            (f.imgsTotal ?? 0) > 0 &&
            (f.imgsBroken ?? 0) / (f.imgsTotal ?? 1) > MAX_BROKEN_IMAGE_SHARE
          ) {
            reject('broken_images')
            continue
          }
          if ((f.scrollHeight ?? 0) < (f.viewportH ?? 0) * MIN_SCROLL_DEPTH) {
            reject('no_scroll_depth')
            continue
          }
          if (!s.keyframes.length) {
            reject('no_frames')
            continue
          }

          const { score, note } = await visionScore(s.keyframes, s.prompt)
          notes[s.sessionId] = note
          if (score === null) {
            // Unjudged is an unknown, not a middling pass.
            reject(`unjudged_${note}`)
            continue
          }
          scores[s.sessionId] = score
          if (score < REEL_MIN_SCORE) {
            reject(`below_bar_${score.toFixed(1)}`)
          }
        }

        const pass = Object.entries(scores)
          .filter(([, s]) => s >= REEL_MIN_SCORE)
          .sort((a, b) => b[1] - a[1])
          .map(([id]) => id)

        console.log(
          `[reel screen] ${screened.length} candidates → ${pass.length} pass ` +
            `(bar ${REEL_MIN_SCORE}/10; scores ${JSON.stringify(scores)}; ` +
            `rejected ${JSON.stringify(rejected)})`,
        )

        return Response.json({
          pass,
          scores,
          notes,
          rejected,
          facts: screened.map(({ keyframes: _k, ...rest }) => rest),
        })
      },
    },
  },
})
