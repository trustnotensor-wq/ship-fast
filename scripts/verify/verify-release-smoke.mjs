#!/usr/bin/env node
/**
 * Release smoke gate.
 *
 * A small set of customer-critical checks run against the actual release URL.
 * This is not the historical test suite and does not try to be: a failure here
 * stops a release, and unrelated post-launch debt does not.
 *
 *   bun run verify:release-smoke
 *   bun run verify:release-smoke -- --url https://staging.example
 *   bun run verify:release-smoke -- --require-complete
 *
 * Every check reports pass, fail, or **skipped**. Skipped is not a pass. The
 * checks that need a signed-in customer or a real payment are reported as
 * skipped with the reason, because a gate that quietly treats "could not check"
 * as "fine" manufactures confidence nobody earned.
 */
import {
  checkAnalytics,
  checkCheckoutRequiresAuth,
  checkCrawlerBoundary,
  checkCreditPacksClosed,
  checkHealth,
  checkMissingSessionNotFound,
  checkNoConsentPrompt,
  checkPublicSessionReadable,
  checkReplayProxied,
  checkSitemapAgreement,
  checkStreamRedacted,
  checkUnsignedWebhookRejected,
  summarize,
  verdict,
  SKIPPED,
} from '../lib/release-smoke-lib.mjs'

const argv = process.argv.slice(2)
const flagValue = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const BASE = (flagValue('url', 'https://ship-fast.ai') ?? '').replace(
  /\/+$/,
  '',
)
const REQUIRE_COMPLETE = argv.includes('--require-complete')
const TIMEOUT = 30_000
// Public, and already present in the shipped browser bundle; overridable so the
// gate can run against another environment.
const CONVEX_URL = flagValue('convex-url', process.env.CONVEX_URL) ?? ''
if (!CONVEX_URL) {
  console.error('Missing --convex-url flag or CONVEX_URL env var')
  process.exit(1)
}

const request = async (path, init = {}) => {
  try {
    const response = await fetch(`${BASE}${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const text = await response.text()
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = undefined
    }
    return { status: response.status, text, body: parsed }
  } catch (error) {
    return {
      status: undefined,
      text: '',
      body: undefined,
      error: String(error),
    }
  }
}

const FORGED_EVENT = JSON.stringify({
  event: 'subscription.charged',
  payload: {
    subscription: {
      entity: {
        id: 'sub_forged',
        status: 'active',
        notes: { userId: 'attacker' },
      },
    },
  },
})

console.log(`\nRelease smoke — ${BASE}\n`)

const health = await request('/api/health')
const results = [checkHealth(health, { requireRelease: REQUIRE_COMPLETE })]

for (const [name, path] of [
  ['razorpay webhook refuses unsigned', '/api/payments/razorpay/webhook'],
  ['razorpay webhook alias refuses unsigned', '/api/razorpay/webhook'],
  ['stripe webhook refuses unsigned', '/api/payments/stripe/webhook'],
]) {
  results.push(
    checkUnsignedWebhookRejected(
      name,
      await request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: FORGED_EVENT,
      }),
    ),
  )
}

const checkoutBody = (mode) =>
  JSON.stringify({ mode, gateway: 'razorpay', packId: '3_credits' })

results.push(
  checkCheckoutRequiresAuth(
    await request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: checkoutBody('subscription'),
    }),
  ),
)
results.push(
  checkCreditPacksClosed(
    await request('/api/checkout/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: checkoutBody('credit_pack'),
    }),
  ),
)

// A real public session, discovered rather than hardcoded, so the check keeps
// working as the gallery changes. The gallery page renders client-side, so the
// id comes from the same public Convex query the browser makes.
const discoverPublicSessionId = async () => {
  const explicit = flagValue('session')
  if (explicit !== undefined) return explicit
  const convexUrl = flagValue('convex-url', CONVEX_URL)
  if (!convexUrl) return undefined
  try {
    const response = await fetch(`${convexUrl.replace(/\/+$/, '')}/api/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: 'sessions:listPublicSessions',
        args: { limit: 1 },
        format: 'json',
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const payload = await response.json()
    return payload?.value?.items?.[0]?.sessionId
  } catch {
    return undefined
  }
}

const publicSessionId = await discoverPublicSessionId()

if (publicSessionId === undefined) {
  results.push(
    verdict(
      'public session readable',
      SKIPPED,
      'could not discover a public session id; pass --session <id>',
    ),
    verdict('public stream is redacted', SKIPPED, 'no public session id'),
  )
} else {
  results.push(
    checkPublicSessionReadable(await request(`/preview/${publicSessionId}`)),
  )
  const stream = await request(`/api/sessions/${publicSessionId}/stream`)
  results.push(checkStreamRedacted(stream.text))
}

results.push(
  checkMissingSessionNotFound(
    await request('/api/sessions/definitelynotarealsessionid/stream'),
  ),
)

const robots = await request('/robots.txt')
const sitemap = await request('/sitemap.xml')
results.push(checkCrawlerBoundary(robots.text))
results.push(checkSitemapAgreement(robots.text, sitemap.text, BASE))

const home = await request('/')
const plausible = await (async () => {
  const match = home.text.match(/src="(https:\/\/[^"]*\/js\/script\.js)"/)
  if (match === null) return { status: undefined }
  try {
    const response = await fetch(match[1], {
      signal: AbortSignal.timeout(TIMEOUT),
    })
    return { status: response.status }
  } catch {
    return { status: undefined }
  }
})()
results.push(checkAnalytics(plausible, home.text))
results.push(
  checkReplayProxied(
    await request('/api/logrocket/cdn/logger.min.js'),
    home.text,
  ),
)
results.push(checkNoConsentPrompt(home.text))

// Checks that cannot be discharged without a credential or a real charge.
results.push(
  verdict(
    'signed-in generation and export',
    SKIPPED,
    'needs a signed-in customer session',
  ),
  verdict(
    'paid checkout to entitlement',
    SKIPPED,
    'needs a real charge on the live Razorpay account',
  ),
  verdict(
    'super-admin opens a Slack link',
    SKIPPED,
    'needs a signed-in hello@ship-fast.ai session',
  ),
)

const icon = { pass: '✓', fail: '✗', skipped: '·' }
for (const entry of results) {
  console.log(
    `  ${icon[entry.status]} ${entry.name.padEnd(42)} ${entry.detail}`,
  )
}

const summary = summarize(results, { requireComplete: REQUIRE_COMPLETE })
console.log(
  `\n  ${summary.pass} passed, ${summary.fail} failed, ${summary.skipped} skipped${REQUIRE_COMPLETE ? ' (complete evidence required)' : ' (skipped is not a pass)'}\n`,
)
process.exit(summary.ok ? 0 : 1)
