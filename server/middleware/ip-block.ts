import { createError, defineEventHandler, getRequestHeader } from 'h3'
import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../convex/_generated/api'
import { getClientIpFromHeaderGetter } from '../../src/lib/client-ip'

/**
 * Nitro production middleware: block requests from IPs on the runtime
 * blocklist (stored in the Convex `blockedIps` table).
 *
 * Blocking takes effect WITHOUT a redeploy: the `blockIp` mutation writes to
 * Convex, and this middleware re-reads the list on a short TTL. An IP blocked
 * via the CLI / LLM tool is rejected within `BLOCKLIST_REFRESH_MS` (default
 * 10s) on every server.
 *
 * Resilience posture:
 *  - The cache refresh is best-effort. If Convex is unreachable, the
 *    middleware keeps using the last-known blocklist rather than failing open
 *    (clearing the list) or failing closed (blocking everyone).
 *  - A refresh that errors leaves the existing cache untouched and schedules
 *    the next refresh; it never throws into the request path.
 */

const BLOCKLIST_REFRESH_MS =
  Number.parseInt(process.env.BLOCKLIST_REFRESH_MS ?? '', 10) || 10_000

const CONVEX_QUERY_TIMEOUT_MS = 5000

function getConvexUrl(): string {
  const url = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL
  if (!url) throw new Error('Convex URL is not configured')
  return url
}

function createConvexClient(): ConvexHttpClient {
  // Inline client creation (rather than importing the shared
  // `createRuntimeConvexHttpClient`) because that helper reads
  // `import.meta.env`, which is not available in the Nitro server bundle.
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), CONVEX_QUERY_TIMEOUT_MS)
  const fetchWithTimeout = Object.assign(
    async (
      input: Parameters<typeof fetch>[0],
      init: Parameters<typeof fetch>[1],
    ) => {
      const signal = init?.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal
      try {
        return await fetch(input, { ...init, signal })
      } finally {
        clearTimeout(timeout)
      }
    },
    { preconnect: () => {} },
  )
  return new ConvexHttpClient(getConvexUrl(), { fetch: fetchWithTimeout })
}

let cachedIps: Set<string> = new Set()
let cachedVersion = -1 // forces a list fetch on first refresh
let lastFetchAt = 0
let refreshInFlight: Promise<void> | null = null

async function refreshBlocklist(): Promise<void> {
  const client = createConvexClient()
  // Cheap version probe first (~50B indexed read): the full blockedIps
  // collect only runs when the list actually changed. With an unchanged
  // version this still marks the cache fresh for the next TTL window.
  const version: number = await client.query(
    api.blocked_ips.getBlocklistVersion,
    { secret: process.env.SHARE_BONUS_MUTATION_SECRET },
  )
  if (version !== cachedVersion) {
    const rows: Array<{ ip: string }> = await client.query(
      api.blocked_ips.listBlockedIps,
      { secret: process.env.SHARE_BONUS_MUTATION_SECRET },
    )
    cachedIps = new Set(rows.map((row) => row.ip))
    cachedVersion = version
  }
  lastFetchAt = Date.now()
}

function maybeRefresh(): void {
  if (refreshInFlight !== null) return
  if (Date.now() - lastFetchAt < BLOCKLIST_REFRESH_MS) return

  refreshInFlight = refreshBlocklist()
    .catch(() => {
      // Convex unreachable — keep the stale cache. The next eligible request
      // will trigger another refresh attempt.
    })
    .finally(() => {
      refreshInFlight = null
    })
}

/**
 * Pure helper: should the blocklist cache be refreshed given the TTL?
 */
export function shouldRefresh(
  lastFetch: number,
  now: number,
  ttlMs: number,
): boolean {
  return now - lastFetch >= ttlMs
}

/**
 * Pure helper: is the given IP in the blocklist?
 */
export function isIpBlocked(ip: string, blocklist: Set<string>): boolean {
  if (ip === 'unknown') return false
  return blocklist.has(ip)
}

/**
 * Test seam: directly inject a blocklist and "last fetch" timestamp. Only
 * used by unit tests to avoid a live Convex round-trip.
 */
export function __setBlocklistForTest(
  ips: string[],
  fetchedAt = Date.now(),
): void {
  cachedIps = new Set(ips)
  lastFetchAt = fetchedAt
  refreshInFlight = null
}

/**
 * Test seam: read the current cached blocklist. Used by unit tests.
 */
export function __getCachedBlocklistForTest(): Set<string> {
  return cachedIps
}

export default defineEventHandler((event) => {
  // Best-effort refresh — never blocks the request on a Convex round-trip.
  maybeRefresh()

  const ip = getClientIpFromHeaderGetter((name) =>
    getRequestHeader(event, name),
  )

  if (isIpBlocked(ip, cachedIps)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'Access denied.',
    })
  }
})
