import { getClientIp, hashClientIp } from '@/lib/client-ip'

/**
 * KNOWN LIMITATION — this limiter is process-local, not distributed.
 *
 * Every budget below lives in an in-process `Map`. Two consequences that every
 * caller must size their `max` around:
 *
 * 1. **The real ceiling is `replicas × max`.** With N app replicas behind the
 *    load balancer, a caller that is spread across them gets N times the
 *    nominal allowance, because no replica can see the others' counters.
 * 2. **Every counter resets on deploy/restart.** A redeploy hands every caller
 *    a full fresh budget, so these limits bound sustained abuse, not a burst
 *    timed around a release.
 *
 * Treat these as cost/abuse backstops, not as an enforcement boundary or an
 * accounting system. Anything that must be exactly enforced (paid quota,
 * entitlement) belongs in Convex, where the state is shared and transactional.
 * Moving this to a shared store (Redis/Convex) is the real fix; it is
 * deliberately out of scope here so the security patch stays reviewable.
 */

export const userHits: Map<string, number[]> = new Map()
export const ipHits: Map<string, number[]> = new Map()
export const userMonthlyHits: Map<string, number[]> = new Map()
export const anonIpDailyHits: Map<string, number[]> = new Map()
export const exportHits: Map<string, number[]> = new Map()
export const ipMonthlyHits: Map<string, number[]> = new Map()
export const activeGenerations: Map<string, number> = new Map()
export const downloadHits: Map<string, number[]> = new Map()
export const checkoutConfirmHits: Map<string, number[]> = new Map()
export const aiEditHits: Map<string, number[]> = new Map()
export const translateHits: Map<string, number[]> = new Map()
export const promptLanguageHits: Map<string, number[]> = new Map()
export const cloneHits: Map<string, number[]> = new Map()
export const generationHits: Map<string, number[]> = new Map()
// On-demand subpage generation — a separate budget so browsing a multipage
// site does not consume the homepage generation allowance.
export const subpageHits: Map<string, number[]> = new Map()
export const sessionCreateHits: Map<string, number[]> = new Map()
// Speculative draft creations. Drafts are deliberately exempt from the
// generation quota and from `sessionCreateHits`, which left them with NO
// admission control at all — an anonymous caller could mint Convex rows
// without limit. This is a separate, deliberately generous budget so normal
// speculative prefetching is untouched while unbounded spam is not.
export const sessionDraftCreateHits: Map<string, number[]> = new Map()
export const githubConnectHits: Map<string, number[]> = new Map()
export const referralHits: Map<string, number[]> = new Map()
export const previewHtmlHits: Map<string, number[]> = new Map()
// /api/preview-doc gets its own bucket: every preview render/edit POSTs a
// document, so sharing `ipHits` with other routes locked previews out.
export const previewDocHits: Map<string, number[]> = new Map()
// Preview-doc reads that miss the hot copy and go to Convex: bounds how much
// of our Convex budget a caller can spend probing addresses.
export const previewDocDurableReadHits: Map<string, number[]> = new Map()
export const stockImageHits: Map<string, number[]> = new Map()
export const rewriteHits: Map<string, number[]> = new Map()
export const logrocketProxyHits: Map<string, number[]> = new Map()
// Anonymous client-error reports. The route relays to Slack, so an unbounded
// stream of reports is both a paging-noise and a Slack-quota problem.
export const errorReportHits: Map<string, number[]> = new Map()
// Public feedback submissions. Each write rewrites the whole JSON file, so the
// cost of N posts is quadratic — the limit is what keeps that bounded.
export const feedbackHits: Map<string, number[]> = new Map()
// Banner dismissal reads/writes. Cheap individually, but the route holds a
// server secret and talks to Convex on every call.
export const bannerDismissalHits: Map<string, number[]> = new Map()
// Sandboxed-app Convex CRUD proxy and the outbound HTTP proxy. Both let an
// anonymous caller spend our Convex function budget / egress.
export const convexProxyHits: Map<string, number[]> = new Map()
export const httpProxyHits: Map<string, number[]> = new Map()
// Rejected anonymous owner-secret attempts, keyed by session.
export const ownerSecretFailureHits: Map<string, number[]> = new Map()
// Checkout start needs its own budget: it previously shared `exportHits`, so
// starting checkouts silently consumed the caller's export allowance.
export const checkoutStartHits: Map<string, number[]> = new Map()

/**
 * How often (at most) a hits map gets a full sweep. Without sweeping, every
 * distinct key ever seen stays in the map forever — an unbounded-growth path
 * that has fed deploy OOMs. Sweeping lazily from `checkRateLimit` (instead of
 * a module-level `setInterval`) means it runs in every runtime that uses the
 * limiter, uses the exact window each map is checked with, and needs no
 * timer lifecycle management.
 */
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000
const lastCleanupAt = new WeakMap<Map<string, number[]>, number>()

function cleanupMapIfDue(map: Map<string, number[]>, windowMs: number): void {
  const now = Date.now()
  const last = lastCleanupAt.get(map)
  if (last !== undefined && now - last < CLEANUP_INTERVAL_MS) return
  lastCleanupAt.set(map, now)
  cleanupMap(map, windowMs)
}

export function checkRateLimit(
  key: string,
  hitsMap: Map<string, number[]>,
  max: number,
  windowMs = 10 * 60 * 1000,
): boolean {
  cleanupMapIfDue(hitsMap, windowMs)
  const now = Date.now()
  const hits = (hitsMap.get(key) || []).filter((t) => now - t < windowMs)
  if (hits.length >= max) {
    hitsMap.set(key, hits)
    return false
  }
  hits.push(now)
  hitsMap.set(key, hits)
  return true
}

export function refundRateLimit(
  key: string,
  hitsMap: Map<string, number[]>,
): void {
  const hits = hitsMap.get(key)
  if (hits?.length) hits.pop()
}

export function cleanupMap(map: Map<string, number[]>, windowMs: number): void {
  const now = Date.now()
  for (const [key, hits] of map) {
    const valid = hits.filter((t) => now - t < windowMs)
    if (valid.length === 0) map.delete(key)
    else map.set(key, valid)
  }
}

/** Standard 10-minute window in milliseconds. */
const TEN_MINUTES = 10 * 60 * 1000

/**
 * Reusable IP-based rate limit guard for HTTP route handlers. Returns a 429
 * Response if the caller's IP has exceeded `max` requests in `windowMs`, or
 * `null` if the request is allowed. Uses a hashed IP so the raw IP is never
 * stored in the hits map.
 */
export function rateLimitByIp(
  request: Request,
  hitsMap: Map<string, number[]>,
  max: number,
  windowMs = TEN_MINUTES,
): Response | null {
  const ipHash = hashClientIp(getClientIp(request))
  if (!checkRateLimit(ipHash, hitsMap, max, windowMs)) {
    return new Response(
      JSON.stringify({
        error: 'Too many requests. Please wait a few minutes.',
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      },
    )
  }
  return null
}
