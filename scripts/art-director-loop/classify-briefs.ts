/**
 * classify-briefs — run sitegen's real category decision (decide → Jev) over
 * the unique bench briefs, so the loop can train and hold out within ONE
 * rubric category. Prints `<category>\t<manifest file>\t<brief…>`.
 *
 *   bun --env-file=.env.local scripts/art-director-loop/classify-briefs.ts
 */
import { readFileSync } from 'node:fs'
import { prepareSiteGeneration } from '@/features/generation/sitegen/index'

const seen = new Set<string>()
const rows = readFileSync('scripts/bench/manifest-120.tsv', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const tab = line.indexOf('\t')
    return { file: line.slice(0, tab), prompt: line.slice(tab + 1).trim() }
  })
  .filter((r) => (seen.has(r.prompt) ? false : (seen.add(r.prompt), true)))

const out: string[] = []
let cursor = 0
const worker = async () => {
  while (cursor < rows.length) {
    const row = rows[cursor++]
    const prepared = await prepareSiteGeneration(row.prompt)
    const category = prepared.ok
      ? String(prepared.decision.meta.category || 'other')
      : 'error'
    out.push(`${category}\t${row.file}\t${row.prompt.slice(0, 80)}`)
  }
}
await Promise.all(Array.from({ length: 6 }, worker))
console.log(out.sort().join('\n'))
process.exit(0)
