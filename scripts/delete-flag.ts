/**
 * delete-flag.ts — ops cleanup for stale/orphaned rows in the `featureFlags`
 * table (rows whose key no longer exists in the code registry — they show up
 * in the admin panel's "Unregistered flags" section).
 *
 * Goes through `featureFlags:deleteFlagWithSecret`, which is guarded by
 * `SHARE_BONUS_MUTATION_SECRET` (not admin auth) and records the deleted
 * value in `featureFlagHistory` before removing the row. Idempotent: a
 * missing key reports `deleted: false` and exits cleanly.
 *
 * Usage:
 *   infisical run --env=dev -- bun scripts/delete-flag.ts --deployment dev --key imageCritic.provider
 *   infisical run --env=staging -- bun scripts/delete-flag.ts --deployment staging --key imageCritic.provider
 *   infisical run --env=prod -- bun scripts/delete-flag.ts --deployment prod --key imageCritic.provider
 *
 * The Convex deployment URL is read from `VITE_CONVEX_URL` (or `CONVEX_URL`)
 * and the secret from `SHARE_BONUS_MUTATION_SECRET`, which Infisical injects.
 */
import { execFileSync } from 'node:child_process'

type DeleteResult = {
  ok: boolean
  deleted: boolean
  key?: string
  reason?: string
}

export const readScriptArgs = (
  args: string[] = process.argv.slice(2),
): { deployment: string; key: string } => {
  const read = (name: string): string | undefined => {
    const index = args.indexOf(name)
    const value = index >= 0 ? args[index + 1]?.trim() : undefined
    return value && !value.startsWith('-') ? value : undefined
  }

  const deployment = read('--deployment')
  const key = read('--key')
  if (!deployment) {
    throw new Error(
      'Missing required --deployment <reference> (for example: dev or staging).',
    )
  }
  if (!key) {
    throw new Error('Missing required --key <flag key>.')
  }
  return { deployment, key }
}

// `--url` rather than `--deployment`: when Infisical injects CONVEX_DEPLOY_KEY
// the CLI rejects `--deployment` ("cannot be used with CONVEX_DEPLOY_KEY"),
// and `--url` targets the same deployment under both auth modes.
export const buildConvexRunArgs = (
  convexUrl: string,
  key: string,
  secret: string,
): string[] => [
  'convex',
  'run',
  '--url',
  convexUrl,
  'featureFlags:deleteFlagWithSecret',
  JSON.stringify({ key, secret }),
]

function readConvexUrl(): string {
  const url = (process.env.VITE_CONVEX_URL ?? process.env.CONVEX_URL)?.trim()
  if (!url) {
    throw new Error(
      'VITE_CONVEX_URL (or CONVEX_URL) is not set. Run through `infisical run --env=<env> --` or export it manually.',
    )
  }
  return url
}

function readSecret(): string {
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET?.trim()
  if (!secret) {
    throw new Error(
      'SHARE_BONUS_MUTATION_SECRET is not set. Run through `infisical run --env=<env> --`.',
    )
  }
  return secret
}

async function main(): Promise<void> {
  const { deployment, key } = readScriptArgs()
  const convexUrl = readConvexUrl()
  const secret = readSecret()

  console.log(`Deleting flag "${key}" on ${deployment} (${convexUrl})…`)

  const raw = execFileSync('bunx', buildConvexRunArgs(convexUrl, key, secret), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

  const result: DeleteResult = JSON.parse(raw.trim())
  if (result.deleted) {
    console.log(
      `✅ Deleted "${key}" — previous value recorded in featureFlagHistory.`,
    )
  } else {
    console.log(`✅ No-op — "${key}" not present (reason: ${result.reason}).`)
  }
}

if (import.meta.main) await main()
