#!/usr/bin/env bun
/**
 * Repo hygiene gate — prevents regressions of every cleanup class we have
 * already done: dead vendored dirs, agent-runtime folders, machine-local
 * absolute paths, committed env files, and binary junk in public/.
 * Runs in the pre-commit hook and in CI (`verify:hygiene`).
 */
import { execSync } from 'node:child_process'

const tracked = execSync('git ls-files', { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)

const violations = []
const flag = (rule, file) => violations.push(`${rule}: ${file}`)

// ── 1. Forbidden tracked paths ───────────────────────────────────────────
// Directories/files that were deleted or history-purged — they must never
// come back under any branch.
//
// Agent *tooling* is the one deliberate exception: the AGENT_TOOLING_DIRS
// `skills/` and `commands/` are checked in on purpose so the whole team gets
// the same project-level skills and slash commands from a clean clone. Every
// other path under those directories (hooks, settings, local runtime state)
// stays forbidden, so agent-runtime junk still cannot come back.
// See .claude/skills/logrocket-replay/ for the worked example.
// Agent *tooling* is the one deliberate exception. Project-level skills and
// slash commands are checked in on purpose so the whole team gets the same
// agent behaviour from a clean clone, without a global install and without an
// MCP server resident in every session. Everything else under those directories
// (hooks, settings, local runtime state, caches) stays forbidden, so the agent
// runtime junk this gate was written to purge still cannot come back.
export const AGENT_TOOLING_DIRS = [
  '.claude',
  '.agents',
  '.codex',
  '.opencode',
  '.zcode',
]
export const AGENT_TOOLING_SUBDIRS = ['skills', 'commands']

/** True for a checked-in project skill or slash command. */
export function isAgentTooling(file) {
  // Requires the trailing slash: git tracks files, so a bare `.claude/skills`
  // path is a *file* named "skills", not a skill directory.
  return AGENT_TOOLING_DIRS.some((dir) =>
    AGENT_TOOLING_SUBDIRS.some((sub) => file.startsWith(`${dir}/${sub}/`)),
  )
}

/** Forbidden unless it is deliberate agent tooling. */
const agentDirRule = (dir) =>
  new RegExp(
    `^${dir.replace('.', '\\.')}/(?!(?:${AGENT_TOOLING_SUBDIRS.join('|')})/)`,
  )

export const FORBIDDEN_PATHS = [
  ...AGENT_TOOLING_DIRS.map(agentDirRule),
  // The team does not use Cursor, so the whole directory is purged like any other
  // deleted vendor dir -- not merely exempt from the tooling allowlist above.
  // Without this, dropping it from AGENT_TOOLING_DIRS would silently make
  // .cursor/** unrestricted.
  /^\.cursor\//,
  /^\.trash\//,
  /^deck-work\//,
  /^decks\//,
  /^dogfood-output\//,
  /^sessions\//,
  /^exports\//,
  /^artifacts\//,
  /^bench\//,
  /^__fixtures__\//,
  /^vanilla\//,
  /^medusa-backend\//,
  /^wasm-particles\//,
  /^playground-engine-ui/,
  /^plan\//,
  /^scratch-/,
  /^CLAUDE\.md$/,
  /^main\.py$/,
  /^pyproject\.toml$/,
  /^uv\.lock$/,
  /^\.python-version$/,
  /^next-env\.d\.ts$/,
  /^\.env/,
  /\.pixel-bak\./,
  /^packages\/reviews-kits\//,
  /^packages\/ship-fast-blocks\//,
]

// ── 2. Binary junk in public/ ────────────────────────────────────────────
// Anything servable must be intentional web assets — heavyweight binaries
// (3D models, fonts, decks, docs, video) do not belong in the deploy bundle.
export const PUBLIC_BINARY =
  /^public\/.*\.(glb|gltf|ttf|otf|woff2?|pptx|pdf|zip|mp4|mov)$/i

// ── 3. Required files ────────────────────────────────────────────────────
export const REQUIRED = ['README.md', 'AGENTS.md']

/** Pure rule evaluation for one tracked path. Returns violation strings. */
export function findViolations(file, trackedFiles) {
  const out = []
  if (!isAgentTooling(file)) {
    for (const rule of FORBIDDEN_PATHS) {
      if (rule.test(file)) {
        out.push(`forbidden-path: ${file}`)
        break
      }
    }
  }
  if (PUBLIC_BINARY.test(file)) out.push(`public-binary: ${file}`)
  if (REQUIRED.includes(file) && !trackedFiles.includes(file)) {
    out.push(`required-missing: ${file}`)
  }
  return out
}

for (const file of tracked) {
  for (const violation of findViolations(file, tracked))
    flag(violation.split(': ')[0], file)
}

// ── 4. Machine-local absolute paths in file contents ─────────────────────
// /Users/<name>/... and /home/<name>/... inside tracked files break every
// other checkout. Scan text files only (git grep -I).
const ALLOW_SELF = 'scripts/verify/verify-repo-hygiene.mjs'
let pathHits = ''
try {
  // Boundary: the leading slash must NOT be mid-path (alnum/_/- before it) —
  // this excludes aliases like `@/features/home/…` but still catches
  // `/Users/x/…` at value start and inside `file:///Users/…` URLs.
  pathHits = execSync(
    `git grep -nIE '(^|[^A-Za-z0-9_-])/(Users|home)/[A-Za-z0-9._-]+/' -- . ':(exclude)${ALLOW_SELF}' || true`,
    { encoding: 'utf8', shell: '/bin/bash' },
  )
} catch {
  /* no matches → git grep exits nonzero, guarded by || true */
}
for (const line of pathHits.split('\n')) {
  if (line.trim()) flag('machine-local-path', line.trim())
}

if (violations.length > 0) {
  console.error(`Repo hygiene check failed (${violations.length} violations):`)
  for (const v of violations.slice(0, 50)) console.error(`  - ${v}`)
  if (violations.length > 50)
    console.error(`  … and ${violations.length - 50} more`)
  process.exit(1)
}
console.log(`Repo hygiene OK — ${tracked.length} tracked files scanned.`)
