#!/usr/bin/env node
// bench-shot — screenshot an HTML file at several scroll depths.
//   node scripts/bench/bench-shot.mjs <file.html> <outdir> [w] [h]
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve, basename } from 'node:path'

const [file, outdir, w = '1440', h = '900'] = process.argv.slice(2)
mkdirSync(outdir, { recursive: true })

// pre-warm placeholdr renders — they 202 + generate async; hit each unique
// src until it resolves so the page shots show real images, not pending tiles
const srcs = [
  ...new Set(
    [
      ...readFileSync(file, 'utf8').matchAll(
        /src="(https:\/\/placeholdr\.dev\/[^"]+)"/g,
      ),
    ].map((m) => m[1]),
  ),
]
await Promise.all(
  srcs.map(async (u) => {
    for (let i = 0; i < 30; i++) {
      const r = await fetch(u).catch(() => null)
      // 202 = queued; a 200 with image/svg+xml is the "Generating…" tile —
      // real renders come back as png/jpeg/webp.
      if (
        r &&
        r.status === 200 &&
        !/svg/i.test(r.headers.get('content-type') || '')
      )
        return
      await new Promise((r) => setTimeout(r, 3000))
    }
  }),
)
if (srcs.length) console.log(`prewarmed ${srcs.length} placeholdr srcs`)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: +w, height: +h } })
page.on('console', (m) => {
  if (m.type() === 'error')
    console.log('[console.error]', m.text().slice(0, 200))
})
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page
  .goto('file://' + resolve(file), { waitUntil: 'networkidle', timeout: 30000 })
  .catch(() => {})
await page.waitForTimeout(2500)

const scrollH = await page.evaluate(() => document.documentElement.scrollHeight)
const vh = +h
const stops = [0, 0.15, 0.3, 0.5, 0.7, 0.9].map((f) =>
  Math.round(f * (scrollH - vh)),
)
console.log(
  `scrollHeight=${scrollH} viewport=${w}x${h} stops=${stops.join(',')}`,
)
for (let i = 0; i < stops.length; i++) {
  await page.evaluate(
    (y) => window.scrollTo({ top: y, behavior: 'instant' }),
    stops[i],
  )
  await page.waitForTimeout(900) // let scrub/reveal settle
  await page.screenshot({
    path: `${outdir}/${basename(file, '.html')}-s${i}.png`,
  })
}
await browser.close()
console.log('done →', outdir)
