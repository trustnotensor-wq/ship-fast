import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { AGENT_COMMAND_TARGETS } from '../agent-commands.mjs'

/**
 * The LogRocket slash commands are checked into one directory per agent, because
 * each agent reads a different path and understands different frontmatter:
 *
 *   .claude/commands/    Claude Code — `name`, `argument-hint`
 *   .opencode/commands/  opencode    — no `name`, `subtask`
 *   .zcode/commands/     ZCode       — no `name`, `argument-hint`
 *
 * Cursor is intentionally not a target: the team does not use it.
 *
 * Maintaining several copies is only safe if drift is impossible. These tests
 * are the guard: a variant that is hand-edited instead of regenerated fails here
 * rather than silently giving one agent different behaviour from the others.
 */

const ROOT = join(import.meta.dirname, '..', '..')
const CANONICAL_DIR = '.claude/commands'
const COMMAND_NAMES = [
  'logrocket-stats',
  'logrocket-debugall',
  'logrocket-visual',
  'logrocket-fix',
]

function split(raw: string) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) throw new Error('missing frontmatter')
  const fields: Record<string, string> = {}
  for (const line of match[1]!.split('\n')) {
    const kv = line.match(/^([a-zA-Z_-]+):\s*(.*)$/)
    if (kv) fields[kv[1]!] = kv[2]!.trim().replace(/^["']|["']$/g, '')
  }
  return { fields, body: raw.slice(match[0].length) }
}

const read = (dir: string, name: string) =>
  readFileSync(join(ROOT, dir, `${name}.md`), 'utf8')

/**
 * Normalize before comparing.
 *
 * The repo formatter skips dotfile directories, so `.claude/commands/` is never
 * formatted while `.opencode/commands/` and `.cursor/commands/` always are. That
 * means the canonical body and its generated copies can never be byte-identical:
 * the formatter rewrites `*emphasis*` to `_emphasis_` in the copies only.
 *
 * So we compare the *instructions*, not the layout: collapse whitespace runs and
 * drop `*` / `_` emphasis delimiters. Both are presentation decisions. Anything
 * that changes a word, a flag, a path, a URL or a step still fails the test,
 * which is what this guard is for.
 */
const normalize = (body: string) =>
  body
    // Markdown table rules and column padding, collapsed on the RAW text before
    // whitespace is squeezed: the formatter rewrites `|---|---|` as either
    // `|------|------|` or `| --- | --- |`, and only the raw form still has the
    // dashes adjacent to the pipes. Requires two or more dashes per cell, so
    // `| P0 | P1 |` data rows and flags like `--env` are untouched.
    .replace(/\|\s*-{2,}\s*(?:\|\s*-{2,}\s*)*\|/g, '|')
    // Emphasis delimiters: the formatter rewrites *x* to _x_ in the copies only.
    .replace(/[*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const bodyOf = (raw: string) => normalize(split(raw).body)

describe('every agent has every command', () => {
  it.each(COMMAND_NAMES)('%s exists for each agent', (name) => {
    for (const target of AGENT_COMMAND_TARGETS) {
      expect(() => read(target.dir, name)).not.toThrow()
    }
  })
})

describe('instruction bodies match across agents', () => {
  it.each(COMMAND_NAMES)('%s has not drifted', (name) => {
    const canonical = bodyOf(read(CANONICAL_DIR, name))
    expect(canonical.length).toBeGreaterThan(500)
    for (const target of AGENT_COMMAND_TARGETS) {
      expect(
        bodyOf(read(target.dir, name)),
        `${target.dir}/${name}.md drifted`,
      ).toBe(canonical)
    }
  })
})

describe('descriptions match across agents', () => {
  it.each(COMMAND_NAMES)('%s keeps one description', (name) => {
    const expected = split(read(CANONICAL_DIR, name)).fields.description
    expect(expected).toBeTruthy()
    for (const target of AGENT_COMMAND_TARGETS) {
      expect(split(read(target.dir, name)).fields.description, target.dir).toBe(
        expected,
      )
    }
  })
})

describe('per-agent frontmatter is correct', () => {
  it.each(COMMAND_NAMES)(
    '%s declares name + argument-hint for Claude Code',
    (name) => {
      const { fields } = split(read(CANONICAL_DIR, name))
      expect(fields.name).toBe(name)
      expect(fields['argument-hint']).toBeTruthy()
    },
  )

  it.each(COMMAND_NAMES)(
    '%s omits name and sets subtask for opencode',
    (name) => {
      const { fields } = split(read('.opencode/commands', name))
      // opencode derives the command name from the filename; an unknown `name`
      // key is ignored, but `argument-hint` is a Claude-only field.
      expect(fields.name).toBeUndefined()
      expect(fields['argument-hint']).toBeUndefined()
      expect(fields.subtask).toBe('true')
    },
  )

  it.each(COMMAND_NAMES)(
    '%s omits name and keeps argument-hint for ZCode',
    (name) => {
      const canonical = split(read(CANONICAL_DIR, name)).fields
      const { fields } = split(read('.zcode/commands', name))
      // ZCode also derives the command name from the filename and substitutes
      // $1/$2 like Claude Code, so the hint is kept and `name`/`subtask` are
      // not emitted.
      expect(fields.name).toBeUndefined()
      expect(fields.subtask).toBeUndefined()
      expect(fields.description).toBe(canonical.description)
      expect(fields['argument-hint']).toBe(canonical['argument-hint'])
    },
  )

  it('does not ship Cursor config the team does not use', () => {
    expect(AGENT_COMMAND_TARGETS.map((t) => t.dir)).not.toContain(
      '.cursor/commands',
    )
  })
})

describe('every command pins the environment requirement', () => {
  it.each(COMMAND_NAMES)('%s refuses to guess staging vs prod', (name) => {
    // Collapse whitespace: these are prose files, so a phrase can straddle a
    // line wrap ("never\nguess"). Asserting on the raw text would make this
    // test fail on a reformat, which is noise, not a regression.
    const body = bodyOf(read(CANONICAL_DIR, name)).replace(/\s+/g, ' ')
    expect(body).toContain('--env')
    expect(body).toMatch(/\bask\b/i)
    expect(body).toMatch(/never guess|do not guess/i)
  })
})
