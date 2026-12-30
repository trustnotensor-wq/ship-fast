#!/usr/bin/env node
/**
 * Deploys the Convex functions in `convex/` to Convex Cloud as part of the
 * app's build, so the deployed frontend and the deployed Convex functions can
 * never drift out of sync (the cause of past `ArgumentValidationError: ...
 * not in the validator` generation outages).
 *
 * Behaviour:
 *  - If `CONVEX_DEPLOY_KEY` is present, it deploys to whichever deployment
 *    that key is scoped to. This is the ONLY way to target a *named*
 *    deployment (e.g. the `staging` prod-type deployment): `convex deploy`
 *    otherwise targets the project's default production deployment and ignores
 *    a named slug in `CONVEX_DEPLOYMENT`. No URL is needed — the CLI derives
 *    the deployment from the key — and `CONVEX_DEPLOYMENT` must NOT be
 *    overridden here, because that override breaks Cloud deploys.
 *  - If `CONVEX_DEPLOY_KEY` is not set locally, it skips cleanly with exit 0 so
 *    local and preview builds still succeed.
 *  - If it is not set *in CI*, it fails. A deploy job that silently deploys
 *    nothing and reports success is worse than a red build: it was doing
 *    exactly that when `CONVEX_STAGING_DEPLOY_KEY` went missing, so every
 *    develop push showed a green "Deploy Convex" while staging kept serving
 *    functions that no longer matched the frontend, surfacing to users as
 *    "Could not find public function".
 *  - Retries up to 3 times with 30s backoff.
 *
 * Required env in the production build:
 *   CONVEX_DEPLOY_KEY             (Convex Cloud)
 */
import { execSync } from 'node:child_process'

const deployKey = process.env.CONVEX_DEPLOY_KEY

if (!deployKey) {
  // In CI the key is the whole point of the job. Skipping would report a
  // successful deploy of nothing, which is how staging silently drifted out of
  // sync with its frontend.
  if (process.env.CI) {
    console.error(
      '[deploy-convex] CONVEX_DEPLOY_KEY is not set in CI. Refusing to report a ' +
        'successful deploy without deploying. Check the deploy-key secret for this branch.',
    )
    process.exit(1)
  }

  console.log(
    '[deploy-convex] CONVEX_DEPLOY_KEY not set — skipping Convex deploy (local build).',
  )
  process.exit(0)
}

// Convex Cloud: the deploy key alone identifies the target deployment.
// Deliberately no CONVEX_DEPLOYMENT override — it breaks Cloud deploys.
const { CONVEX_DEPLOYMENT: _ignoredDeployment, ...restEnv } = process.env
const deployEnv = {
  ...restEnv,
  CONVEX_DEPLOY_KEY: deployKey,
}
const target = 'Cloud (deploy key)'

const MAX_ATTEMPTS = 3
const BACKOFF_MS = 30_000

execSync('bun scripts/art-director-loop/write-global-synthesis-provenance.ts', {
  stdio: 'inherit',
})

console.log(`[deploy-convex] Deploying Convex functions to ${target} ...`)

for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
  try {
    execSync('bunx convex deploy -y', {
      stdio: 'inherit',
      env: deployEnv,
    })
    console.log('[deploy-convex] Convex functions deployed successfully.')
    process.exit(0)
  } catch {
    if (attempt < MAX_ATTEMPTS) {
      console.error(
        `[deploy-convex] Convex deploy attempt ${attempt}/${MAX_ATTEMPTS} failed — retrying in ${BACKOFF_MS / 1000}s...`,
      )
      execSync(`sleep ${BACKOFF_MS / 1000}`, { stdio: 'inherit' })
    } else {
      console.error(
        `[deploy-convex] Convex deploy FAILED after ${MAX_ATTEMPTS} attempts — aborting build to prevent a frontend/backend version skew.`,
      )
      process.exit(1)
    }
  }
}
