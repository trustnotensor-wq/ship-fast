/**
 * measure -> repair -> measure, until the browser reports nothing or the turn
 * budget is spent. The loop terminates on evidence, not on a rule matching.
 *
 *   S=<scratch> OPENROUTER_API_KEY=... node scripts/responsive-loop/run.mjs <file.html>...
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'

import { repairOnce } from './repair.mjs'

const S = process.env.S
const MODEL = process.env.PLAYGROUND_MODEL || 'google/gemini-3.1-flash-lite'
const VIEWPORT = Number(process.env.LOOP_VIEWPORT || 390)
const MAX_TURNS = Number(process.env.LOOP_TURNS || 3)
const SESSION = process.env.LOOP_SESSION || 'main'
const MEASURE = readFileSync(new URL('./measure.js', import.meta.url), 'utf8')

const browser = (...args) =>
  execFileSync('agent-browser', ['--headed', '--session', SESSION, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })

const measure = (path) => {
  browser('open', `file://${path}`)
  execFileSync('sleep', ['2'])
  const raw = browser('eval', MEASURE)
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)
  return JSON.parse(json)
}

browser('set', 'viewport', String(VIEWPORT), '844')

const summary = []
for (const file of process.argv.slice(2)) {
  const name = basename(file, '.html')
  // Hill-climb with rejection. A repair turn can make the page worse — one run
  // went 1 finding -> 7 -> 1 -> 5 by always building on the newest attempt.
  // Each turn therefore repairs the best state seen so far, and a result is
  // adopted only if it strictly reduces the finding count, so the loop can
  // stall but never regress.
  let best = { path: file, report: measure(file) }
  const turns = []
  const rejected = []
  for (let turn = 1; turn <= MAX_TURNS && !best.report.clean; turn += 1) {
    const before = best.report.findings.length
    const repaired = await repairOnce({
      html: readFileSync(best.path, 'utf8'),
      findings: best.report.findings,
      viewport: best.report.viewport,
      model: MODEL,
      apiKey: process.env.OPENROUTER_API_KEY,
      rejected,
    }).catch(() => null)
    if (!repaired) {
      turns.push(`t${turn}:request-failed`)
      break
    }
    const candidatePath = `${S}/loop/${name}.t${turn}.html`
    writeFileSync(candidatePath, repaired.html)
    const candidate = measure(candidatePath)
    const adopted = candidate.findings.length < before
    if (adopted) best = { path: candidatePath, report: candidate }
    else rejected.push(candidate.findings)
    turns.push(
      `t${turn}:${before}->${candidate.findings.length}${adopted ? '' : '(rejected)'}`,
    )
  }
  const report = best.report
  summary.push({
    name,
    clean: report.clean,
    remaining: report.findings.length,
    turns: turns.join(' '),
  })
  console.log(JSON.stringify(summary.at(-1)))
}
const cleaned = summary.filter((s) => s.clean).length
console.log(`\nconverged ${cleaned}/${summary.length}`)
