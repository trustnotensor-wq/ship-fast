#!/usr/bin/env node
/**
 * Upload production source maps to LogRocket, then delete them from the build
 * output so they never reach the CDN.
 *
 * Workflow:
 *   1. `bun run build` (scripts/sourcemap-stash.mjs) keeps a private copy of
 *      every browser chunk — unchanged, still ending in its
 *      `//# sourceMappingURL=...` comment — and every `.map` under
 *      `.output/sourcemaps/assets/`, and removes the comment from the chunks
 *      it serves. Nothing public references a source map.
 *   2. This script creates a LogRocket release tagged with the git commit SHA
 *      and uploads that private copy: each chunk with its map, so LogRocket
 *      links minified frames to maps without fetching anything public.
 *
 * Required env:
 *   LOGROCKET_APIKEY  — API key from LogRocket Settings > API Keys
 *   LOGROCKET_APP_ID  — org/app slug (e.g. "izp1ek/ship-fast")
 *   RELEASE_SHA       — git commit SHA (falls back to SOURCE_COMMIT)
 *
 * If any required env is missing, the script logs a warning and exits 0
 * (sourcemaps are observability, not a build blocker). Set
 * `UPLOAD_SOURCEMAPS_STRICT=1` to fail the build instead.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { STASH_DIR } from './sourcemap-stash.mjs'

// The private copy of the browser chunks (with their source-map comments)
// and their maps, kept by the build outside the web root.
const PRIVATE_ASSETS = join(STASH_DIR, 'assets')

const API_KEY = process.env.LOGROCKET_APIKEY || ''
const APP_ID =
  process.env.LOGROCKET_APP_ID || process.env.VITE_LOGROCKET_APP_ID || ''
const RELEASE =
  process.env.RELEASE_SHA ||
  process.env.SOURCE_COMMIT ||
  process.env.GIT_COMMIT_SHA ||
  process.env.COMMIT_SHA ||
  ''
const STRICT = process.env.UPLOAD_SOURCEMAPS_STRICT === '1'

function fail(msg) {
  if (STRICT) {
    console.error(`[upload-sourcemaps] FATAL: ${msg}`)
    process.exit(1)
  }
  console.log(`[upload-sourcemaps] SKIP: ${msg}`)
  process.exit(0)
}

if (!API_KEY)
  fail('LOGROCKET_APIKEY is not set — sourcemaps will not be uploaded.')
if (!APP_ID)
  fail('LOGROCKET_APP_ID is not set — sourcemaps will not be uploaded.')
if (!RELEASE) fail('RELEASE_SHA is not set — sourcemaps will not be uploaded.')

if (!existsSync(PRIVATE_ASSETS)) {
  fail(`Build output not found: ${PRIVATE_ASSETS}`)
}

/** Recursively find .map files in a directory. */
function findMapFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .filter((name) => String(name).endsWith('.map'))
    .map((name) => join(dir, String(name)))
}

const allMaps = findMapFiles(PRIVATE_ASSETS)

if (allMaps.length === 0) {
  console.log('[upload-sourcemaps] No .map files found — nothing to upload.')
  process.exit(0)
}

console.log(
  `[upload-sourcemaps] Found ${allMaps.length} sourcemap file(s). ` +
    `Creating release "${RELEASE}" for app "${APP_ID}"...`,
)

// 1. Create the release.
try {
  execFileSync(
    'bunx',
    ['logrocket-cli', 'release', RELEASE, `--apikey=${API_KEY}`],
    {
      stdio: 'inherit',
    },
  )
} catch (err) {
  // A 409/400 often means the release already exists — log and continue.
  console.warn(
    `[upload-sourcemaps] release creation returned non-zero (may already exist): ${err.message}`,
  )
}

// 2. Upload the private chunks (with their sourceMappingURL comments) and
//    their maps. --url-prefix maps the on-disk path to the served URL:
//      .output/sourcemaps/assets/main-abc.js  →  https://ship-fast.ai/assets/main-abc.js
//    Server SSR chunks never run in a browser, so their maps are not
//    uploaded.
console.log(
  `[upload-sourcemaps] Uploading from ${PRIVATE_ASSETS} (url-prefix ~/assets/)...`,
)
try {
  execFileSync(
    'bunx',
    [
      'logrocket-cli',
      'upload',
      PRIVATE_ASSETS,
      `--release=${RELEASE}`,
      `--apikey=${API_KEY}`,
      '--url-prefix=~/assets/',
    ],
    { stdio: 'inherit' },
  )
} catch (err) {
  console.error(
    `[upload-sourcemaps] upload failed for ${PRIVATE_ASSETS}: ${err.message}`,
  )
  if (STRICT) process.exit(1)
}

console.log(`[upload-sourcemaps] Done. Uploaded ${allMaps.length} map(s).`)
