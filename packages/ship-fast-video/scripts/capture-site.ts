/**
 * Capture real screenshots of a website for the GenerationShowcase video.
 *
 * Uses Playwright to:
 * 1. Open a real URL
 * 2. Capture a full-page screenshot
 * 3. Capture viewport screenshots at hero, mid-page, and bottom scroll positions
 * 4. Extract the page title and meta description
 *
 * Output: PNG files in packages/ship-fast-video/public/capture/
 */
import { openBrowser } from './browser'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'

const OUT_DIR = path.resolve(import.meta.dirname, '..', 'public', 'capture')

const VIEWPORT = { width: 1440, height: 900 }

type CaptureResult = {
  title: string
  description: string
  url: string
  screenshots: {
    hero: string // top of page
    mid: string // middle scroll
    bottom: string // bottom of page
    full: string // full page (capped)
  }
  pageHeight: number
}

export async function captureSite(url: string): Promise<CaptureResult> {
  const browser = await openBrowser()
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()

  console.log(`📸 Capturing ${url}...`)
  await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 })
  await page.waitForTimeout(2000)

  // Extract metadata
  const title = await page.title()
  const description =
    (await page
      .locator('meta[name="description"]')
      .getAttribute('content')
      .catch(() => '')) ?? ''
  const pageHeight = await page.evaluate(() => document.body.scrollHeight)

  await fs.mkdir(OUT_DIR, { recursive: true })

  // Hero screenshot (top of page, viewport-sized)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  const heroPath = path.join(OUT_DIR, 'hero.png')
  await page.screenshot({ path: heroPath, type: 'png' })
  console.log(`  ✓ hero.png`)

  // Mid-page screenshot
  const midScroll = Math.floor(pageHeight * 0.4)
  await page.evaluate((y) => window.scrollTo(0, y), midScroll)
  await page.waitForTimeout(500)
  const midPath = path.join(OUT_DIR, 'mid.png')
  await page.screenshot({ path: midPath, type: 'png' })
  console.log(`  ✓ mid.png`)

  // Bottom screenshot
  const bottomScroll = Math.max(0, pageHeight - VIEWPORT.height)
  await page.evaluate((y) => window.scrollTo(0, y), bottomScroll)
  await page.waitForTimeout(500)
  const bottomPath = path.join(OUT_DIR, 'bottom.png')
  await page.screenshot({ path: bottomPath, type: 'png' })
  console.log(`  ✓ bottom.png`)

  // Full page screenshot (capped at 6000px)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  const fullPath = path.join(OUT_DIR, 'full.png')
  await page.screenshot({
    path: fullPath,
    type: 'png',
    fullPage: true,
  })
  console.log(`  ✓ full.png`)

  await browser.close()

  const result: CaptureResult = {
    title,
    description,
    url,
    screenshots: {
      hero: heroPath,
      mid: midPath,
      bottom: bottomPath,
      full: fullPath,
    },
    pageHeight,
  }
  console.log(`✅ Captured: "${title}" (${pageHeight}px tall)`)
  return result
}

// CLI entry point
async function main() {
  const url = process.argv[2] ?? 'https://linear.app'
  const result = await captureSite(url)
  // Write metadata for the render pipeline to pick up
  const metaPath = path.join(OUT_DIR, 'meta.json')
  await fs.writeFile(metaPath, JSON.stringify(result, null, 2))
  console.log(`\nMetadata: ${metaPath}`)
}

main().catch((err) => {
  console.error('❌ Capture failed:', err)
  process.exit(1)
})
