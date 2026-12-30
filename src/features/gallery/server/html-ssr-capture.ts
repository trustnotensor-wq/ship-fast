/**
 * Gallery thumbnail capture via Browserless + HTML rendering.
 *
 * The previous path used `agent-browser` CLI to spawn Chrome processes and
 * loaded compilers from CDNs inside the headless browser — slow (15-30s cold
 * start), fragile (CDN dependencies, sequential CLI calls), and unreliable
 * (~50% failure rate).
 *
 * The new path:
 * 1. Fetches the raw HTML source from Convex
 * 2. Applies edits, translations, logo, and theme via `prepareSessionRender`
 * 3. Builds a complete HTML document with `buildHtmlAppHtml`
 * 4. POSTs the HTML to Browserless, which renders it in a warm Chrome
 *    instance and returns a PNG screenshot
 *
 * This is ~5-10x faster (warm browser pool, no CLI spawning, no client-side
 * compile) and far more reliable.
 */

import type { ConvexHttpClient } from 'convex/browser'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import {
  buildHtmlAppHtml,
  resolveFormatContract,
  rewriteTailwindCdn,
  SELF_HOSTED_TAILWIND_PATH,
} from '@/shared/html-shell'
import {
  prepareSessionRender,
  type SessionEdit,
} from '@/shared/prepare-session-render'
import type { CachedSourceTranslation } from '../../../../convex/lib/session/session_translation_cache_helpers'
import type { BrandLogoSelection } from '@/features/exports/services/stable-artifact-contract'
import { createLogger } from '@/lib/logger'
import {
  JUDGE_FRAME_HEIGHT,
  JUDGE_FRAME_WIDTH,
  JUDGE_MAX_FRAMES,
  splitJudgeFrames,
} from '@/features/generation/server/judge-frames'
import {
  buildCaptureSettleFunction,
  captureSettleBudgetMs,
} from '@ship-fast/engine/capture-settle.ts'
import {
  fetchWithBrowserlessFailover,
  isBrowserlessConfigured,
} from '@ship-fast/engine/browserless-failover.ts'

const logger = createLogger('gallery.preview.capture')

/** One viewport for every capture: the judge frames and the thumbnail are cut from the same shot. */
/** Gallery cards render ≤ 400 CSS px wide; 800 px covers 2× screens. */
const THUMBNAIL_WIDTH = 800
const THUMBNAIL_JPEG_QUALITY = 82
const captureViewport = {
  height: JUDGE_FRAME_HEIGHT,
  width: JUDGE_FRAME_WIDTH,
} as const
const settleOptions = {
  revealBelowFold: true,
  revealDepthPx: JUDGE_FRAME_HEIGHT * JUDGE_MAX_FRAMES,
} as const
const settleExpression = `(${buildCaptureSettleFunction(settleOptions)})()`
/** The predicate always resolves within its budget; the margin covers a slow page. */
const settleTimeoutMs = captureSettleBudgetMs(settleOptions) + 4_000
/** Page load + settle + screenshot + transfer, primary and fallback share it. */
const captureTimeoutMs = settleTimeoutMs + 20_000

type HtmlSourceResult = {
  htmlSource: string
  siteSpecJson: string | null
  compositionSpecJson: string | null
  themeOverride: string | null
  themeMode: 'light' | 'dark' | null
  selectedBrandLogo: BrandLogoSelection | null
  edits: unknown[]
  translations: unknown[]
  prompt: string
}

/**
 * Fetch HTML source + site spec + theme data + edits + translations + logo
 * from Convex for a session. Returns raw data — preparation happens via
 * `prepareSessionRender` in the caller.
 */
const fetchHtmlSource = async (
  sessionId: string,
  client?: Pick<ConvexHttpClient, 'query'>,
): Promise<HtmlSourceResult | null> => {
  const { createRuntimeConvexHttpClient } =
    await import('@/shared/convex/http-client')
  const convexClient = client ?? createRuntimeConvexHttpClient(10_000)
  const result = await convexClient.query(
    api.sessions.getHtmlSourceForGallery,
    { sessionId: sessionId as Id<'sessions'> },
  )
  if (!result || !result.htmlSource.trim()) return null
  return {
    htmlSource: result.htmlSource,
    siteSpecJson: result.siteSpecJson,
    compositionSpecJson: result.compositionSpecJson ?? null,
    themeOverride: result.themeOverride ?? null,
    themeMode: result.themeMode ?? null,
    selectedBrandLogo: (result.selectedBrandLogo as BrandLogoSelection) ?? null,
    edits: (result.edits as unknown[]) ?? [],
    translations: (result.translations as unknown[]) ?? [],
    prompt: result.prompt ?? '',
  }
}

/** Ship Fast server base URL for rewriting relative /api/ image URLs. */
const SHIP_FAST_BASE_URL =
  process.env.VITE_PUBLIC_URL ||
  process.env.PUBLIC_URL ||
  process.env.SHIP_FAST_URL ||
  'https://ship-fast.ai'

/**
 * Puppeteer code run by Browserless `/function`. The `/screenshot` REST
 * endpoint ignores `waitForFunction` (measured 2026-11-03: a page that
 * swapped LOADING → READY after 3 s was shot at 0.9 s, both as a function
 * and as an expression), so the only thing between the shutter and the
 * site's loader was a fixed delay. Driving Puppeteer directly makes the
 * settle predicate an actual gate.
 */
const BROWSERLESS_SETTLED_CAPTURE = `
export default async ({ page, context }) => {
  const { html, width, height, maxHeight, thumbWidth, thumbQuality, settleExpression, settleTimeoutMs } = context
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 20000 })
  let settled = true
  try {
    await page.waitForFunction(settleExpression, { timeout: settleTimeoutMs, polling: 100 })
  } catch (error) {
    settled = false
  }
  const report = await page.evaluate(() => window.__sfSettleReport || null).catch(() => null)
  const pageHeight = await page.evaluate(() => {
    window.scrollTo(0, 0)
    return Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const shotHeight = Math.max(height, Math.min(pageHeight, maxHeight))
  const png = await page.screenshot({
    type: 'png',
    encoding: 'base64',
    clip: { x: 0, y: 0, width, height: shotHeight },
    captureBeyondViewport: true,
  })
  // The thumbnail: the same first screen of the same settled page, rendered at thumbnail width.
  const thumb = await page.screenshot({
    type: 'jpeg',
    quality: thumbQuality,
    encoding: 'base64',
    clip: { x: 0, y: 0, width, height, scale: thumbWidth / width },
  })
  return { data: { png, thumb, settled, report, pageHeight }, type: 'application/json' }
}
`

type SettledCapturePayload = {
  png: string
  thumb: string
  settled: boolean
  report: { ms: number; forcedLoaders: number; late: boolean } | null
  pageHeight: number
}

/**
 * Render HTML in Browserless and return a PNG of the top of the page (up to
 * the judge's three screens) once the page has SETTLED: the loading overlay
 * gone (removed if it never leaves), fonts and first-screen photos loaded,
 * the page quiet for a beat, then walked so scroll-reveal sections are
 * painted (`@ship-fast/engine/capture-settle.ts`).
 */
const screenshotWithBrowserless = async (
  html: string,
): Promise<{ png: Uint8Array; thumbnail: Uint8Array } | null> => {
  if (!isBrowserlessConfigured()) return null

  const requestBody = JSON.stringify({
    code: BROWSERLESS_SETTLED_CAPTURE,
    context: {
      html,
      width: captureViewport.width,
      height: captureViewport.height,
      maxHeight: JUDGE_FRAME_HEIGHT * JUDGE_MAX_FRAMES,
      thumbWidth: THUMBNAIL_WIDTH,
      thumbQuality: THUMBNAIL_JPEG_QUALITY,
      settleExpression,
      settleTimeoutMs,
    },
  })

  try {
    const { response, servedBy } = await fetchWithBrowserlessFailover(
      'function',
      {
        body: requestBody,
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
        signal: AbortSignal.timeout(captureTimeoutMs),
      },
    )

    if (servedBy === 'fallback') {
      logger.warn('browserless capture served by fallback', {
        primary: process.env.BROWSERLESS_HOST,
        fallback: process.env.BROWSERLESS_FALLBACK_HOST,
      })
    }

    if (!response.ok) {
      logger.warn('browserless capture non-ok', {
        status: response.status,
        body: (await response.text().catch(() => '')).slice(0, 300),
      })
      return null
    }

    const payload = (await response.json()) as
      | SettledCapturePayload
      | { data?: SettledCapturePayload }
    const remote = 'png' in payload ? payload : payload.data
    if (!remote?.png || !remote.thumb) {
      logger.warn('browserless capture empty payload')
      return null
    }
    logger.info('browserless capture settled', {
      settled: remote.settled,
      settleMs: remote.report?.ms,
      forcedLoaders: remote.report?.forcedLoaders,
      late: remote.report?.late,
      pageHeight: remote.pageHeight,
    })
    return {
      png: new Uint8Array(Buffer.from(remote.png, 'base64')),
      thumbnail: new Uint8Array(Buffer.from(remote.thumb, 'base64')),
    }
  } catch (error) {
    logger.warn('browserless capture failed', {
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

/** Detect if the source is a full HTML document.
 *  For sessions that store complete HTML pages,
 *  they are sent directly to Browserless without compilation.
 *  these need to be sent directly to Browserless without compilation. */
export const isFullHtmlDocument = (source: string): boolean => {
  const trimmed = source.trim().toLowerCase()
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    (source.includes('<html') &&
      source.includes('<head') &&
      source.includes('<body'))
  )
}

/** Wrap a full HTML document with Tailwind + theme for Browserless rendering.
 *  The HTML doc already has its own structure — we just inject Tailwind
 *  (if not already present) and theme CSS vars into the `<head>`. */
export const wrapHtmlDocument = (
  html: string,
  themeStyles: unknown,
  isDark: boolean,
  assetBaseUrl?: string,
): string => {
  // Rewrite relative image URLs to absolute
  const processed = assetBaseUrl
    ? html
        .replace(/src="\/api\//g, `src="${assetBaseUrl}/api/`)
        .replace(/src='\/api\//g, `src='${assetBaseUrl}/api/`)
    : html

  // If the HTML already includes Tailwind, don't inject it again
  const hasTailwind =
    processed.includes('tailwindcss.com') ||
    processed.includes('@tailwindcss/browser') ||
    processed.includes('cdn.tailwindcss') ||
    processed.includes('tailwind-browser')

  // Build theme CSS vars to inject
  const themeStyleTag = themeStyles
    ? `<style>:root { ${Object.entries(themeStyles as Record<string, string>)
        .filter(([, v]) => v != null)
        .map(([k, v]) => `--${k}: ${v};`)
        .join(' ')} }</style>`
    : ''

  const tailwindTag = hasTailwind
    ? ''
    : `<script src="${assetBaseUrl ? `${assetBaseUrl.replace(/\/$/, '')}${SELF_HOSTED_TAILWIND_PATH}` : SELF_HOSTED_TAILWIND_PATH}"></script>`
  const darkClass = isDark ? ' dark' : ''

  // Rewrite any CDN references to the self-hosted asset
  const selfHostedUrl = assetBaseUrl
    ? `${assetBaseUrl.replace(/\/$/, '')}${SELF_HOSTED_TAILWIND_PATH}`
    : SELF_HOSTED_TAILWIND_PATH

  // Inject into <head> (or after <html> if no <head>)
  if (processed.includes('<head>')) {
    return rewriteTailwindCdn(
      processed
        .replace('<html', `<html class="${darkClass.trim()}"`)
        .replace('<head>', `<head>\n${tailwindTag}\n${themeStyleTag}`),
      selfHostedUrl,
    )
  }
  if (processed.includes('<html')) {
    return rewriteTailwindCdn(
      processed
        .replace('<html', `<html class="${darkClass.trim()}"`)
        .replace(
          '<html',
          `<html>\n<head>${tailwindTag}\n${themeStyleTag}</head>\n<html`,
        ),
      selfHostedUrl,
    )
  }
  // Fallback: prepend a head
  return rewriteTailwindCdn(
    `<!DOCTYPE html><html class="${darkClass.trim()}"><head>${tailwindTag}\n${themeStyleTag}</head><body>${processed}</body></html>`,
    selfHostedUrl,
  )
}

/**
 * Build the document a capture renders: the session's HTML with edits,
 * translations, logo and theme baked in — the same shell the dashboard
 * preview uses.
 */
const buildCaptureHtml = (source: HtmlSourceResult): string => {
  // Prepare the session render data — ONE function bakes edits,
  // translations, logo, and theme into the source.
  const prepared = prepareSessionRender({
    htmlSource: source.htmlSource,
    edits: source.edits as SessionEdit[] | undefined,
    translations: source.translations as CachedSourceTranslation[] | undefined,
    selectedBrandLogo: source.selectedBrandLogo,
    themeOverride: source.themeOverride,
    siteSpecJson: source.siteSpecJson,
    isDark: source.themeMode !== 'light',
    prompt: source.prompt,
  })

  return buildHtmlAppHtml({
    source: prepared.htmlSource,
    themeStyles: prepared.themeStyles,
    isDark: prepared.isDark,
    assetBaseUrl: SHIP_FAST_BASE_URL,
    includeThemeListener: false,
    formatContract: resolveFormatContract(source.compositionSpecJson),
    title: prepared.projectName,
  })
}

export type SiteScreens = {
  /** 800×500 JPEG of the first screen: gallery card, Slack image, stored preview image. */
  thumbnail: Uint8Array
  /** Up to three 1280×800 screens of the page, top first: the vision judge. */
  frames: Uint8Array[]
}

/**
 * The ONE capture of a generated site. A single settled page (1280px wide)
 * gives the judge's screens (PNG, up to three 1280×800) and, from the same
 * page at the same moment, the 800×500 JPEG thumbnail — so Slack, the gallery
 * and the judge always look at the same picture. Returns null on any failure.
 */
export async function captureSiteScreens(
  sessionId: string,
  options?: { client?: Pick<ConvexHttpClient, 'query'> },
): Promise<SiteScreens | null> {
  const source = await fetchHtmlSource(sessionId, options?.client)
  if (!source) {
    logger.warn('no html source for session', { sessionId })
    return null
  }
  return await captureHtmlScreens(buildCaptureHtml(source), sessionId)
}

/** Settled capture of an already-built document, cut into thumbnail + judge screens. */
export async function captureHtmlScreens(
  html: string,
  sessionId?: string,
): Promise<SiteScreens | null> {
  const shot = await screenshotWithBrowserless(html)
  if (!shot) return null
  try {
    const frames = splitJudgeFrames(shot.png)
    if (frames.length === 0) return null
    return { thumbnail: shot.thumbnail, frames }
  } catch (error) {
    logger.warn('site screens split failed', {
      sessionId,
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}
