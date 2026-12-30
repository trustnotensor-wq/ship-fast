import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type BundleAsset = {
  bytes: number
  name: string
  path: string
}

type AssetRule = {
  maxBytes: number
  pattern: RegExp
  requiredAbsentText?: string[]
}

type ForbiddenAssetRule = {
  pattern: RegExp
  reason: string
}

function mib(value: number) {
  return value * 1024 * 1024
}

const publicRules: AssetRule[] = [
  // The /generate dashboard must stay out of the entry chunk and under budget.
  // TanStack Router's automatic code splitting names it after the route file
  // (`generate.$sessionId.$.tsx` → `generate._sessionId._-<hash>.js`); it used
  // to be a hand-rolled `lazyRouteComponent` chunk (`-generate-dashboard-route`)
  // that the route manifest could not modulepreload.
  {
    pattern: /^generate\._sessionId\._-.+\.js$/,
    maxBytes: mib(0.5),
  },
  { pattern: /^index-.+\.js$/, maxBytes: mib(0.9) },
]

// The SSR build runs with `output.codeSplitting: false` (vite.config.ts —
// deliberate fix for the rolldown cyclic-chunk `__exportAll` outage), so the
// server bundle is a single JS asset: per-route/per-router chunks cannot
// exist. Verify the merged bundle directly: it must exist, stay under a
// sane size ceiling (the whole server app lands in one ~4MB `ssr.mjs` —
// 8MB leaves 2× headroom while still catching runaway growth), and not
// pull in node builtins that break the edge runtime
// (`brotliDecompressSync`, `require_typescript`).
const serverRules: AssetRule[] = [
  {
    pattern: /\.(?:mjs|js)$/,
    maxBytes: mib(8),
    requiredAbsentText: ['brotliDecompressSync', 'require_typescript'],
  },
]

const anonymousChunkRules: AssetRule[] = [
  { pattern: /^src-.+\.(?:js|mjs)$/, maxBytes: mib(2) },
]

const optionalNamedChunkRules: AssetRule[] = []

const forbiddenPublicAssetRules: ForbiddenAssetRule[] = [
  {
    pattern: /.*-test-.+\.js$/,
    reason: 'test files must not be bundled into production',
  },
]

const forbiddenServerAssetRules: ForbiddenAssetRule[] = [
  {
    pattern: /.*-test-.+\.(?:mjs|js)$/,
    reason: 'test files must not be bundled into production',
  },
]

export function listAssets(dir: string): BundleAsset[] {
  if (!existsSync(dir)) {
    throw new Error(`Build asset directory does not exist: ${dir}`)
  }

  return readdirSync(dir)
    .filter((name) => /\.(m?js|css|map)$/.test(name))
    .map((name) => {
      const path = join(dir, name)
      return { bytes: statSync(path).size, name, path }
    })
}

export function verifyAssetRules(
  assets: BundleAsset[],
  rules: AssetRule[],
): string[] {
  const failures: string[] = []

  for (const rule of rules) {
    const matches = assets.filter((asset) => rule.pattern.test(asset.name))
    if (matches.length === 0) {
      failures.push(`Missing build asset matching ${rule.pattern}`)
      continue
    }

    for (const asset of matches) {
      if (asset.bytes > rule.maxBytes) {
        failures.push(
          `${asset.name} is ${asset.bytes} bytes; limit is ${rule.maxBytes}`,
        )
      }

      if (!rule.requiredAbsentText?.length) continue
      const source = readFileSync(asset.path, 'utf8')
      for (const token of rule.requiredAbsentText) {
        if (source.includes(token)) {
          failures.push(`${asset.name} contains forbidden token ${token}`)
        }
      }
    }
  }

  return failures
}

export function verifyOptionalAssetRules(
  assets: BundleAsset[],
  rules: AssetRule[],
): string[] {
  const failures: string[] = []

  for (const rule of rules) {
    const matches = assets.filter((asset) => rule.pattern.test(asset.name))
    for (const asset of matches) {
      if (asset.bytes <= rule.maxBytes) continue
      failures.push(
        `${asset.name} is ${asset.bytes} bytes; limit is ${rule.maxBytes}`,
      )
    }
  }

  return failures
}

export function verifyForbiddenAssetRules(
  assets: BundleAsset[],
  rules: ForbiddenAssetRule[],
): string[] {
  const failures: string[] = []

  for (const rule of rules) {
    for (const asset of assets) {
      if (rule.pattern.test(asset.name)) {
        failures.push(`${asset.name} is forbidden: ${rule.reason}`)
      }
    }
  }

  return failures
}

export function verifyBuildBundles(root = process.cwd()): void {
  const publicAssets = listAssets(join(root, '.output/public/assets'))
  const serverAssets = listAssets(join(root, '.output/server/_ssr'))
  const failures = [
    ...verifyAssetRules(publicAssets, publicRules),
    ...verifyAssetRules(serverAssets, serverRules),
    ...verifyOptionalAssetRules(publicAssets, anonymousChunkRules),
    ...verifyOptionalAssetRules(serverAssets, anonymousChunkRules),
    ...verifyOptionalAssetRules(publicAssets, optionalNamedChunkRules),
    ...verifyOptionalAssetRules(serverAssets, optionalNamedChunkRules),
    ...verifyForbiddenAssetRules(publicAssets, forbiddenPublicAssetRules),
    ...verifyForbiddenAssetRules(serverAssets, forbiddenServerAssetRules),
  ]

  if (failures.length > 0) {
    throw new Error(
      `Bundle boundary verification failed:\n- ${failures.join('\n- ')}`,
    )
  }

  console.log('Bundle boundary verification passed')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  verifyBuildBundles()
}
