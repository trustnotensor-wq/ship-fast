/**
 * seed-system-prompt.ts — one-time seed of the `generation.systemPrompt`
 * feature flag with the current `ART_DIRECTOR_PROMPT`.
 *
 * The flag is versioned: the `seedSystemPrompt` Convex mutation records the
 * previous value (if any) in `featureFlagHistory` before upserting, so the
 * seed itself is the first versioned entry and every later admin edit is
 * revertible from the admin flags panel.
 *
 * Idempotent: if the flag already holds a non-empty value, the mutation is
 * a no-op. Safe to re-run.
 *
 * Usage:
 *   infisical run --env=dev -- bun scripts/seed-system-prompt.ts --deployment dev
 *   infisical run --env=staging -- bun scripts/seed-system-prompt.ts --deployment staging
 *
 * The Convex deployment URL is read from `VITE_CONVEX_URL` (or
 * `CONVEX_URL`), which Infisical injects.
 */
import { execFileSync } from 'node:child_process'
import { ART_DIRECTOR_PROMPT } from '../src/features/generation/server/generation-prompts'

type SeedResult = { ok: boolean; seeded: boolean; reason?: string }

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

export const buildConvexRunArgs = (
  deployment: string,
  value: string,
): string[] => [
  'convex',
  'run',
  '--deployment',
  deployment,
  'featureFlags:seedSystemPrompt',
  JSON.stringify({ value }),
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

  console.log(
    `Seeding generation.systemPrompt on ${deployment} (${convexUrl})…`,
  )
  console.log(`Prompt length: ${ART_DIRECTOR_PROMPT.length} chars`)

  // `seedSystemPrompt` is an INTERNAL mutation: it writes the production
  // system prompt used by every generation, so it must not be reachable from
  // a browser (it was previously a public mutation with no auth — anyone
  // could seize the prompt whenever the flag was empty). Internal functions
  // are not callable via ConvexHttpClient, so this script goes through the
  // admin-authenticated Convex CLI instead. Args are passed via an argv array,
  // never a shell string.
  const raw = execFileSync(
    'bunx',
    buildConvexRunArgs(deployment, ART_DIRECTOR_PROMPT),
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  )

  const result = JSON.parse(raw.trim()) as SeedResult

  if (result.seeded) {
    console.log(
      '✅ Seeded — flag was empty or missing, now holds ART_DIRECTOR_PROMPT.',
    )
    console.log(
      '   This version is recorded in featureFlagHistory and revertible from the admin panel.',
    )
  } else {
    console.log(`✅ No-op — flag already set (reason: ${result.reason}).`)
    console.log(
      '   Delete the flag from the admin panel first if you want to re-seed.',
    )
  }
}

if (import.meta.main) await main()
