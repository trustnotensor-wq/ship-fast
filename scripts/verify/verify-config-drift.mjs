#!/usr/bin/env node
import { execFileSync } from 'node:child_process'

import {
  parseConvexEnvironment,
  parseConvexEnvironmentNames,
  validateProductionConfig,
} from '../lib/config-drift-lib.mjs'

const args = new Set(process.argv.slice(2))
const shouldCheckConvex =
  !args.has('--skip-convex') && !!process.env.CONVEX_DEPLOY_KEY
const isStaging = args.has('--staging') || process.env.NODE_ENV === 'staging'
let convexEnvNames
let convexEnv

if (shouldCheckConvex) {
  try {
    const output = execFileSync('bunx', ['convex', 'env', 'list'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    })
    convexEnvNames = parseConvexEnvironmentNames(output)
    convexEnv = parseConvexEnvironment(output)
  } catch {
    console.error(
      '[config-drift] Unable to list production Convex environment names.',
    )
    if (!isStaging) process.exit(1)
    console.warn('[config-drift] Skipping Convex checks for staging deployment')
  }
} else if (!args.has('--skip-convex')) {
  console.log(
    '[config-drift] CONVEX_DEPLOY_KEY not set — skipping Convex checks (network-free build).',
  )
}

const result = validateProductionConfig({
  env: process.env,
  convexEnvNames,
  convexEnv,
  isStaging,
})
if (!result.ok) {
  for (const error of result.errors) console.error(`[config-drift] ${error}`)
  process.exit(1)
}
console.log(
  '[config-drift] configuration validated.' +
    (isStaging ? ' (staging mode - relaxed checks)' : ''),
)
