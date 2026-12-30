#!/usr/bin/env node
/**
 * Crawls the deployed public routes and validates what a search engine would
 * actually read: title, description, robots, canonical, Open Graph, JSON-LD.
 *
 *   bun run verify:seo-crawl
 *   bun run verify:seo-crawl -- --url https://staging.example
 *
 * Read-only. Complements `verify:seo-aeo`, which covers a generated customer
 * site and its export targets; this one covers *our* pages.
 */
import { summarizeCrawl, validateCrawledPage } from '../lib/seo-crawl-lib.mjs'

const argv = process.argv.slice(2)
const flagValue = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const ORIGIN = (flagValue('url', 'https://ship-fast.ai') ?? '').replace(
  /\/+$/,
  '',
)

/**
 * Marketing routes are indexable; the generation dashboard must not be. A
 * missing session is included deliberately — an error page that forgot its
 * noindex is exactly how a private route reaches an index.
 */
const ROUTES = [
  { path: '/', indexable: true },
  { path: '/pricing', indexable: true },
  { path: '/gallery', indexable: true },
  { path: '/terms', indexable: true },
  { path: '/privacy', indexable: true },
  { path: '/generate/definitelynotarealsession/', indexable: false },
]

const fetchPage = async (path) => {
  try {
    const response = await fetch(`${ORIGIN}${path}`, {
      headers: { 'User-Agent': 'ShipFastSeoCrawl/1.0' },
      signal: AbortSignal.timeout(30_000),
    })
    return { status: response.status, html: await response.text() }
  } catch (error) {
    return { status: null, html: '', error: String(error) }
  }
}

console.log(`\nSEO crawl — ${ORIGIN}\n`)

const results = []
for (const route of ROUTES) {
  const { status, html } = await fetchPage(route.path)
  if (status === null) {
    results.push({
      path: route.path,
      ok: false,
      checks: [{ name: 'reachable', ok: false, detail: 'no response' }],
    })
    continue
  }
  const result = validateCrawledPage(html, { ...route, origin: ORIGIN })
  result.checks.unshift({ name: 'reachable', ok: true, detail: String(status) })
  results.push({ ...result, ok: result.ok })
}

for (const page of results) {
  console.log(`  ${page.ok ? '✓' : '✗'} ${page.path}`)
  for (const entry of page.checks) {
    if (entry.ok) continue
    console.log(`      ✗ ${entry.name.padEnd(38)} ${entry.detail}`)
  }
}

const summary = summarizeCrawl(results)
console.log(
  `\n  ${summary.pages - summary.failed}/${summary.pages} pages clean\n`,
)
process.exit(summary.ok ? 0 : 1)
