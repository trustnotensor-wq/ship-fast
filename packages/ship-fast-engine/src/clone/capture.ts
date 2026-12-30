import type { CapturedPage } from './types.ts'
import { assertPublicUrl } from './security.ts'
import { normalizeUrl } from './crawler.ts'
import {
  fetchWithBrowserlessFailover,
  isBrowserlessConfigured,
} from '../browserless-failover.ts'

// Clone capture runs against the shared Browserless fleet. Keeping Chrome out of
// the web-app image makes deployments independent of local browser binaries.

export interface CapturedPageWithShots extends CapturedPage {
  sectionScreenshots?: Map<string, string>
}

const STYLE_PROPS = [
  'color',
  'backgroundColor',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'lineHeight',
  'letterSpacing',
  'padding',
  'margin',
  'borderWidth',
  'borderStyle',
  'borderColor',
  'borderRadius',
  'display',
  'flexDirection',
  'flexWrap',
  'justifyContent',
  'alignItems',
  'gap',
  'textAlign',
  'boxShadow',
  'width',
  'height',
] as const

const LAYOUT_SELECTOR =
  "header, nav, main, section, article, aside, footer, div[class*='hero'], div[class*='feature'], div[class*='pricing']"
const CAPTURE_TIMEOUT_MS = 45_000
const AUTO_SCROLL_MAX_STEPS = 60
const AUTO_SCROLL_BUDGET_MS = 12_000

type BoundingBox = { x: number; y: number; width: number; height: number }

type BrowserlessCapture = {
  assetUrls: string[]
  bboxes: Array<[string, BoundingBox]>
  bodyStyles: Record<string, string>
  computedStyles: Array<[string, Record<string, string>]>
  finalUrl: string
  html: string
  screenshot: string | null
}

export interface CapturePageOptions {
  signal?: AbortSignal
  captureSectionShots?: boolean
}

const CLONE_CAPTURE_FUNCTION = `
export default async ({ page, context }) => {
  const styleProps = context.styleProps
  const layoutSelector = context.layoutSelector
  await page.setViewport({ width: 1280, height: 1024 })
  await page.goto(context.url, { waitUntil: 'networkidle2', timeout: context.timeoutMs })
  await page.evaluate(async ({ maxSteps, budgetMs }) => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8))
    const startedAt = Date.now()
    let total = 0
    let steps = 0
    while (steps < maxSteps && Date.now() - startedAt < budgetMs) {
      const before = window.scrollY
      window.scrollBy(0, step)
      total += step
      steps += 1
      await new Promise((resolve) => setTimeout(resolve, 100))
      if (window.scrollY === before || total >= document.body.scrollHeight + window.innerHeight) break
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
    window.scrollTo(0, 0)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }, { maxSteps: context.maxScrollSteps, budgetMs: context.scrollBudgetMs })
  await page.evaluate(() => {
    const minify = (css) => css.replace(/\\/\\*[\\s\\S]*?\\*\\//g, '').replace(/\\s+/g, ' ').replace(/\\s*([{}:;,>~+])\\s*/g, '$1').trim()
    const blocks = []
    for (const sheet of Array.from(document.styleSheets)) {
      const owner = sheet.ownerNode
      if (!owner || owner.tagName !== 'LINK') continue
      try {
        const text = Array.from(sheet.cssRules).map((rule) => rule.cssText).join('')
        const min = minify(text)
        if (min.length > 0) blocks.push(min)
      } catch {}
    }
    if (blocks.length > 0) {
      const style = document.createElement('style')
      style.setAttribute('data-clone-inlined-css', '')
      style.textContent = blocks.join('')
      document.head.appendChild(style)
    }
  })
  const data = await page.evaluate(({ props, selector }) => {
    const propertyName = (prop) => prop.replace(/[A-Z]/g, (match) => '-' + match.toLowerCase())
    const elementId = (element, index) => {
      const base = element.id ? '#' + element.id : (element.className ? '.' + element.className.split(' ')[0] : element.tagName.toLowerCase())
      return base + '@' + index
    }
    const stylesFor = (element) => Object.fromEntries(props.map((prop) => {
      const name = propertyName(prop)
      return [name, window.getComputedStyle(element).getPropertyValue(name)]
    }))
    const computedStyles = Array.from(document.querySelectorAll(selector)).slice(0, 50).map((element, index) => [elementId(element, index), stylesFor(element)])
    const bboxes = Array.from(document.querySelectorAll('section, header, nav, footer, main, aside')).map((element, index) => {
      const rect = element.getBoundingClientRect()
      return [elementId(element, index), { x: rect.x, y: rect.y, width: rect.width, height: rect.height }]
    })
    const assetUrls = new Set()
    document.querySelectorAll('img[src]').forEach((image) => {
      if (image.src.startsWith('http')) assetUrls.add(image.src)
    })
    document.querySelectorAll('*').forEach((element) => {
      const match = window.getComputedStyle(element).backgroundImage.match(/url\\(['"]?([^'")]+)['"]?\\)/)
      if (match && match[1].startsWith('http')) assetUrls.add(match[1])
    })
    return {
      assetUrls: Array.from(assetUrls), bboxes, bodyStyles: stylesFor(document.body),
      computedStyles, finalUrl: window.location.href, html: document.documentElement.outerHTML,
    }
  }, { props: styleProps, selector: layoutSelector })
  const screenshot = await page.screenshot({ encoding: 'base64', fullPage: true, type: 'png' })
  return { data: { ...data, screenshot }, type: 'application/json' }
}
`

const captureViaBrowserless = async (
  url: string,
  signal?: AbortSignal,
): Promise<BrowserlessCapture | null> => {
  if (!isBrowserlessConfigured()) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CAPTURE_TIMEOUT_MS)
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    const { response } = await fetchWithBrowserlessFailover('function', {
      body: JSON.stringify({
        code: CLONE_CAPTURE_FUNCTION,
        context: {
          layoutSelector: LAYOUT_SELECTOR,
          maxScrollSteps: AUTO_SCROLL_MAX_STEPS,
          scrollBudgetMs: AUTO_SCROLL_BUDGET_MS,
          styleProps: STYLE_PROPS,
          timeoutMs: CAPTURE_TIMEOUT_MS,
          url,
        },
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: controller.signal,
    })
    if (!response.ok) return null
    const payload = (await response.json()) as
      | BrowserlessCapture
      | { data?: BrowserlessCapture }
    if (payload && typeof payload === 'object' && 'data' in payload) {
      return payload.data ?? null
    }
    return payload as BrowserlessCapture
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export const capturePage = async (
  url: string,
  options: CapturePageOptions = {},
): Promise<CapturedPageWithShots | null> => {
  if (options.signal?.aborted) return null
  try {
    await assertPublicUrl(url)
    const data = await captureViaBrowserless(url, options.signal)
    if (!data || options.signal?.aborted) return null
    const finalUrl = data.finalUrl || url
    await assertPublicUrl(finalUrl)
    return {
      assetUrls: data.assetUrls,
      bboxes: new Map(data.bboxes),
      computedStyles: new Map([
        ...data.computedStyles,
        ['body', data.bodyStyles],
      ]),
      html: data.html,
      normalizedUrl: normalizeUrl(finalUrl),
      screenshot: data.screenshot
        ? Buffer.from(data.screenshot, 'base64')
        : Buffer.alloc(0),
      sectionScreenshots: options.captureSectionShots ? new Map() : undefined,
      url: finalUrl,
    }
  } catch (error) {
    console.error(`Failed to capture page ${url}:`, error)
    return null
  }
}

export const capturePages = async (
  urls: string[],
  concurrency = 4,
  signal?: AbortSignal,
  captureSectionShots = true,
): Promise<Map<string, CapturedPageWithShots>> => {
  const results = new Map<string, CapturedPageWithShots>()
  const queue = [...urls]
  const workers = Array.from(
    { length: Math.min(concurrency, queue.length) },
    async () => {
      while (!signal?.aborted) {
        const url = queue.shift()
        if (!url) return
        const captured = await capturePage(url, { captureSectionShots, signal })
        if (captured) results.set(captured.normalizedUrl, captured)
      }
    },
  )
  await Promise.all(workers)
  return results
}
