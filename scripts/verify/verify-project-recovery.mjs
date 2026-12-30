#!/usr/bin/env node
/**
 * Customer-project recovery drill.
 *
 * Takes a Convex snapshot ZIP, picks a representative project, extracts it in
 * isolation, and reports whether that project is actually recoverable — not
 * merely whether the restore command exited zero.
 *
 *   bunx convex export --path snapshot.zip          # with a prod deploy key
 *   node scripts/verify/verify-project-recovery.mjs --snapshot snapshot.zip
 *
 * Read-only with respect to every deployment: it never imports anything. The
 * import half of the runbook is an operator action, documented in
 * docs/RECOVERY-RUNBOOK.md, because it overwrites data.
 *
 * The snapshot contains real customer prompts. Delete it when the drill is
 * finished; this script never copies it anywhere.
 */
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  evaluateRecoveredProject,
  extractProjectBundle,
  pickRepresentativeSession,
} from '../recovery-oracles.mjs'

const argv = process.argv.slice(2)
const flagValue = (name) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? undefined : argv[index + 1]
}

const snapshotPath = flagValue('snapshot')
if (snapshotPath === undefined) {
  console.error('usage: verify-project-recovery.mjs --snapshot <snapshot.zip>')
  process.exit(2)
}

const workdir = mkdtempSync(join(tmpdir(), 'ship-fast-recovery-'))
try {
  execFileSync('unzip', ['-q', '-o', snapshotPath, '-d', workdir], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  const tables = {}
  for (const entry of readdirSync(workdir)) {
    const documents = join(workdir, entry, 'documents.jsonl')
    try {
      if (!statSync(documents).isFile()) continue
    } catch {
      continue
    }
    tables[entry] = readFileSync(documents, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line))
  }

  const snapshotBytes = statSync(snapshotPath).size
  console.log(`\n── Snapshot`)
  console.log(`  file       ${snapshotPath}`)
  console.log(`  size       ${snapshotBytes.toLocaleString()} bytes`)
  console.log(`  tables     ${Object.keys(tables).length}`)
  console.log(`  sessions   ${(tables.sessions ?? []).length}`)

  const session = pickRepresentativeSession(tables)
  if (session === null) {
    console.error('\n  ✗ no project in this snapshot completed a generation')
    process.exit(1)
  }

  const bundle = extractProjectBundle(tables, session._id)
  const report = evaluateRecoveredProject(bundle)

  console.log(`\n── Representative project`)
  console.log(`  session    ${session._id}`)
  console.log(`  owner      ${session.userId ?? '(anonymous)'}`)
  console.log(`  private    ${session.isPrivate}`)

  console.log(`\n── Recovery oracles`)
  for (const entry of report.checks) {
    console.log(
      `  ${entry.ok ? '✓' : '✗'} ${entry.name.padEnd(34)} ${entry.detail}`,
    )
  }

  console.log(`\n── Result`)
  if (!report.ok) {
    console.log(
      '  ✗ representative project is NOT recoverable from this snapshot',
    )
    process.exit(1)
  }
  console.log('  ✓ representative project recovers intact and single-tenant')
} finally {
  rmSync(workdir, { recursive: true, force: true })
}
