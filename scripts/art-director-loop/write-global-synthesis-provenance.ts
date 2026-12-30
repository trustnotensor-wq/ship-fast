import { mkdir, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { getGlobalSynthesisSourceHashes } from './global-synthesis'

const repoRoot = resolve(import.meta.dir, '../..')
process.chdir(repoRoot)

const sourceHashes = await getGlobalSynthesisSourceHashes()
const target = resolve(
  repoRoot,
  'convex/generated/globalSynthesisProvenance.ts',
)
await mkdir(resolve(target, '..'), { recursive: true })
const temporary = `${target}.${crypto.randomUUID()}.tmp`
const entries = Object.entries(sourceHashes)
  .map(([path, hash]) => `  '${path}':\n    '${hash}',`)
  .join('\n')
await writeFile(
  temporary,
  `// Generated before Convex dev/deploy bundling; do not edit by hand.\n` +
    `export const GLOBAL_SYNTHESIS_SOURCE_HASHES: Record<string, string> = {\n${entries}\n}\n`,
)
await rename(temporary, target)
console.log(
  `[global-synthesis-provenance] embedded ${Object.keys(sourceHashes).length} source hashes`,
)
