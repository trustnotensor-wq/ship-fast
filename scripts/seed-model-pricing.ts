/**
 * seed-model-pricing.ts — one-time seed of the `modelPricing` table with the
 * team price sheet (per-1M-token rates).
 *
 * Insert-only: a model that already has a row is skipped, so re-running the
 * script never overwrites a correction made in the Convex dashboard.
 *
 * Usage:
 *   infisical run --env=dev -- bun scripts/seed-model-pricing.ts --deployment dev
 *   infisical run --env=staging -- bun scripts/seed-model-pricing.ts --deployment staging
 *   infisical run --env=prod -- bun scripts/seed-model-pricing.ts --deployment prod
 *
 * The Convex deployment URL is read from `VITE_CONVEX_URL` (or
 * `CONVEX_URL`), which Infisical injects.
 */
import { execFileSync } from 'node:child_process'

type SeedResult = { inserted: number; skipped: number }

export const readDeploymentReference = (
  args: string[] = process.argv.slice(2),
): string => {
  const flagIndex = args.indexOf('--deployment')
  const deployment = flagIndex >= 0 ? args[flagIndex + 1]?.trim() : undefined

  if (!deployment || deployment.startsWith('-')) {
    throw new Error(
      'Missing required --deployment <reference> (for example: dev or staging).',
    )
  }

  return deployment
}

// `--url` rather than `--deployment`: when Infisical injects CONVEX_DEPLOY_KEY
// the CLI rejects `--deployment` ("cannot be used with CONVEX_DEPLOY_KEY"),
// and `--url` targets the same deployment under both auth modes.
export const buildConvexRunArgs = (convexUrl: string): string[] => [
  'convex',
  'run',
  '--url',
  convexUrl,
  'model_pricing:seedModelPricing',
  '{}',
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

async function main(): Promise<void> {
  const deployment = readDeploymentReference()
  const convexUrl = readConvexUrl()

  console.log(`Seeding modelPricing on ${deployment} (${convexUrl})…`)

  const raw = execFileSync('bunx', buildConvexRunArgs(convexUrl), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

  const result = JSON.parse(raw.trim()) as SeedResult
  console.log(
    `✅ Done — ${result.inserted} rows inserted, ${result.skipped} skipped (already present).`,
  )
}

if (import.meta.main) await main()
