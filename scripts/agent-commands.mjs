#!/usr/bin/env bun
/**
 * Generate the per-agent variants of the LogRocket slash commands.
 *
 * Each agent reads a different directory and understands different frontmatter:
 *
 *   .claude/commands/    Claude Code  — `name`, `argument-hint`, `allowed-tools`
 *   .opencode/commands/  opencode     — no `name` (filename is the name);
 *                                     `agent`, `model`, `subtask`
 *   .zcode/commands/     ZCode        — no `name` (filename is the name);
 *                                     `description`, `argument-hint`
 *
 * Cursor is deliberately absent: the team does not use it, so carrying config for
 * it is bloat. Re-add `.cursor/commands` here if that ever changes.
 *
 * The instruction body must stay byte-identical across all three, otherwise the
 * commands silently diverge and the team gets different behaviour per agent.
 * `scripts/verify/verify-agent-command-parity.test.ts` enforces that.
 *
 * Run: bun scripts/agent-commands.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CANONICAL = join(ROOT, '.claude/commands')

/**
 * opencode runs commands in a subagent by default when `subtask: true`, which is
 * what we want: a replay analysis issues dozens of tool calls and must not
 * flood the primary context.
 */
export const AGENT_COMMAND_TARGETS = [
  { dir: '.opencode/commands', subtask: true },
  // ZCode substitutes $1/$2/$ARGUMENTS like Claude, so the argument hint stays.
  { dir: '.zcode/commands', argumentHint: true },
]

function parseFrontmatter(raw) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) throw new Error('command file has no YAML frontmatter')
  const fields = {}
  for (const line of match[1].split('\n')) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/)
    if (kv) fields[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '')
  }
  return { fields, body: raw.slice(match[0].length) }
}

/**
 * Emit YAML the way the repo formatter wants it, so regenerating never produces a
 * file the pre-commit format check then rejects. Single quotes, with embedded
 * single quotes doubled per YAML rules.
 */
const yamlString = (value) => `'${value.replace(/'/g, "''")}'`

const serialize = (fields) =>
  `---\n${Object.entries(fields)
    .map(
      ([k, v]) => `${k}: ${typeof v === 'boolean' ? String(v) : yamlString(v)}`,
    )
    .join('\n')}\n---\n`

export function build() {
  const names = [
    'logrocket-stats',
    'logrocket-debugall',
    'logrocket-visual',
    'logrocket-fix',
  ]
  const written = []
  for (const name of names) {
    const raw = readFileSync(join(CANONICAL, `${name}.md`), 'utf8')
    const { fields, body } = parseFrontmatter(raw)
    const description = fields.description
    if (!description) throw new Error(`${name}.md has no description`)

    for (const target of AGENT_COMMAND_TARGETS) {
      const out = join(ROOT, target.dir)
      mkdirSync(out, { recursive: true })
      const file = join(out, `${name}.md`)
      // Both opencode and ZCode derive the command name from the filename, so
      // neither gets a `name` key. opencode adds `subtask`; ZCode keeps the
      // `argument-hint` because it substitutes $1/$2 just like Claude Code.
      const fm = target.subtask
        ? serialize({ description, subtask: true })
        : target.argumentHint
          ? serialize({
              description,
              'argument-hint': fields['argument-hint'],
            })
          : serialize({ description })
      writeFileSync(file, fm + body)
      written.push(file)
    }
  }
  return written
}

if (import.meta.main) {
  const written = build()
  for (const file of written)
    console.log(`wrote ${file.replace(`${ROOT}/`, '')}`)
}
