/**
 * judge-export — run the production LLM vision judge over a folder of exported
 * preview screenshots listed in a TSV manifest (filename<TAB>prompt).
 *
 *   bun --env-file=.env.local scripts/bench/judge-export.ts \
 *     --images=$HOME/Downloads/ship-fast-images \
 *     --manifest=scripts/bench/manifest-120.tsv \
 *     --out=scripts/bench/results/baseline-120.json
 *
 * Optional: --concurrency=4 --limit=N --only=<filename-substring>
 *           --provider=moonshot|wafer --model=<id>
 *
 * Output JSON: per-image verdicts (score, findings, suggestion) plus an
 * aggregate summary (mean, distribution, fail counts per directive). Missing
 * images and skipped judgments are recorded, never thrown.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { judgeGeneratedPreview } from '@/features/generation/server/llm-vision-judge'
import type { LlmVisionJudgeResult } from '@/features/generation/server/llm-vision-judge'

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, '').split('=')
    return [k, rest.join('=')]
  }),
)

const imagesDir = resolve(
  (args.get('images') ?? '~/Downloads/ship-fast-images').replace(
    /^~/,
    homedir(),
  ),
)
const manifestPath = resolve(
  args.get('manifest') ?? 'scripts/bench/manifest-120.tsv',
)
const outPath = resolve(
  args.get('out') ?? 'scripts/bench/results/baseline-120.json',
)
const concurrency = Math.max(1, Number(args.get('concurrency') ?? '4'))
const limit = args.has('limit') ? Number(args.get('limit')) : Infinity
const only = args.get('only') ?? ''
// --provider=wafer --model=Kimi-K3 when the Kimi coding key's 5-hour quota
// is spent (it answers http_403 access_terminated_error)
const provider = args.get('provider') === 'wafer' ? 'wafer' : 'moonshot'
const model = args.get('model') ?? (provider === 'wafer' ? 'Kimi-K3' : 'k3')

type ManifestRow = { file: string; prompt: string }

const rows: ManifestRow[] = readFileSync(manifestPath, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => {
    const tab = line.indexOf('\t')
    return { file: line.slice(0, tab), prompt: line.slice(tab + 1) }
  })
  .filter((r) => r.file.length > 0 && r.prompt.length > 0)
  .filter((r) => (only ? r.file.includes(only) : true))
  .slice(0, limit)

console.log(`judging ${rows.length} exports from ${imagesDir}`)

type RowResult = ManifestRow & {
  result: LlmVisionJudgeResult
  ms: number
}

async function judgeRow(row: ManifestRow): Promise<RowResult> {
  const t0 = Date.now()
  const path = join(imagesDir, row.file)
  if (!existsSync(path)) {
    return {
      ...row,
      result: { status: 'skipped', reason: 'missing_image' },
      ms: 0,
    }
  }
  const png = new Uint8Array(readFileSync(path))
  // The judge occasionally answers with non-JSON prose; one retry recovers
  // most of those instead of burning a manifest row on 'unparsed_response'.
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await judgeGeneratedPreview({
      sessionId: 'bench-export',
      prompt: row.prompt,
      png,
      config: { enabled: true, provider, model },
    })
    if (result.status === 'judged' || result.reason !== 'unparsed_response') {
      return { ...row, result, ms: Date.now() - t0 }
    }
  }
  return {
    ...row,
    result: { status: 'skipped', reason: 'unparsed_response' },
    ms: Date.now() - t0,
  }
}

const results: RowResult[] = []
let cursor = 0
async function worker() {
  while (cursor < rows.length) {
    const row = rows[cursor++]
    const r = await judgeRow(row)
    results.push(r)
    const tag =
      r.result.status === 'judged'
        ? `score=${r.result.verdict.score}`
        : `skipped:${r.result.status === 'skipped' ? r.result.reason : '?'}`
    console.log(`[${results.length}/${rows.length}] ${r.file} ${tag} ${r.ms}ms`)
  }
}
await Promise.all(Array.from({ length: concurrency }, worker))

const judged = results.filter((r) => r.result.status === 'judged')
const scores = judged.map((r) =>
  r.result.status === 'judged' ? r.result.verdict.score : 0,
)
const directiveFails = new Map<string, number>()
for (const r of judged) {
  if (r.result.status !== 'judged') continue
  for (const f of r.result.verdict.findings) {
    if (f.verdict === 'fail') {
      directiveFails.set(
        f.directive,
        (directiveFails.get(f.directive) ?? 0) + 1,
      )
    }
  }
}

const summary = {
  total: results.length,
  judged: judged.length,
  skipped: results.length - judged.length,
  meanScore:
    scores.length > 0
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) /
        100
      : null,
  distribution: scores.reduce<Record<string, number>>((acc, s) => {
    acc[String(s)] = (acc[String(s)] ?? 0) + 1
    return acc
  }, {}),
  directiveFailCounts: Object.fromEntries(
    [...directiveFails.entries()].sort((a, b) => b[1] - a[1]),
  ),
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2))
console.log('summary:', JSON.stringify(summary, null, 2))
console.log('done →', outPath)
