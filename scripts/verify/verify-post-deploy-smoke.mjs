#!/usr/bin/env node
/**
 * Post-deploy smoke check.
 *
 * A deliberately tiny, dependency-free probe run right after a deploy to catch
 * the "site is up but broken" class of incident (e.g. /generate returning 500
 * on every request for weeks — see nixpacks.toml). Every check prints ✅/❌
 * and the script exits non-zero on any failure.
 *
 *   bun scripts/verify/verify-post-deploy-smoke.mjs
 *   bun scripts/verify/verify-post-deploy-smoke.mjs --url https://staging.example
 *   BASE_URL=https://staging.example bun scripts/verify/verify-post-deploy-smoke.mjs
 *
 * Checks:
 *   1. GET /            → 200, non-empty <title>, meta description present
 *   2. GET /pricing     → 200
 *   3. GET /robots.txt  → 200
 *   4. GET /sitemap.xml → 200 and well-formed XML
 *   5. POST /api/sessions/create (draft admission) → non-5xx
 *
 * The admission probe sends `isDraft: true`: drafts never start generation,
 * are excluded from every quota count, and are hard-deleted by the TTL cron
 * (see src/features/session/server/session-create-response.ts and
 * convex/lib/session_creation_helpers.ts). It proves the money-path route is
 * alive without consuming quota or triggering a generation.
 */

const argv = process.argv.slice(2)
const flagValue = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const BASE = (
  flagValue('url', process.env.BASE_URL ?? 'https://ship-fast.ai') ?? ''
).replace(/\/+$/, '')
const REQUEST_TIMEOUT_MS = 15_000
const OVERALL_TIMEOUT_MS = 90_000

// Hard overall timeout — a hung endpoint must fail the gate, not hang CI.
const overallTimer = setTimeout(() => {
  console.error(`\n❌ overall timeout after ${OVERALL_TIMEOUT_MS}ms`)
  process.exit(1)
}, OVERALL_TIMEOUT_MS)
overallTimer.unref?.()

const request = async (path, init = {}) => {
  try {
    const response = await fetch(`${BASE}${path}`, {
      ...init,
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const text = await response.text()
    return { status: response.status, text }
  } catch (error) {
    return { status: undefined, text: '', error: String(error) }
  }
}

/**
 * Minimal XML well-formedness check (no DOM parser in the runtime): strips
 * declaration/comments/CDATA, then verifies every open tag is closed in
 * order. Enough to catch a truncated or HTML-error-page "sitemap".
 */
const isWellFormedXml = (text) => {
  const trimmed = text.trim()
  if (!trimmed.startsWith('<')) return false
  const body = trimmed
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  const tagPattern = /<(\/?)([A-Za-z_][\w.:-]*)[^<>]*?(\/?)>/g
  const stack = []
  let sawElement = false
  let match
  while ((match = tagPattern.exec(body)) !== null) {
    const [, closing, name, selfClosing] = match
    sawElement = true
    if (selfClosing === '/') continue
    if (closing === '/') {
      if (stack.pop() !== name) return false
    } else {
      stack.push(name)
    }
  }
  return sawElement && stack.length === 0
}

const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok })
  console.log(`  ${ok ? '✅' : '❌'} ${name.padEnd(44)} ${detail}`)
}

console.log(`\nPost-deploy smoke — ${BASE}\n`)

// 1. Homepage: 200 + non-empty <title> + meta description.
{
  const home = await request('/')
  const title = home.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim()
  const description = home.text
    .match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i,
    )
    ?.slice(1)
    .find((value) => value !== undefined)
    ?.trim()
  record(
    'GET / returns 200',
    home.status === 200,
    home.status === undefined
      ? (home.error ?? 'no response')
      : `${home.status}`,
  )
  record(
    'homepage has non-empty <title>',
    Boolean(title),
    title ? JSON.stringify(title.slice(0, 60)) : 'missing or empty',
  )
  record(
    'homepage has meta description',
    Boolean(description),
    description ? `${description.length} chars` : 'missing or empty',
  )
}

// 2. Pricing.
{
  const pricing = await request('/pricing')
  record(
    'GET /pricing returns 200',
    pricing.status === 200,
    pricing.status === undefined
      ? (pricing.error ?? 'no response')
      : `${pricing.status}`,
  )
}

// 3. robots.txt.
{
  const robots = await request('/robots.txt')
  record(
    'GET /robots.txt returns 200',
    robots.status === 200,
    robots.status === undefined
      ? (robots.error ?? 'no response')
      : `${robots.status}`,
  )
}

// 4. sitemap.xml: 200 + parses as XML.
{
  const sitemap = await request('/sitemap.xml')
  record(
    'GET /sitemap.xml returns 200',
    sitemap.status === 200,
    sitemap.status === undefined
      ? (sitemap.error ?? 'no response')
      : `${sitemap.status}`,
  )
  const wellFormed = sitemap.status === 200 && isWellFormedXml(sitemap.text)
  record(
    'sitemap.xml parses as XML',
    wellFormed,
    wellFormed ? `${sitemap.text.length} bytes` : 'not well-formed XML',
  )
}

// 5. Draft admission on the generation money path. `isDraft: true` never
// starts generation and is excluded from quota counts; the row TTL-expires.
// Any non-5xx (200 admitted, 4xx quota/moderation) proves the route is alive;
// a 5xx is exactly the silent-outage class this gate exists to catch.
{
  const stamp = Date.now()
  const admission = await request('/api/sessions/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Landing page for a small neighborhood bakery',
      preferredLanguage: 'en',
      preferredExportTarget: 'html',
      workspace: `workspace_post_deploy_smoke_${stamp}`,
      anonymousClientId: `anon-post-deploy-smoke-${stamp}`,
      isDraft: true,
    }),
  })
  const alive = admission.status !== undefined && admission.status < 500
  record(
    'POST /api/sessions/create draft is non-5xx',
    alive,
    admission.status === undefined
      ? (admission.error ?? 'no response')
      : `${admission.status} ${admission.text.slice(0, 80)}`,
  )
}

const failed = results.filter((entry) => !entry.ok)
console.log(
  `\n  ${results.length - failed.length} passed, ${failed.length} failed\n`,
)
clearTimeout(overallTimer)
process.exit(failed.length === 0 ? 0 : 1)
