import { assertPublicUrl, assertPublicUrlPreflight } from '../clone/security.ts'
import {
  fetchWithBrowserlessFailover,
  isBrowserlessConfigured,
} from '../browserless-failover.ts'

const MAX_REFERENCE_URL_LENGTH = 2_048
const CAPTURE_TIMEOUT_MS = 12_000

export type MoodboardProfile = {
  tone: 'calm-minimal' | 'editorial' | 'playful' | 'bold' | 'premium'
  colorTreatment: 'neutral' | 'warm' | 'cool' | 'muted' | 'high-contrast'
  typography:
    | 'clean-sans'
    | 'editorial-serif'
    | 'expressive-display'
    | 'technical-mono'
    | 'mixed'
  density: 'compact' | 'balanced' | 'airy'
  imagery:
    | 'photographic'
    | 'illustrated'
    | 'abstract-textural'
    | 'product-interface'
    | 'none'
}

export type MoodboardMetrics = {
  bodyHeight: number
  cardCount: number
  colorCount: number
  contrastRatio: number
  elementCount: number
  fontFamilies: string[]
  fontFamilyCount: number
  imageCount: number
  monoRatio: number
  roundedRatio: number
  serifRatio: number
  sectionCount: number
  textDensity: number
}

export type ExtractedMoodboardStyleBrief = {
  extractorVersion: 1
  finalUrl: string
  metrics: MoodboardMetrics
  profile: MoodboardProfile
  sourceUrl: string
}

export const validateMoodboardReferenceUrl = (value: string): string => {
  const url = value.trim()
  if (!url || url.length > MAX_REFERENCE_URL_LENGTH) {
    throw new Error('Moodboard URL must be between 1 and 2048 characters.')
  }
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Moodboard URL must be a valid HTTPS URL.')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    throw new Error(
      'Moodboard URL must be a public HTTPS URL without credentials.',
    )
  }
  const normalized = parsed.toString()
  assertPublicUrlPreflight(normalized)
  return normalized
}

const classifyColorTreatment = (
  metrics: MoodboardMetrics,
): MoodboardProfile['colorTreatment'] =>
  metrics.contrastRatio >= 0.72
    ? 'high-contrast'
    : metrics.colorCount <= 2
      ? 'neutral'
      : metrics.colorCount >= 8
        ? 'muted'
        : 'cool'

const classifyTone = (metrics: MoodboardMetrics): MoodboardProfile['tone'] =>
  metrics.sectionCount >= 8 && metrics.serifRatio >= 0.45
    ? 'editorial'
    : metrics.contrastRatio >= 0.72 && metrics.textDensity >= 0.55
      ? 'bold'
      : metrics.roundedRatio >= 0.55 && metrics.colorCount >= 5
        ? 'playful'
        : metrics.textDensity <= 0.28 && metrics.sectionCount <= 4
          ? 'calm-minimal'
          : 'premium'

const classifyTypography = (
  metrics: MoodboardMetrics,
): MoodboardProfile['typography'] =>
  metrics.monoRatio >= 0.45
    ? 'technical-mono'
    : metrics.serifRatio >= 0.6
      ? 'editorial-serif'
      : metrics.fontFamilyCount >= 3
        ? 'mixed'
        : metrics.fontFamilyCount >= 2 && metrics.serifRatio >= 0.2
          ? 'expressive-display'
          : 'clean-sans'

const classifyDensity = (
  metrics: MoodboardMetrics,
): MoodboardProfile['density'] =>
  metrics.elementCount >= 220 || metrics.textDensity >= 0.7
    ? 'compact'
    : metrics.elementCount <= 70 && metrics.sectionCount <= 4
      ? 'airy'
      : 'balanced'

const classifyImagery = (
  metrics: MoodboardMetrics,
): MoodboardProfile['imagery'] =>
  metrics.imageCount === 0
    ? 'none'
    : metrics.imageCount >= 8
      ? 'photographic'
      : metrics.cardCount >= 8 && metrics.imageCount <= 3
        ? 'product-interface'
        : 'abstract-textural'

/** Pure, deterministic mapper; intentionally no model or screenshot dependency. */
export const mapMetricsToMoodboardProfile = (
  metrics: MoodboardMetrics,
): MoodboardProfile => ({
  tone: classifyTone(metrics),
  colorTreatment: classifyColorTreatment(metrics),
  typography: classifyTypography(metrics),
  density: classifyDensity(metrics),
  imagery: classifyImagery(metrics),
})

const MOODBOARD_CAPTURE_FUNCTION = `
export default async ({ page, context }) => {
  const isBlocked = (raw) => {
    try {
      const url = new URL(raw)
      const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, '')
      if (url.protocol !== 'https:' || url.username || url.password) return true
      // The server DNS-validated context.sourceHostname before this browser
      // starts. Cross-host redirects cannot be DNS-validated from page JS, so
      // reject them instead of following a potentially private destination.
      if (host !== context.sourceHostname) return true
      if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal') return true
      if (/^\\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true
      if (/^(0|10|127)\\.|^169\\.254\\.|^192\\.168\\.|^172\\.(1[6-9]|2\\d|3[01])\\./.test(host)) return true
      if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || /^fe[89ab]/.test(host)) return true
      return false
    } catch { return true }
  }
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const resourceType = request.resourceType()
    if (resourceType === 'document' || resourceType === 'stylesheet' || resourceType === 'font') {
      if (isBlocked(request.url())) return request.abort('blockedbyclient')
      return request.continue()
    }
    return request.abort('blockedbyclient')
  })
  await page.setViewport({ width: 1280, height: 900 })
  await page.goto(context.url, { waitUntil: 'domcontentloaded', timeout: context.timeoutMs })
  await new Promise((resolve) => setTimeout(resolve, 350))
  const data = await page.evaluate(() => {
    const visible = (el) => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 && rect.height > 1
    }
    const hex = (value) => value.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/)?.slice(1, 4).map(Number)
    const luminance = (rgb) => rgb ? rgb.map((v) => { const x = v / 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4) }).reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0) : null
    const elements = Array.from(document.querySelectorAll('body *')).filter(visible).slice(0, 600)
    const colors = new Set()
    const fonts = new Map()
    let serif = 0, mono = 0, rounded = 0, textChars = 0, contrastSamples = 0, contrastTotal = 0
    for (const el of elements) {
      const style = getComputedStyle(el)
      const family = style.fontFamily.toLowerCase()
      fonts.set(family, (fonts.get(family) || 0) + 1)
      if (/(serif|georgia|times|garamond|baskerville)/.test(family) && !/(sans-serif)/.test(family)) serif++
      if (/(mono|courier|consolas|menlo)/.test(family)) mono++
      if (parseFloat(style.borderRadius) >= 12) rounded++
      for (const color of [style.color, style.backgroundColor]) if (color && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') colors.add(color)
      const fg = luminance(hex(style.color)); const bg = luminance(hex(style.backgroundColor))
      if (fg !== null && bg !== null) { contrastTotal += (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05); contrastSamples++ }
      textChars += (el.textContent || '').trim().length
    }
    const topFonts = [...fonts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name]) => name)
    const sections = document.querySelectorAll('header, nav, main, section, article, footer, aside').length
    const cards = document.querySelectorAll('[class*="card" i], [class*="tile" i], [class*="panel" i]').length
    return {
      finalUrl: location.href,
      metrics: {
        bodyHeight: Math.round(document.body.scrollHeight), cardCount: cards, colorCount: Math.min(colors.size, 16),
        contrastRatio: contrastSamples ? Math.min(1, (contrastTotal / contrastSamples) / 7) : 0,
        elementCount: elements.length, fontFamilies: topFonts, fontFamilyCount: topFonts.length,
        imageCount: document.querySelectorAll('img, picture, svg').length, monoRatio: elements.length ? mono / elements.length : 0,
        roundedRatio: elements.length ? rounded / elements.length : 0, serifRatio: elements.length ? serif / elements.length : 0,
        sectionCount: sections, textDensity: Math.min(1, textChars / Math.max(1, document.body.scrollHeight * 2)),
      },
    }
  })
  return { data, type: 'application/json' }
}
`

type BrowserlessPayload = {
  data?: { finalUrl: string; metrics: MoodboardMetrics }
  finalUrl?: string
  metrics?: MoodboardMetrics
}

export const extractMoodboardStyleBrief = async (
  rawUrl: string,
  signal?: AbortSignal,
): Promise<ExtractedMoodboardStyleBrief> => {
  const sourceUrl = validateMoodboardReferenceUrl(rawUrl)
  await assertPublicUrl(sourceUrl)
  if (!isBrowserlessConfigured())
    throw new Error('Moodboard capture is unavailable.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CAPTURE_TIMEOUT_MS)
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const { response } = await fetchWithBrowserlessFailover('function', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        code: MOODBOARD_CAPTURE_FUNCTION,
        context: {
          url: sourceUrl,
          sourceHostname: new URL(sourceUrl).hostname
            .toLowerCase()
            .replace(/^\[|\]$/g, ''),
          timeoutMs: CAPTURE_TIMEOUT_MS,
        },
      }),
    })
    if (!response.ok) throw new Error('Moodboard capture failed.')
    const payload = (await response.json()) as BrowserlessPayload
    const data = payload.data ?? payload
    if (!data.finalUrl || !data.metrics)
      throw new Error('Moodboard capture returned invalid data.')
    const finalUrl = validateMoodboardReferenceUrl(data.finalUrl)
    await assertPublicUrl(finalUrl)
    return {
      extractorVersion: 1,
      sourceUrl,
      finalUrl,
      metrics: data.metrics,
      profile: mapMetricsToMoodboardProfile(data.metrics),
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}
