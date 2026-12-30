import { describe, expect, it } from 'vite-plus/test'

import {
  AGENT_TOOLING_DIRS,
  AGENT_TOOLING_SUBDIRS,
  FORBIDDEN_PATHS,
  PUBLIC_BINARY,
  REQUIRED,
  findViolations,
  isAgentTooling,
} from './verify-repo-hygiene.mjs'

/**
 * The hygiene gate forbids agent *runtime* directories from coming back, with one
 * deliberate exception: project-level skills and slash commands are checked in
 * so the whole team gets the same agent behaviour from a clean clone.
 *
 * These tests pin that boundary. The exception is easy to over-broaden by one
 * careless edit (which would let hooks and local settings back in) or to
 * under-broaden (which would block the team from shipping agent tooling at all).
 */

const blocked = (file: string) =>
  !isAgentTooling(file) && FORBIDDEN_PATHS.some((rule) => rule.test(file))

describe('agent tooling is allowed', () => {
  it.each([
    '.claude/skills/logrocket-replay/SKILL.md',
    '.claude/skills/logrocket-replay/scripts/logrocket.mjs',
    '.claude/commands/logrocket-stats.md',
    '.agents/skills/logrocket-replay/SKILL.md',
    '.agents/commands/logrocket-visual.md',
    '.codex/commands/deploy.md',
    '.opencode/commands/logrocket-stats.md',
    '.opencode/skills/logrocket-replay/SKILL.md',
    '.zcode/commands/logrocket-stats.md',
    '.zcode/skills/logrocket-replay/SKILL.md',
  ])('%s is not forbidden', (file) => {
    expect(isAgentTooling(file)).toBe(true)
    expect(blocked(file)).toBe(false)
  })

  it('exposes the allowlist as data, not as duplicated inline regexes', () => {
    expect(AGENT_TOOLING_DIRS).toEqual([
      '.claude',
      '.agents',
      '.codex',
      '.opencode',
      '.zcode',
    ])
    expect(AGENT_TOOLING_SUBDIRS).toEqual(['skills', 'commands'])
  })
})

describe('agent runtime state stays forbidden', () => {
  it.each([
    '.claude/hooks/git-guard.sh',
    '.claude/settings.json',
    '.claude/settings.local.json',
    '.agents/rules/secret.md',
    // Cursor was dropped from the project, so the whole directory stays forbidden.
    '.cursor/mcp.json',
    '.cursor/commands/logrocket-stats.md',
    '.cursor/skills/review/SKILL.md',
    '.codex/config.toml',
    '.opencode/config.jsonc',
    '.opencode/plugins/x.ts',
    '.claude/skills',
    '.claude/skills-evil/x.md',
    '.claude/commandsx/a.md',
  ])('%s is still forbidden', (file) => {
    expect(isAgentTooling(file)).toBe(false)
    expect(blocked(file)).toBe(true)
  })

  it('covers every declared agent directory', () => {
    for (const dir of AGENT_TOOLING_DIRS) {
      expect(blocked(`${dir}/hooks/x.sh`)).toBe(true)
      expect(blocked(`${dir}/skills/x/SKILL.md`)).toBe(false)
    }
  })
})

describe('previously purged paths stay purged', () => {
  it.each([
    'CLAUDE.md',
    '.env',
    '.env.local',
    '.trash/x',
    'decks/x',
    'sessions/x',
    'artifacts/x',
    'packages/reviews-kits/x',
    '__fixtures__/x',
  ])('%s is forbidden', (file) => {
    expect(blocked(file)).toBe(true)
  })
})

describe('findViolations', () => {
  it('returns nothing for a clean tracked agent skill', () => {
    expect(
      findViolations('.claude/skills/x/SKILL.md', [
        '.claude/skills/x/SKILL.md',
      ]),
    ).toEqual([])
  })

  it('flags a forbidden agent runtime file', () => {
    expect(findViolations('.claude/settings.json', [])).toContain(
      'forbidden-path: .claude/settings.json',
    )
  })

  it('flags binary junk in public/', () => {
    expect(findViolations('public/model.glb', [])).toContain(
      'public-binary: public/model.glb',
    )
    expect(findViolations('public/model.glb', [])).not.toContain(
      'forbidden-path: public/model.glb',
    )
  })

  it('does not flag ordinary web assets in public/', () => {
    expect(findViolations('public/logo.svg', [])).toEqual([])
  })

  it('reports a required file as missing when absent from the tracked list', () => {
    expect(findViolations('AGENTS.md', [])).toContain(
      'required-missing: AGENTS.md',
    )
    expect(findViolations('AGENTS.md', ['AGENTS.md'])).toEqual([])
  })
})

describe('rule table integrity', () => {
  it('keeps every required file a plain repo-root path', () => {
    expect(REQUIRED).toEqual(['README.md', 'AGENTS.md'])
    for (const file of REQUIRED) expect(file).not.toMatch(/\//)
  })

  it('exposes a public-binary rule that is anchored to public/', () => {
    expect(PUBLIC_BINARY.test('public/a.woff2')).toBe(true)
    expect(PUBLIC_BINARY.test('src/a.woff2')).toBe(false)
  })

  it('does not duplicate the agent directories inside FORBIDDEN_PATHS', () => {
    for (const dir of AGENT_TOOLING_DIRS) {
      const literal = new RegExp(`^\\${dir}/`)
      expect(
        FORBIDDEN_PATHS.some((rule) => rule.source === literal.source),
      ).toBe(false)
    }
  })
})
