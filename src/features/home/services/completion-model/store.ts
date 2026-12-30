/**
 * On-device prompt-completion model — download, cache, and version store.
 *
 * Caching contract (see specs/on-device-prompt-completion-and-speculation.md):
 *
 * - The model is downloaded EAGERLY on first page load and cached in the
 *   Cache Storage under its versioned URL — effectively forever.
 * - Updates are driven by the manifest (`manifest.json`, served `no-cache`,
 *   ~200 bytes, revalidated on every load). When the manifest's semver
 *   version changes, the new versioned artifact is downloaded once, sha256-
 *   verified, installed, and older cached versions are pruned. While the
 *   version is unchanged, the model body never hits the network again.
 * - Integrity: the artifact's sha256 must match the manifest before install.
 * - Resilience: if the manifest fetch fails (offline, outage), the newest
 *   previously cached version is used. Every failure mode degrades to
 *   "no model" — the prompt box keeps working, speculation just waits for
 *   the explicit Generate click.
 */

import {
  type CompletionModelManifest,
  type CompletionModelArtifact,
  parseSemver,
  compareSemver,
} from './types'
import { createCompletionScorer, type CompletionScorer } from './runtime'

export const COMPLETION_MODEL_MANIFEST_URL =
  '/models/prompt-completion/manifest.json'
const CACHE_NAME = 'ship-fast-completion-models-v1'
const MODEL_PATH_PREFIX = '/models/prompt-completion/'

export type CompletionModelLoad =
  | { status: 'ready'; scorer: CompletionScorer }
  | { status: 'failed'; reason: string }

export interface CompletionModelStoreDeps {
  fetchImpl?: typeof fetch
  manifestUrl?: string
}

let singleton: Promise<CompletionModelLoad> | null = null

/** Eager, deduplicated loader. Safe to call from any component. */
export function loadCompletionModel(
  deps: CompletionModelStoreDeps = {},
): Promise<CompletionModelLoad> {
  if (typeof window === 'undefined') {
    return Promise.resolve({ status: 'failed', reason: 'ssr' })
  }
  if (singleton === null) singleton = doLoad(deps)
  return singleton
}

/** Test-only: drop the module-level load result. */
export function resetCompletionModelStoreForTest(): void {
  singleton = null
}

function hasCacheStorage(): boolean {
  return typeof caches !== 'undefined'
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

function isManifest(value: unknown): value is CompletionModelManifest {
  if (typeof value !== 'object' || value === null) return false
  const m = value as Record<string, unknown>
  return (
    typeof m.model === 'string' &&
    typeof m.version === 'string' &&
    parseSemver(m.version) !== null &&
    typeof m.url === 'string' &&
    m.url.startsWith(MODEL_PATH_PREFIX) &&
    typeof m.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(m.sha256) &&
    typeof m.bytes === 'number' &&
    m.bytes > 0
  )
}

const TENSOR_NAMES = ['eW1', 'eW2', 'eWt', 'eCt', 'W1', 'b1', 'W2'] as const

function isArtifact(value: unknown): value is CompletionModelArtifact {
  if (typeof value !== 'object' || value === null) return false
  const a = value as Record<string, unknown>
  if (typeof a.format !== 'string' || typeof a.version !== 'string') {
    return false
  }
  if (typeof a.b2 !== 'number' || !Number.isFinite(a.b2)) return false
  const sizes = a.sizes as Record<string, unknown> | undefined
  if (typeof sizes !== 'object' || sizes === null) return false
  for (const key of ['hW1', 'hW2', 'hWt', 'hCt', 'dim', 'hidden', 'dense']) {
    if (typeof sizes[key] !== 'number') return false
  }
  const platt = a.platt as Record<string, unknown> | undefined
  const policy = a.policy as Record<string, unknown> | undefined
  if (typeof platt !== 'object' || platt === null) return false
  if (typeof platt.a !== 'number' || typeof platt.b !== 'number') return false
  if (typeof policy !== 'object' || policy === null) return false
  for (const key of ['theta', 'tauMs', 'floor', 'maxIdleMs']) {
    if (typeof policy[key] !== 'number') return false
  }
  const tensors = a.tensors as Record<string, unknown> | undefined
  if (typeof tensors !== 'object' || tensors === null) return false
  for (const name of TENSOR_NAMES) {
    const t = tensors[name] as Record<string, unknown> | undefined
    if (typeof t !== 'object' || t === null) return false
    if (typeof t.b64 !== 'string' || typeof t.scale !== 'number') return false
  }
  return true
}

/** The newest cached model URL by semver, or null when nothing is cached. */
async function newestCached(
  cache: Cache,
): Promise<{ url: string; version: string } | null> {
  const keys = await cache.keys()
  let best: { url: string; version: string } | null = null
  for (const req of keys) {
    const path = new URL(req.url).pathname
    if (!path.startsWith(MODEL_PATH_PREFIX)) continue
    const version = path.split('/')[3] ?? ''
    if (parseSemver(version) === null) continue
    if (best === null || (compareSemver(version, best.version) ?? 0) > 0) {
      best = { url: path, version }
    }
  }
  return best
}

async function buildScorer(
  buffer: ArrayBuffer,
  expectedSha: string,
): Promise<CompletionScorer> {
  const digest = await sha256Hex(buffer)
  if (digest !== expectedSha) throw new Error('model sha256 mismatch')
  const parsed: unknown = JSON.parse(new TextDecoder().decode(buffer))
  if (!isArtifact(parsed)) throw new Error('malformed model artifact')
  return createCompletionScorer(parsed)
}

async function doLoad(
  deps: CompletionModelStoreDeps,
): Promise<CompletionModelLoad> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const manifestUrl = deps.manifestUrl ?? COMPLETION_MODEL_MANIFEST_URL
  const cache = hasCacheStorage()
    ? await caches.open(CACHE_NAME).catch(() => null)
    : null

  // 1) Manifest: small, always revalidated — this is the update channel.
  let manifest: CompletionModelManifest | null = null
  try {
    const res = await fetchImpl(manifestUrl, { cache: 'no-cache' })
    if (res.ok) {
      const parsed: unknown = await res.json()
      if (isManifest(parsed)) manifest = parsed
    }
  } catch {
    // Offline or outage: fall through to the cached fallback below.
  }

  // 2) Version unchanged -> serve from Cache Storage, no model download.
  if (manifest !== null && cache !== null) {
    try {
      const hit = await cache.match(manifest.url)
      if (hit !== undefined) {
        const buffer = await hit.arrayBuffer()
        const scorer = await buildScorer(buffer, manifest.sha256)
        return { status: 'ready', scorer }
      }
    } catch {
      // Corrupt entry: fall through and re-download.
    }
  }

  // 3) Manifest offline -> newest previously installed version still works.
  if (manifest === null) {
    if (cache !== null) {
      try {
        const best = await newestCached(cache)
        if (best !== null) {
          const hit = await cache.match(best.url)
          if (hit !== undefined) {
            const parsed: unknown = JSON.parse(await hit.text())
            if (isArtifact(parsed)) {
              return { status: 'ready', scorer: createCompletionScorer(parsed) }
            }
          }
        }
      } catch {
        // fall through to failed
      }
    }
    return { status: 'failed', reason: 'manifest-unavailable' }
  }

  // 4) First load / version change: download, verify, install, prune older.
  try {
    const res = await fetchImpl(manifest.url)
    if (!res.ok) return { status: 'failed', reason: `download-${res.status}` }
    const buffer = await res.arrayBuffer()
    const scorer = await buildScorer(buffer, manifest.sha256)
    if (cache !== null) {
      await cache.put(
        manifest.url,
        new Response(buffer, {
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      const keys = await cache.keys()
      for (const req of keys) {
        const path = new URL(req.url).pathname
        if (path.startsWith(MODEL_PATH_PREFIX) && path !== manifest.url) {
          await cache.delete(req)
        }
      }
    }
    return { status: 'ready', scorer }
  } catch {
    return { status: 'failed', reason: 'install-failed' }
  }
}
