#!/usr/bin/env node
/**
 * Writes `.output/release-sha` so the deployed server can name the build it is
 * serving (`GET /health` -> `release`).
 *
 * Without this the health endpoint reports `release: "unknown"` forever, and
 * the journey-tests workflow — which polls staging until it serves the pushed
 * commit before running any journey — can never match and always times out
 * with "Staging never served release <sha>". Nothing else wrote this file, so
 * that job had never once passed.
 *
 * Resolution order matches `resolveReleaseIdentifier` in
 * `src/features/infra/server/health-api-response.ts`: an explicit env var from
 * the build platform first, then git. Builds that have neither (a source
 * tarball with no VCS and no env) leave the file absent, and the server falls
 * back to reporting `unknown` exactly as before — this never fails a build.
 */
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const fromEnv = [
  process.env.RELEASE_SHA,
  process.env.SOURCE_COMMIT,
  process.env.GIT_COMMIT_SHA,
  process.env.COMMIT_SHA,
]
  .map((value) => value?.trim())
  .find((value) => value)

function fromGit() {
  try {
    return execSync('git rev-parse HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

const release = fromEnv ?? fromGit()

if (!release) {
  console.log(
    '[write-release-sha] No release identifier available (no env var, no git) — skipping.',
  )
  process.exit(0)
}

const outputDir = join(process.cwd(), '.output')
mkdirSync(outputDir, { recursive: true })
writeFileSync(join(outputDir, 'release-sha'), `${release}\n`, 'utf8')
console.log(`[write-release-sha] Wrote .output/release-sha = ${release}`)
