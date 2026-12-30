#!/usr/bin/env node
/**
 * Delete stranded video render jobs from a DEV or STAGING Convex database.
 *
 * Jobs created before the render pipeline worked sit `queued` forever: they
 * were claimed by nothing, and the runtime image they would have rendered on
 * shipped without ffmpeg, so re-triggering them only reproduces the same
 * capture failure. This hard-deletes them so the reconciler starts from a
 * clean queue.
 *
 * `posted` jobs are kept unless --all is passed.
 *
 * ✋ PROD IS BLOCKED, same as wipe-dev-generations.mjs.
 *
 * Usage:
 *   infisical run --env=dev -- bun run scripts/purge-stranded-video-jobs.mjs --dry-run
 *   infisical run --env=dev -- bun run scripts/purge-stranded-video-jobs.mjs
 */
import { ConvexHttpClient } from 'convex/browser'

const PROD_PROJECT = 'enduring-rat-447'
const DEV_PROJECT = 'adventurous-mastiff-582'
const STAGING_PROJECT = 'lovable-lark-258'

function parseDeployKey(key) {
  const pipe = key.indexOf('|')
  if (pipe === -1) return { project: null, token: null }
  const token = key.slice(pipe + 1)
  const scopeProject = key.slice(0, pipe)
  const colon = scopeProject.indexOf(':')
  if (colon === -1) return { project: null, token }
  return { project: scopeProject.slice(colon + 1), token }
}

function resolve() {
  const key = process.env.CONVEX_DEPLOY_KEY?.trim()
  const envUrl = process.env.CONVEX_URL?.trim()

  if (!key) {
    throw new Error('CONVEX_DEPLOY_KEY (dev:/staging:) is required.')
  }
  const { project, token } = parseDeployKey(key)
  if (project === PROD_PROJECT) {
    throw new Error('Refusing to run against a PROD deployment.')
  }
  if (project !== DEV_PROJECT && project !== STAGING_PROJECT) {
    throw new Error(
      `Unrecognized dev/staging project "${project}". Expected ${DEV_PROJECT} or ${STAGING_PROJECT}.`,
    )
  }
  if (!token) {
    throw new Error('CONVEX_DEPLOY_KEY must contain an admin token after "|".')
  }
  const url = `https://${project}.convex.cloud`
  if (envUrl && url !== envUrl) {
    throw new Error(
      `CONVEX_URL (${envUrl}) does not match the deploy-key project (${url}).`,
    )
  }
  return { url, token }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const all = process.argv.includes('--all')
  const { url, token } = resolve()

  console.log(`\n  target: ${url}`)
  console.log(`  mode:   ${dryRun ? 'DRY RUN (no deletes)' : 'DELETE'}`)
  console.log(`  scope:  ${all ? 'ALL jobs' : 'non-posted jobs only'}\n`)

  const client = new ConvexHttpClient(url)
  client.setAdminAuth(token)

  // Peek first so the operator sees the blast radius before anything is
  // deleted — these jobs are the input to the reel flywheel.
  const pending = await client.query('telemetry:getPendingVideoJobs', {
    limit: 1000,
    secret: process.env.SHARE_BONUS_MUTATION_SECRET,
  })
  console.log(`  queued jobs found: ${pending.length}`)
  if (dryRun) {
    console.log('  dry run — nothing deleted. ✅\n')
    return
  }

  const result = await client.mutation('telemetry:deleteStrandedVideoJobs', {
    statusOnly: !all,
  })
  console.log(`  deleted: ${result.deleted}`)
  console.log(`  by status: ${JSON.stringify(result.byStatus)}\n`)
}

main().catch((err) => {
  console.error(`\n  purge failed: ${err?.message ?? err}\n`)
  process.exit(1)
})
