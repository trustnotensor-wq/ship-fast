/**
 * bench-sitegen — run the REAL production homepage path (runPlaygroundGeneration)
 * locally against Mercury, capture the persisted HTML + timings without Convex.
 *
 *   bun --env-file=.env.local scripts/bench/bench-sitegen.ts --prompt=<file|text> --out=<file.html> [--lang=<code>]
 *
 * Persistence is mocked: completeGeneration captures the exact `source` the
 * engine would persist. The harness explicitly disables background healing
 * and subpage generation, so it neither opens a browser nor generates subpages.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { performance } from 'node:perf_hooks'
import { join, resolve } from 'node:path'
import { htmlScriptsParse } from '@/features/generation/sitegen/index'
import { runPlaygroundGeneration } from '@/features/generation/server/generation-runner'
import type { Id } from '../../convex/_generated/dataModel'

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseCompositionSpec = (
  value: unknown,
): Record<string, unknown> | null => {
  if (typeof value !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

const isSourceFile = (path: string): boolean =>
  /\.(?:[cm]?[jt]sx?)$/.test(path) &&
  !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path)

const collectSourceFiles = (path: string): string[] => {
  if (!existsSync(path)) return []
  const stat = statSync(path)
  if (stat.isFile()) return isSourceFile(path) ? [path] : []
  if (!stat.isDirectory()) return []
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    collectSourceFiles(join(path, entry.name)),
  )
}

const captureSourceFingerprint = (): {
  sha256: string
  files: string[]
} => {
  const files = [
    'scripts/bench/bench-sitegen.ts',
    ...collectSourceFiles('src/features/generation'),
    ...collectSourceFiles('src/lib'),
    ...collectSourceFiles('src/shared'),
    ...collectSourceFiles('packages/ship-fast-engine/src'),
    'bun.lock',
    'tsconfig.json',
    'tsconfig.typecheck.json',
  ]
    .filter(existsSync)
    .sort()
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(file).update('\0').update(readFileSync(file)).update('\0')
  }
  return { sha256: hash.digest('hex'), files }
}

const captureGitMetadata = (): {
  revision: string | null
  dirtyFiles: Array<{
    status: string
    path: string
    previousPath?: string
  }> | null
} => {
  try {
    const revision = execFileSync(
      'rtk',
      ['proxy', 'git', 'rev-parse', 'HEAD'],
      { encoding: 'utf8', timeout: 2_000 },
    ).trim()
    const status = execFileSync(
      'rtk',
      [
        'proxy',
        'git',
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
      ],
      { encoding: 'utf8', timeout: 2_000 },
    )
    const records = status.split('\0').filter((record) => record.length > 0)
    const dirtyFiles: Array<{
      status: string
      path: string
      previousPath?: string
    }> = []
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index]
      if (!record) continue
      const statusCode = record.slice(0, 2)
      const path = record.slice(3)
      if (statusCode.includes('R') || statusCode.includes('C')) {
        const previousPath = records[index + 1]
        if (previousPath !== undefined) index += 1
        dirtyFiles.push({ status: statusCode, path, previousPath })
      } else {
        dirtyFiles.push({ status: statusCode, path })
      }
    }
    return { revision, dirtyFiles }
  } catch {
    return { revision: null, dirtyFiles: null }
  }
}

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, '').split('=')
    return [k, rest.join('=')]
  }),
)

const promptArg = args.get('prompt') ?? ''
const prompt = existsSync(promptArg)
  ? readFileSync(resolve(promptArg), 'utf8').trim()
  : promptArg
const out = args.get('out') ?? `/tmp/mercury-bench-${Date.now()}.html`
const gitMetadata = captureGitMetadata()
const sourceFingerprint = captureSourceFingerprint()

if (!prompt) {
  console.error('missing --prompt=<file|text>')
  process.exit(1)
}

let captured = ''
let meta: Record<string, unknown> = {}
const startedAt = new Date().toISOString()
const t0 = performance.now()

const result = await runPlaygroundGeneration({
  sessionId: `bench-${Date.now()}` as Id<'sessions'>,
  prompt,
  // production passes the session's resolved language; without it every
  // non-English brief was benchmarked as English
  preferredLanguage: args.get('lang') || undefined,
  promptStyle: 'art-director',
  appOrigin: 'http://localhost:3000',
  runBackgroundTasks: false,
  // engine A/B arm: --fanout runs the experimental parallel part generation
  fanout: args.has('fanout'),
  persistence: {
    completeGeneration: async (input) => {
      captured = input.source ?? ''
      meta = {
        siteSpecJson: input.siteSpecJson,
        compositionSpecJson: input.compositionSpecJson,
        usage: input.usage,
      }
      return { previewVersion: 1 }
    },
    failGeneration: async (input) => {
      console.error('[bench] FAIL:', input.message)
    },
  },
})

const wallMs = Math.round(performance.now() - t0)
writeFileSync(out, captured)
const compositionSpec = parseCompositionSpec(meta.compositionSpecJson)
const sidecarPath = `${out}.bench.json`
writeFileSync(
  sidecarPath,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      startedAt,
      finishedAt: new Date().toISOString(),
      prompt,
      promptSha256: sha256(prompt),
      git: gitMetadata,
      sourceFingerprint,
      status: result.status,
      wallMs,
      outputPath: resolve(out),
      outputBytes: Buffer.byteLength(captured),
      outputSha256: sha256(captured),
      usage: meta.usage ?? null,
      compositionSpec,
      timings: compositionSpec?.sffTimings ?? null,
      inlineScriptsParse: htmlScriptsParse(captured),
    },
    null,
    2,
  )}\n`,
)
console.log(
  `\n[bench] status=${result.status} wall=${(wallMs / 1000).toFixed(1)}s bytes=${captured.length} → ${out}`,
)
console.log(`[bench] metadata → ${sidecarPath}`)
if (meta.usage) console.log('[bench] usage:', JSON.stringify(meta.usage))
if (compositionSpec) {
  console.log(
    '[bench] timings:',
    JSON.stringify(compositionSpec.sffTimings),
    '| kind:',
    compositionSpec.siteKind,
    '| narrative:',
    compositionSpec.visualNarrative,
  )
}
// End the standalone harness after its output and metadata have been captured.
setTimeout(() => process.exit(result.status === 'completed' ? 0 : 1), 500)
