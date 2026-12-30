/**
 * Real-time build capture (corpus #4/#5, honest version).
 *
 * Signs a dedicated service test account into the app, records a REAL new
 * generation live on a phone viewport (430×932 CSS, device scale 1.25) with
 * the CDP screencast, and measures the build in the page itself:
 *
 *   click = first pointerdown/click on #submit-btn (page clock)
 *   done  = first animation frame where the generated homepage is fully on
 *           screen (intro loader gone, #dashboard-wrap opaque, preview
 *           iframe present) — same definition as the 2026-10-19 staging takes
 *
 * Every screencast frame keeps its real timestamp (same page clock), so the
 * stitched mp4's time IS wall time and the reel's stopwatch is a reading of
 * it, never an edit. Session-ID UI is blurred in-page (src/session-mask.ts).
 *
 * Quotas are respected: the account is never upgraded or exempted. A paywall
 * / quota block throws RealtimeQuotaError with a clear message and the job
 * falls back to the showcase reel.
 *
 * Service account: REALTIME_CAPTURE_USER_ID (Clerk user id). On a Clerk
 * development instance (sk_test_ key, i.e. staging) a missing id resolves
 * to — or creates — reel-capture+clerk_test@ship-fast.ai (+clerk_test: Clerk
 * never emails it). On production an explicit id is required.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { CdpBrowser, type CdpTarget } from '@ship-fast/engine/sitegen/cdp.ts'
import { SESSION_MASK_SCRIPT } from '../src/session-mask.ts'
import {
  realtimeTakeDecision,
  measuredBuildSeconds,
  type RealtimeCaptureTimeline,
} from '../src/realtime-timing.ts'
import {
  PHONE_DSF,
  PHONE_VIEWPORT,
  captureTapThrough,
  emulatePhone,
  touchTap,
  type TapThroughCapture,
} from './capture-tapthrough.ts'

const PUBLIC_DIR = import.meta.dirname?.endsWith('scripts')
  ? path.resolve(import.meta.dirname, '..', 'public')
  : path.resolve(process.cwd(), 'packages', 'ship-fast-video', 'public')

const CLERK_API = 'https://api.clerk.com/v1'
export const SERVICE_EMAIL = 'reel-capture+clerk_test@ship-fast.ai'
const BUILD_TIMEOUT_MS = 240_000
const POST_DONE_MS = 1_600

export class RealtimeQuotaError extends Error {}
/** The take was measured slower than the speed guard: discarded, never shown. */
export class RealtimeTooSlowError extends Error {
  constructor(
    message: string,
    readonly measuredSeconds: number,
  ) {
    super(message)
  }
}
export class RealtimeUnavailableError extends Error {}

export type RealtimeCapture = {
  prompt: string
  sessionId: string
  buildVideoRel: string
  buildVideoPath: string
  timeline: RealtimeCaptureTimeline
  buildSeconds: number
  viewport: { width: number; height: number }
  promptPoint?: { x: number; y: number }
  clickPoint?: { x: number; y: number }
  result: TapThroughCapture
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const clerk = async <T>(
  key: string,
  route: string,
  init?: { method?: string; body?: string },
): Promise<T> => {
  const res = await fetch(`${CLERK_API}${route}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
  })
  const body = (await res.json().catch(() => null)) as T | null
  if (!res.ok || body === null)
    throw new RealtimeUnavailableError(
      `Clerk ${init?.method ?? 'GET'} ${route.split('?')[0]} failed (${res.status})`,
    )
  return body
}

/** Clerk publicMetadata role that keeps the account's sessions out of showcases. */
export const REEL_CAPTURE_ROLE = 'reel_capture'

/**
 * Makes sure the capture account carries system_role 'reel_capture' (signed
 * into its Convex JWT): sessions it creates are then marked
 * showcaseExcluded — out of the public gallery listing, the flywheel pool and
 * per-generation showcase videos. An account with any OTHER role (admin,
 * pioneer) is refused rather than silently re-roled.
 */
const ensureCaptureRole = async (
  key: string,
  userId: string,
): Promise<void> => {
  const user = await clerk<{ public_metadata?: Record<string, unknown> }>(
    key,
    `/users/${encodeURIComponent(userId)}`,
  )
  const role =
    user.public_metadata?.system_role ?? user.public_metadata?.systemRole
  if (role === REEL_CAPTURE_ROLE) return
  if (role !== undefined && role !== null && role !== '')
    throw new RealtimeUnavailableError(
      `capture account has system_role "${String(role)}", expected "${REEL_CAPTURE_ROLE}" — refusing to generate (its sessions would be showcased)`,
    )
  await clerk(key, `/users/${encodeURIComponent(userId)}/metadata`, {
    method: 'PATCH',
    body: JSON.stringify({
      public_metadata: { system_role: REEL_CAPTURE_ROLE },
    }),
  })
  console.log(
    `  [realtime] capture account tagged system_role=${REEL_CAPTURE_ROLE}`,
  )
}

/** The service account's Clerk user id, role-tagged (never logs secrets). */
export const resolveServiceUserId = async (): Promise<{
  key: string
  userId: string
}> => {
  const { key, userId } = await findServiceUser()
  await ensureCaptureRole(key, userId)
  return { key, userId }
}

const findServiceUser = async (): Promise<{
  key: string
  userId: string
}> => {
  const key = process.env.CLERK_SECRET_KEY?.trim()
  if (!key) throw new RealtimeUnavailableError('CLERK_SECRET_KEY not set')
  const explicit = process.env.REALTIME_CAPTURE_USER_ID?.trim()
  if (explicit) return { key, userId: explicit }
  if (!key.startsWith('sk_test_'))
    throw new RealtimeUnavailableError(
      'REALTIME_CAPTURE_USER_ID not set (required outside Clerk development instances)',
    )
  const found = await clerk<Array<{ id: string }>>(
    key,
    `/users?email_address=${encodeURIComponent(SERVICE_EMAIL)}`,
  )
  if (found[0]?.id) return { key, userId: found[0].id }
  const created = await clerk<{ id: string }>(key, '/users', {
    method: 'POST',
    body: JSON.stringify({
      email_address: [SERVICE_EMAIL],
      first_name: 'Reel',
      last_name: 'Capture',
      skip_password_requirement: true,
      public_metadata: { system_role: REEL_CAPTURE_ROLE },
    }),
  })
  console.log(`  [realtime] created service account ${SERVICE_EMAIL}`)
  return { key, userId: created.id }
}

const mintTicket = async (key: string, userId: string): Promise<string> => {
  const t = await clerk<{ token: string }>(key, '/sign_in_tokens', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, expires_in_seconds: 600 }),
  })
  return t.token
}

/**
 * In-page timing. Stored in sessionStorage so it survives a full
 * navigation to /generate/<id>; runs on rAF so "done" is the first painted
 * frame that shows the site.
 */
const TIMING_SCRIPT = `(() => {
  if (window.top !== window || window.__sfTimingInstalled) return;
  window.__sfTimingInstalled = true;
  const K = '__sfRealtime';
  const get = () => { try { return JSON.parse(sessionStorage.getItem(K) || '{}'); } catch { return {}; } };
  const set = (k, v) => { const o = get(); if (o[k] == null) { o[k] = v; sessionStorage.setItem(K, JSON.stringify(o)); } };
  const onPress = (e) => { if (e.target && e.target.closest && e.target.closest('#submit-btn')) set('click', Date.now()); };
  document.addEventListener('pointerdown', onPress, true);
  document.addEventListener('click', onPress, true);
  const tick = () => {
    const o = get();
    if (o.click && !o.done) {
      const onDash = /^\\/generate\\//.test(location.pathname);
      const dlg = [...document.querySelectorAll('[role=dialog], .paywall-dialog-content')]
        .find((d) => (d.checkVisibility ? d.checkVisibility({ checkOpacity: true }) : true) && (d.innerText || '').trim());
      const pay = dlg && /ship fast pro|upgrade to pro|unlimited generations|paywall/i.test(dlg.innerText + ' ' + dlg.className) ? dlg : null;
      if (pay && !onDash) set('paywall', Date.now());
      const pol = document.querySelector('#prompt-policy-block');
      if (pol && !pol.hidden) set('policy', Date.now());
      if (!onDash && dlg) set('dialog', Date.now());
      const loader = document.querySelector('div.fixed.inset-0.z-\\\\[200\\\\]');
      const wrap = document.getElementById('dashboard-wrap');
      const op = wrap ? +getComputedStyle(wrap).opacity : 0;
      let iframe = 0;
      for (const f of document.querySelectorAll('iframe')) {
        const r = f.getBoundingClientRect();
        iframe = Math.max(iframe, r.width * r.height);
      }
      if (onDash && !loader && op >= 0.99 && iframe > 0) set('done', Date.now());
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`

type Times = {
  click?: number
  done?: number
  paywall?: number
  policy?: number
  dialog?: number
}

const center = async (page: CdpTarget, selector: string) =>
  page
    .evaluate<{ x: number; y: number } | null>(
      `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null;
        const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
    )
    .catch(() => null)

/** Signs the service account in through a Clerk sign-in ticket. */
const signIn = async (page: CdpTarget, ticket: string): Promise<void> => {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const ready = await page
      .evaluate<boolean>(
        '!!(window.Clerk && window.Clerk.loaded && window.Clerk.client)',
      )
      .catch(() => false)
    if (ready) break
    await sleep(250)
  }
  // The ticket goes into the page only, never into logs.
  const r = await page.evaluate<string>(
    `(async () => { try {
        const si = await window.Clerk.client.signIn.create({ strategy: 'ticket', ticket: ${JSON.stringify(ticket)} });
        if (si.status !== 'complete') return 'status ' + si.status;
        await window.Clerk.setActive({ session: si.createdSessionId });
        return 'ok';
      } catch (e) { return 'err ' + ((e.errors && e.errors[0] && e.errors[0].code) || e.message); } })()`,
    true,
  )
  if (r !== 'ok')
    throw new RealtimeUnavailableError(`service sign-in failed: ${r}`)
}

export async function captureRealtimeBuild({
  appOrigin,
  prompt,
  outputSuffix = '',
  maxBuildSeconds,
}: {
  appOrigin: string
  prompt: string
  outputSuffix?: string
  /** Speed guard (flag videoFlywheel.realtimeMaxSeconds, default 12). */
  maxBuildSeconds?: number
}): Promise<RealtimeCapture> {
  const origin = appOrigin.replace(/\/+$/, '')
  const { key, userId } = await resolveServiceUserId()
  const ticket = await mintTicket(key, userId)

  const framesDir = path.join(PUBLIC_DIR, 'capture', `rt-frames${outputSuffix}`)
  await fs.mkdir(framesDir, { recursive: true })
  const browser = await CdpBrowser.open()
  let sessionId = ''
  const frames: Array<{ file: string; ts: number }> = []
  let times: Times = {}
  let typeStartMs = 0
  let promptPoint: { x: number; y: number } | null = null
  let clickPoint: { x: number; y: number } | null = null
  try {
    const page = await browser.newPage({ ...PHONE_VIEWPORT, mobile: true })
    await emulatePhone(page)
    await page.send('Page.enable')
    for (const source of [SESSION_MASK_SCRIPT, TIMING_SCRIPT])
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source })

    await page.navigate(`${origin}/`)
    await signIn(page, ticket)
    await page.navigate(`${origin}/`)
    await sleep(2500)
    const state = await page
      .evaluate<{ user: boolean; input: boolean }>(
        `({ user: !!document.querySelector('[data-testid=auth-user-button]'), input: !!document.querySelector('#prompt-input') })`,
      )
      .catch(() => ({ user: false, input: false }))
    if (!state.input) throw new RealtimeUnavailableError('prompt box not found')
    if (!state.user)
      throw new RealtimeUnavailableError('service account is not signed in')
    // Clear any timing left in this tab's session storage.
    await page
      .evaluate(`sessionStorage.removeItem('__sfRealtime')`)
      .catch(() => {})

    // ─── Live screencast (real timestamps) ───
    let shot = 0
    page.on('Page.screencastFrame', (params) => {
      const meta = params.metadata as { timestamp?: number } | undefined
      const data = params.data as string | undefined
      if (data && meta?.timestamp) {
        const file = `f_${String(shot++).padStart(6, '0')}.jpg`
        frames.push({ file, ts: meta.timestamp })
        void fs.writeFile(
          path.join(framesDir, file),
          Buffer.from(data, 'base64'),
        )
      }
      page
        .send('Page.screencastFrameAck', { sessionId: params.sessionId })
        .catch(() => {})
    })
    await page.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 88,
      maxWidth: Math.round(PHONE_VIEWPORT.width * PHONE_DSF),
      maxHeight: Math.round(PHONE_VIEWPORT.height * PHONE_DSF),
      everyNthFrame: 1,
    })
    await sleep(1200)

    // ─── Type the prompt (real input events) ───
    promptPoint = await center(page, '#prompt-input')
    if (!promptPoint) throw new RealtimeUnavailableError('prompt box not found')
    await touchTap(page, promptPoint.x, promptPoint.y)
    await sleep(350)
    typeStartMs = await page.evaluate<number>('Date.now()')
    for (const ch of prompt) {
      await page.send('Input.insertText', { text: ch })
      await sleep(55)
    }
    await sleep(700)
    const enabled = await page
      .evaluate<boolean>(`!document.querySelector('#submit-btn')?.disabled`)
      .catch(() => false)
    if (!enabled)
      throw new RealtimeUnavailableError('Generate button stayed disabled')

    // ─── Click Generate, wait for the site on screen ───
    clickPoint = await center(page, '#submit-btn')
    if (!clickPoint)
      throw new RealtimeUnavailableError('Generate button not found')
    await touchTap(page, clickPoint.x, clickPoint.y)
    console.log(`  [realtime] Generate tapped — "${prompt}"`)
    const deadline = Date.now() + BUILD_TIMEOUT_MS
    let dialogSeenAt = 0
    while (Date.now() < deadline) {
      await sleep(200)
      times =
        (await page
          .evaluate<Times>(
            `JSON.parse(sessionStorage.getItem('__sfRealtime') || '{}')`,
          )
          .catch(() => null)) ?? times
      if (times.dialog && !dialogSeenAt) dialogSeenAt = Date.now()
      if (times.paywall || (dialogSeenAt && Date.now() - dialogSeenAt > 6000)) {
        // Evidence for the log: what the blocking dialog says + a frame.
        const text = await page
          .evaluate<string>(
            `([...document.querySelectorAll('[role=dialog], .paywall-dialog-content')].find((d) => (d.checkVisibility ? d.checkVisibility({ checkOpacity: true }) : true) && (d.innerText || '').trim())?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160)`,
          )
          .catch(() => '')
        await fs
          .writeFile(
            path.join(PUBLIC_DIR, 'capture', `rt-blocked${outputSuffix}.jpg`),
            Buffer.from(
              (await page.send('Page.captureScreenshot', { format: 'jpeg' }))
                .data as string,
              'base64',
            ),
          )
          .catch(() => {})
        throw new RealtimeQuotaError(
          `${times.paywall ? 'paywall' : 'dialog'} blocked Generate — quota/upgrade, not bypassed (dialog: "${text}")`,
        )
      }
      if (times.policy)
        throw new RealtimeUnavailableError(
          'prompt blocked by the content policy',
        )
      if (!times.click && Date.now() > deadline - BUILD_TIMEOUT_MS + 8000)
        throw new RealtimeUnavailableError(
          'click on Generate was not registered',
        )
      if (times.done) break
    }
    if (!times.done || !times.click)
      throw new RealtimeUnavailableError(
        `site never came on screen within ${BUILD_TIMEOUT_MS / 1000}s`,
      )
    // Speed guard: decide on the raw page-clock measurement before any
    // stitching; a slow take is discarded, never rendered.
    const decision = realtimeTakeDecision(
      (times.done - times.click) / 1000,
      maxBuildSeconds,
    )
    if (!decision.publish)
      throw new RealtimeTooSlowError(decision.reason, decision.measuredSeconds)
    await sleep(POST_DONE_MS)
    await page.send('Page.stopScreencast').catch(() => {})
    await sleep(300)
    const pathname = await page.evaluate<string>('location.pathname')
    sessionId = /^\/generate\/([A-Za-z0-9_-]+)/.exec(pathname)?.[1] ?? ''
    if (!sessionId)
      throw new RealtimeUnavailableError('no session id after generation')
    await page.close()
  } catch (err) {
    await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})
    throw err
  } finally {
    await browser.close().catch(() => {})
  }

  // ─── Stitch with real frame durations (VFR → 30fps CFR) ───
  if (frames.length < 10)
    throw new RealtimeUnavailableError(
      `screencast produced ${frames.length} frames`,
    )
  await sleep(300) // pending frame writes
  const t0 = frames[0]!.ts
  const list = frames
    .map((f, i) => {
      const next = frames[i + 1]?.ts ?? f.ts + 0.1
      return `file '${path.join(framesDir, f.file)}'\nduration ${(next - f.ts).toFixed(4)}`
    })
    .join('\n')
  const listPath = path.join(framesDir, 'list.txt')
  await fs.writeFile(
    listPath,
    `${list}\nfile '${path.join(framesDir, frames.at(-1)!.file)}'\n`,
  )
  const buildVideoRel = `capture/realtime-build${outputSuffix}.mp4`
  const buildVideoPath = path.join(PUBLIC_DIR, buildVideoRel)
  const { execFileSync } = await import('node:child_process')
  const { requireFfmpeg, stagedRuntimeEnv } = await import('../src/ffmpeg.ts')
  const { ffmpeg } = requireFfmpeg()
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-vf',
      'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      buildVideoPath,
    ],
    { stdio: 'pipe', env: stagedRuntimeEnv() },
  )
  await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})

  const timeline: RealtimeCaptureTimeline = {
    typeStart: Math.max(0, typeStartMs / 1000 - t0),
    click: times.click! / 1000 - t0,
    done: times.done! / 1000 - t0,
    duration: frames.at(-1)!.ts + 0.1 - t0,
  }
  const buildSeconds = measuredBuildSeconds(timeline)
  console.log(
    `  ✓ ${buildVideoRel}: ${frames.length} frames, click ${timeline.click.toFixed(2)}s → on screen ${timeline.done.toFixed(2)}s = ${buildSeconds}s measured`,
  )

  // ─── Tap-through of the finished site (ends back on its hero) ───
  const result = await captureTapThrough(
    `${origin}/api/sessions/${sessionId}/preview-raw`,
    { outputSuffix: `-rt${outputSuffix}`, returnToTop: true },
  )

  return {
    prompt,
    sessionId,
    buildVideoRel,
    buildVideoPath,
    timeline,
    buildSeconds,
    viewport: { ...PHONE_VIEWPORT },
    ...(promptPoint ? { promptPoint } : {}),
    ...(clickPoint ? { clickPoint } : {}),
    result,
  }
}

// CLI: tsx scripts/capture-realtime-build.ts <appOrigin> "<prompt>" [suffix]
if (process.argv[1]?.includes('capture-realtime-build')) {
  const [origin, prompt, suffix] = process.argv.slice(2)
  if (!origin || !prompt) {
    console.error(
      'Usage: capture-realtime-build.ts <appOrigin> "<prompt>" [suffix]',
    )
    process.exit(1)
  }
  captureRealtimeBuild({
    appOrigin: origin,
    prompt,
    outputSuffix: suffix ?? '-cli',
  })
    .then((r) => {
      console.log(
        JSON.stringify(
          { ...r, result: { ...r.result, stops: r.result.stops.length } },
          null,
          2,
        ),
      )
      process.exit(0)
    })
    .catch((e) => {
      console.error(
        `${e?.constructor?.name ?? 'Error'}: ${e instanceof Error ? e.message : e}`,
      )
      process.exit(e instanceof RealtimeQuotaError ? 3 : 1)
    })
}
