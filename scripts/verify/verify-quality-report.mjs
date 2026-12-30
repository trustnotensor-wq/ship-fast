#!/usr/bin/env node
/**
 * Quality report: generation timings and structural accessibility, measured
 * against a deployed service and recorded with everything a rerun would need.
 *
 *   bun run verify:quality-report
 *   bun run verify:quality-report -- --url https://staging.example --json out.json
 *
 * Read-only. Generation metrics come from the sessions already in the public
 * gallery, so the workload is real customer traffic rather than a synthetic
 * run — no generation is triggered and nothing is spent.
 *
 * Scope of the accessibility pass is stated rather than implied: it decides the
 * rules that can be decided from served markup. Contrast, focus order, and
 * anything needing layout require a real browser and are **not** covered. A
 * report that implied full WCAG coverage from a markup scan would be worse than
 * no report.
 */
import { writeFileSync } from 'node:fs'

import {
  evaluateAccessibility,
  evaluateGenerationMetrics,
  reportProvenance,
  summarizeQuality,
} from '../lib/quality-thresholds-lib.mjs'

const argv = process.argv.slice(2)
const flagValue = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const ORIGIN = (flagValue('url', 'https://ship-fast.ai') ?? '').replace(
  /\/+$/,
  '',
)
const CONVEX_URL = flagValue('convex-url', process.env.CONVEX_URL) ?? ''
if (!CONVEX_URL) {
  console.error('Missing --convex-url flag or CONVEX_URL env var')
  process.exit(1)
}
const SAMPLE = Number(flagValue('sample', '40'))

const AUDITED_ROUTES = [
  '/',
  '/gallery',
  '/pricing',
  '/terms',
  '/privacy',
  '/generate/definitelynotarealsession/',
]

const percentile = (values, fraction) => {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(
    sorted.length - 1,
    Math.floor(fraction * (sorted.length - 1)),
  )
  return sorted[index]
}

const convexQuery = async (path, args) => {
  const response = await fetch(`${CONVEX_URL.replace(/\/+$/, '')}/api/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, args, format: 'json' }),
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await response.json()
  return payload?.value ?? null
}

const collectGenerationMetrics = async () => {
  const page = await convexQuery('sessions:listPublicSessions', {
    limit: SAMPLE,
  })
  const items = page?.items ?? []
  const elapsed = items
    .map((item) => item.elapsed)
    .filter((value) => typeof value === 'number' && value > 0)

  return {
    sampleSize: items.length,
    // A public gallery session is by definition one that produced a preview,
    // so a failure rate derived from it would be structurally zero and
    // meaningless. It is left unobserved rather than reported as healthy.
    observed: {
      p50Ms: percentile(elapsed, 0.5),
      p95Ms: percentile(elapsed, 0.95),
      failureRate: undefined,
      providerErrorRate: undefined,
      cacheHitRatio: undefined,
    },
  }
}

const health = await fetch(`${ORIGIN}/api/health`, {
  signal: AbortSignal.timeout(20_000),
})
  .then((response) => response.json())
  .catch(() => ({}))

const { sampleSize, observed } = await collectGenerationMetrics().catch(() => ({
  sampleSize: 0,
  observed: {},
}))

const provenance = reportProvenance({
  release: health?.release,
  environment: ORIGIN,
  sampleSize,
  collectedAt: Date.now(),
  node: process.version,
})

console.log(`\nQuality report — ${ORIGIN}`)
console.log(`  release     ${provenance.release}`)
console.log(`  node        ${provenance.node}`)
console.log(`  sample      ${provenance.sampleSize} public sessions\n`)

const metricEntries = evaluateGenerationMetrics(observed)
console.log('── Generation')
for (const entry of metricEntries) {
  const value =
    entry.value === null || entry.value === undefined
      ? 'not observed'
      : String(entry.value)
  const mark = entry.ok
    ? '✓'
    : entry.measured === false
      ? '·'
      : entry.severity === 'blocking'
        ? '✗'
        : '!'
  console.log(
    `  ${mark} ${entry.name.padEnd(26)} ${value.padEnd(14)} (${entry.comparison} ${entry.threshold}, ${entry.severity})`,
  )
}

const pages = []
console.log('\n── Accessibility (structural rules only)')
for (const route of AUDITED_ROUTES) {
  const html = await fetch(`${ORIGIN}${route}`, {
    signal: AbortSignal.timeout(30_000),
  })
    .then((response) => response.text())
    .catch(() => '')
  const rules = evaluateAccessibility(html)
  const failed = rules.filter((rule) => !rule.ok)
  pages.push({ route, rules })
  console.log(
    `  ${failed.length === 0 ? '✓' : '✗'} ${route.padEnd(40)} ${rules.length - failed.length}/${rules.length}`,
  )
  for (const rule of failed) {
    console.log(
      `      ${rule.severity === 'blocking' ? '✗' : '!'} ${rule.name.padEnd(22)} ${rule.description}`,
    )
  }
}

const allEntries = [...metricEntries, ...pages.flatMap((page) => page.rules)]
const summary = summarizeQuality(allEntries)

console.log(
  `\n  ${summary.passed}/${summary.total} checks passed — ${summary.blockingFailures.length} blocking, ${summary.advisoryFailures.length} advisory, ${summary.unmeasured.length} unmeasured (unmeasured is not a pass)`,
)
console.log(
  summary.ok
    ? '  ✓ no customer-critical path is broken\n'
    : '  ✗ a customer-critical path is broken\n',
)

const jsonPath = flagValue('json')
if (jsonPath !== undefined) {
  writeFileSync(
    jsonPath,
    `${JSON.stringify({ provenance, metrics: metricEntries, pages, summary }, null, 2)}\n`,
  )
  console.log(`  report written to ${jsonPath}\n`)
}

process.exit(summary.ok ? 0 : 1)
