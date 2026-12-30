#!/usr/bin/env node
/**
 * Empty the GENERATION data from a DEV or STAGING Convex database.
 *
 * Hard-deletes every session plus its full generation graph (tasks, modules,
 * previews, edits, exports, deployments, commerce configs, thumbnails, and
 * the associated file-storage blobs) via the `deleteSessionGraph` cascade.
 *
 * NON-GENERATION TABLES ARE NEVER TOUCHED: appSettings, blockedIps,
 * referralCodes, referrals, referralRewards, shareBonuses, fraudReviews,
 * adminAuditEvents, customerCredits, aiEditBudgets, subscriptions,
 * webhookEvents, githubConnections, customLanguages, translationCache,
 * sectionContentCache, exportRenderCache, commerceInstances, merchant data —
 * those are user/billing/infra state, not generation data.
 *
 * ✋ PROD IS BLOCKED. The script refuses to run against the prod Convex
 * project (`enduring-rat-447`) or a `prod:` deploy key. Only the `dev:` and
 * `staging:` deploy-key scopes (or the dev project URL) are accepted.
 *
 * Required env:
 *   CONVEX_DEPLOY_KEY   `dev:adventurous-mastiff-582|<token>` OR
 *                       `staging:...` (must be dev:/staging:, never prod:).
 *                       The token after `|` provides admin auth so the
 *                       internal query/mutation can be called.
 *   CONVEX_URL          Optional — if omitted, derived from the project in
 *                       the deploy key. A prod URL aborts.
 *
 * Usage (run often to keep dev/staging free of duplicate generations):
 *
 *   # Dev — via Infisical (the normal dev env envelope)
 *   infisical run --env=dev -- bun run scripts/wipe-dev-generations.mjs
 *
 *   # Staging
 *   infisical run --env=staging -- bun run scripts/wipe-dev-generations.mjs
 *
 *   # Dry run (count only, delete nothing)
 *   infisical run --env=dev -- bun run scripts/wipe-dev-generations.mjs --dry-run
 *
 *   # Or set CONVEX_DEPLOY_KEY manually (NEVER a prod: key)
 *   CONVEX_DEPLOY_KEY='dev:adventurous-mastiff-582|TOKEN' \
 *     bun run scripts/wipe-dev-generations.mjs
 */
import { ConvexHttpClient } from 'convex/browser'

const PROD_PROJECT = 'enduring-rat-447'
const DEV_PROJECT = 'adventurous-mastiff-582'
const STAGING_PROJECT = 'lovable-lark-258'

function parseDeployKey(key) {
  // Format: <scope>:<project>|<admin-token>
  const pipe = key.indexOf('|')
  if (pipe === -1) return { scope: null, project: null, token: null }
  const scopeProject = key.slice(0, pipe)
  const token = key.slice(pipe + 1)
  const colon = scopeProject.indexOf(':')
  if (colon === -1) return { scope: null, project: null, token }
  return {
    scope: scopeProject.slice(0, colon),
    project: scopeProject.slice(colon + 1),
    token,
  }
}

function resolve() {
  const key = process.env.CONVEX_DEPLOY_KEY?.trim()
  const envUrl = process.env.CONVEX_URL?.trim()

  if (key) {
    const { project, token } = parseDeployKey(key)
    // The derived Convex project URL is the actual deletion target. Some
    // staging environments carry a legacy `prod:` key label, so never infer
    // the target from that label alone.
    if (project === PROD_PROJECT) {
      throw new Error(
        'Refusing to run against a PROD deployment. This script is dev/staging only.',
      )
    }
    if (project !== DEV_PROJECT && project !== STAGING_PROJECT) {
      throw new Error(
        `Unrecognized dev/staging project "${project}". Expected ${DEV_PROJECT} or ${STAGING_PROJECT}.`,
      )
    }
    if (!token) {
      throw new Error(
        'CONVEX_DEPLOY_KEY must contain an admin token after "|".',
      )
    }
    if (!project) {
      throw new Error('CONVEX_DEPLOY_KEY must contain a project name.')
    }
    const url = `https://${project}.convex.cloud`
    if (envUrl && url !== envUrl) {
      throw new Error(
        `CONVEX_URL (${envUrl}) does not match the deploy-key project (${url}).`,
      )
    }
    return { url, token }
  }

  if (envUrl) {
    if (envUrl.includes(PROD_PROJECT)) {
      throw new Error(
        `Refusing to run against a PROD Convex URL (${envUrl}). This script is dev/staging only.`,
      )
    }
    if (!envUrl.includes(DEV_PROJECT) && !envUrl.includes(STAGING_PROJECT)) {
      throw new Error(
        `Unrecognized dev/staging project in CONVEX_URL (${envUrl}). Expected ${DEV_PROJECT} or ${STAGING_PROJECT}.`,
      )
    }
    throw new Error(
      'CONVEX_URL alone is not enough: internal functions need admin auth. Set CONVEX_DEPLOY_KEY (dev:/staging:).',
    )
  }

  throw new Error('CONVEX_DEPLOY_KEY (dev:/staging:) is required.')
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const { url, token } = resolve()
  console.log(`\n  target: ${url}`)
  console.log(`  mode:   ${dryRun ? 'DRY RUN (no deletes)' : 'WIPE'}\n`)

  const client = new ConvexHttpClient(url)
  client.setAdminAuth(token)
  try {
    /** @type {string[]} */
    let ids
    ids = await client.query('sessions:listAllSessionsInternal', {})
    console.log(`  sessions found: ${ids.length}\n`)
    if (ids.length === 0) {
      console.log('  nothing to delete. ✅\n')
      return
    }
    if (dryRun) {
      console.log('  dry run — would hard-delete all of them. ✅\n')
      return
    }
    /** @type {{ deleted: number }} */
    let result
    result = await client.mutation('sessions:wipeAllSessionsInternal', {})
    console.log(
      `  deleted ${result.deleted} sessions (+ their full graph). ✅\n`,
    )
  } catch (err) {
    console.error('\n  ✋ FAILED:', err?.message ?? err, '\n')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('\n  ✋ ABORTED:', err.message ?? err, '\n')
  process.exit(1)
})
