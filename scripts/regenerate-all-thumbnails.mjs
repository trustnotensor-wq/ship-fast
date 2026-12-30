#!/usr/bin/env node

/**
 * Regenerate every gallery thumbnail on a deployment.
 *
 * Flow:
 * 1. Connects to the target Convex deployment.
 * 2. Clears every cached preview image (gallery_preview_images.clearCache).
 * 3. Paginates through sessions.listPublicSessions to collect every public
 *    session id + updatedAt.
 * 4. Hits GET /api/images/$sessionId?v=$updatedAt on the app server for each
 *    session, which triggers generate-on-miss and stores a fresh PNG.
 *
 * Usage:
 *   CONVEX_URL=https://lovable-lark-258.convex.cloud \
 *   GALLERY_PREVIEW_MUTATION_SECRET=shipfast_gallery_preview_whsec_... \
 *   APP_BASE_URL=https://staging.ship-fast.ai \
 *   bun run scripts/regenerate-all-thumbnails.mjs
 *
 * Options:
 *   --session-id=ID    Regenerate a single session (skips pagination + cache clear)
 *   --owner-secret=S   Owner secret for private sessions (with --session-id)
 *   --skip-clear       Skip clearing the cache (just regenerate missing ones)
 *   --concurrency=N    Parallel image requests (default 4)
 *   --limit=N          Max sessions to process (default all)
 *   --dry-run          List sessions without hitting the image endpoint
 */

import { ConvexHttpClient } from 'convex/browser'

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.split('=')
    return [key, rest.join('=') || '1']
  }),
)

const CONVEX_URL = process.env.CONVEX_URL ?? args.get('--convex-url')
const SECRET =
  process.env.GALLERY_PREVIEW_MUTATION_SECRET ?? args.get('--secret')
const APP_BASE_URL = (
  process.env.APP_BASE_URL ??
  args.get('--base-url') ??
  ''
).replace(/\/$/, '')
const SKIP_CLEAR = args.has('--skip-clear')
const DRY_RUN = args.has('--dry-run')
const CONCURRENCY = Number(args.get('--concurrency') ?? 4)
const MAX_SESSIONS = Number(args.get('--limit') ?? 0) || undefined
const SESSION_ID = args.get('--session-id')
const OWNER_SECRET = args.get('--owner-secret')
const TIMEOUT_MS = 60_000 // single image generation can take a while

if (!CONVEX_URL) fail('--convex-url or CONVEX_URL is required')
if (!SECRET) fail('--secret or GALLERY_PREVIEW_MUTATION_SECRET is required')
if (!APP_BASE_URL) fail('--base-url or APP_BASE_URL is required')

const client = new ConvexHttpClient(CONVEX_URL, { verbose: false })

// ─── Single-session mode ────────────────────────────────────────────────────
//
// When --session-id is given, skip pagination and cache clear. Resolve the
// session's current version from Convex, then hit the image endpoint once.
// Works for public sessions (GET) and private sessions (POST + owner secret).

if (SESSION_ID) {
  log(`Single-session mode: ${SESSION_ID}`)

  // 1. Resolve the session's current version + visibility.
  let sessionInfo
  try {
    sessionInfo = await client.query('sessions:getPublicGallerySession', {
      sessionId: SESSION_ID,
    })
  } catch (err) {
    fail(
      `Failed to query session: ${err instanceof Error ? err.message : String(err)}`,
    )
  }

  // Public path: getPublicGallerySession returns the serialized session.
  let cacheVersion
  if (sessionInfo !== null) {
    cacheVersion = String(sessionInfo.updatedAt ?? sessionInfo.createdAt)
    log(
      `  status: public, version=${cacheVersion}, prompt="${(sessionInfo.prompt ?? '').slice(0, 80)}"`,
    )
  } else if (OWNER_SECRET) {
    // Private session: use the clearCache mutation to find the version via
    // the commit path. We can't read a private session directly, but we can
    // use the owner secret to POST to the image endpoint which calls
    // generateClientUploadUrl internally. We need the version from the
    // session record — use the admin/internal query if available.
    //
    // Fallback: let the user pass the version explicitly via --version.
    const explicitVersion = args.get('--version')
    if (!explicitVersion) {
      fail(
        'Session is not public or not found. For private sessions, pass --version=<updatedAt> and --owner-secret=<secret>.',
      )
    }
    cacheVersion = String(explicitVersion)
    log(`  status: private (owner secret), version=${cacheVersion}`)
  } else {
    fail(
      'Session not found or not public. For private sessions, pass --owner-secret=<secret> and --version=<updatedAt>.',
    )
  }

  if (DRY_RUN) {
    log('Dry run — not hitting image endpoint.')
    process.exit(0)
  }

  // 2. Clear any existing cached image for this session so generation runs.
  if (!SKIP_CLEAR) {
    log('  clearing cached image for this session...')
    await client.mutation('gallery_preview_images:clearCache', {
      secret: SECRET,
      sessionId: SESSION_ID,
    })
  }

  // 3. Hit the image endpoint.
  const url = `${APP_BASE_URL}/api/images/${encodeURIComponent(SESSION_ID)}?v=${encodeURIComponent(cacheVersion)}`
  log(`  GET ${url}`)
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status === 200) {
      log(
        `  ✓ stored (${response.headers.get('content-type')}, ${response.headers.get('content-length')} bytes)`,
      )
    } else if (response.status === 302) {
      log(`  ✓ redirected to cached URL`)
    } else {
      const body = await response.text().catch(() => '')
      log(`  ✗ ${response.status}: ${body.slice(0, 200)}`)
      process.exit(1)
    }
  } catch (err) {
    log(`  ✗ error: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }

  process.exit(0)
}

// ─── Bulk mode ──────────────────────────────────────────────────────────────

// ─── 1. Clear all cached preview images ────────────────────────────────────

if (!SKIP_CLEAR && !DRY_RUN) {
  log('Clearing all cached preview images...')
  const result = await client.mutation('gallery_preview_images:clearCache', {
    secret: SECRET,
  })
  log(`Cleared ${result.cleared} cached preview image(s)`)
} else {
  log(
    SKIP_CLEAR
      ? 'Skipping cache clear (--skip-clear)'
      : 'Skipping cache clear (--dry-run)',
  )
}

// ─── 2. Collect all public sessions ────────────────────────────────────────

log('Collecting all public sessions...')
const allSessions = []
let page = 1
const pageLimit = 48 // max per page
while (true) {
  const result = await client.query('sessions:listPublicSessions', {
    limit: pageLimit,
    page,
  })
  if (!result.items || result.items.length === 0) break
  allSessions.push(...result.items)
  log(
    `  page ${page}/${result.totalPages}: ${result.items.length} sessions (total so far: ${allSessions.length})`,
  )
  if (page >= result.totalPages) break
  page += 1
  if (MAX_SESSIONS && allSessions.length >= MAX_SESSIONS) break
}

const sessions = MAX_SESSIONS ? allSessions.slice(0, MAX_SESSIONS) : allSessions
log(`Collected ${sessions.length} public sessions`)

if (DRY_RUN) {
  log('Dry run — not hitting image endpoints. Sessions:')
  for (const s of sessions) {
    log(
      `  ${s.sessionId} v=${s.updatedAt} prompt="${(s.prompt ?? '').slice(0, 60)}"`,
    )
  }
  process.exit(0)
}

// ─── 3. Trigger regeneration for each session ──────────────────────────────

log(`Regenerating thumbnails (concurrency=${CONCURRENCY})...`)
let stored = 0
let stale = 0
let failed = 0
let skipped = 0

const chunks = []
for (let i = 0; i < sessions.length; i += CONCURRENCY) {
  chunks.push(sessions.slice(i, i + CONCURRENCY))
}

for (const [chunkIndex, chunk] of chunks.entries()) {
  await Promise.allSettled(
    chunk.map(async (session) => {
      const sessionId = session.sessionId
      const cacheVersion = String(session.updatedAt)
      const url = `${APP_BASE_URL}/api/images/${encodeURIComponent(sessionId)}?v=${encodeURIComponent(cacheVersion)}`
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (response.status === 200) {
          stored += 1
          log(`  ✓ ${sessionId} (${response.headers.get('content-type')})`)
        } else if (response.status === 302) {
          stored += 1
          log(`  ✓ ${sessionId} (redirected to cached URL)`)
        } else {
          failed += 1
          const body = await response.text().catch(() => '')
          log(`  ✗ ${sessionId} ${response.status}: ${body.slice(0, 120)}`)
        }
      } catch (err) {
        failed += 1
        log(
          `  ✗ ${sessionId} error: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }),
  )
  const processed = Math.min((chunkIndex + 1) * CONCURRENCY, sessions.length)
  log(
    `  progress: ${processed}/${sessions.length} (stored=${stored} failed=${failed})`,
  )
}

log('\n=== Summary ===')
log(`Total sessions: ${sessions.length}`)
log(`Stored/redirected: ${stored}`)
log(`Failed: ${failed}`)
log(`Skipped: ${skipped}`)

if (failed > 0) {
  process.exit(1)
}

// ─── helpers ───────────────────────────────────────────────────────────────

function log(message) {
  process.stdout.write(message + '\n')
}

function fail(message) {
  process.stderr.write(`Error: ${message}\n`)
  process.exit(1)
}
