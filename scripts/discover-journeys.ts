#!/usr/bin/env bun
/**
 * discover-journeys.ts
 *
 * Crawls a live web app with agent-browser, discovers user journeys
 * (page transitions via links/buttons), and emits candidate Maestro Web
 * YAML flows to tests/maestro/discovered/<product>/ for human review.
 *
 * Usage:
 *   bun scripts/discover-journeys.ts --url http://localhost:3000 --product ship-fast
 *   bun scripts/discover-journeys.ts --url https://ship-fast.ai --product ship-fast --depth 3
 *
 * Output: tests/maestro/discovered/<product>/<journey-name>.yaml
 *
 * Each emitted flow is a candidate — review it, then promote to
 * tests/maestro/flows/<product>/ to include it in CI journey gates.
 */

import { parseArgs } from 'node:util'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'

// ─── CLI args ────────────────────────────────────────────────────────────────

const { values: args } = parseArgs({
  options: {
    url: { type: 'string' },
    product: { type: 'string', default: 'ship-fast' },
    depth: { type: 'string', default: '2' },
    session: { type: 'string', default: 'discover' },
    'max-pages': { type: 'string', default: '15' },
    help: { type: 'boolean', default: false },
  },
  strict: true,
})

if (args.help || !args.url) {
  console.error(
    `Usage: bun scripts/discover-journeys.ts --url <url> --product <name> [--depth N] [--max-pages N]`,
  )
  process.exit(args.help ? 0 : 1)
}

const START_URL = args.url!
const PRODUCT = args.product!
const MAX_DEPTH = parseInt(args.depth!, 10)
const MAX_PAGES = parseInt(args['max-pages']!, 10)
const SESSION = args.session!
const OUTPUT_DIR = join(
  process.cwd(),
  'tests',
  'maestro',
  'discovered',
  PRODUCT,
)

// ─── Types ───────────────────────────────────────────────────────────────────

interface SnapshotRef {
  name: string
  role: string
  href?: string
}

interface SnapshotResult {
  refs: Record<string, SnapshotRef>
  url: string
  title: string
}

interface PageNode {
  url: string
  title: string
  depth: number
  elements: { ref: string; name: string; role: string; href?: string }[]
}

interface Journey {
  name: string
  steps: {
    action: 'launchApp' | 'tapOn' | 'assertVisible'
    text?: string
    url?: string
  }[]
}

// ─── agent-browser helpers ───────────────────────────────────────────────────

async function ab(...cmd: string[]): Promise<string> {
  const proc = Bun.spawn(['agent-browser', '--session', SESSION, ...cmd], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  const exitCode = await proc.exited
  if (exitCode !== 0) {
    throw new Error(
      `agent-browser ${cmd.join(' ')} failed (exit ${exitCode}): ${stderr.slice(0, 500)}`,
    )
  }
  return stdout
}

async function abJson<T>(...cmd: string[]): Promise<T> {
  const out = await ab(...cmd, '--json')
  const parsed = JSON.parse(out)
  return parsed.success ? parsed.data : parsed
}

async function openPage(url: string): Promise<void> {
  let lastErr: Error | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await ab('open', url)
      // Wait for network to settle (SPA hydration)
      try {
        await ab('wait', '--load', 'networkidle')
      } catch {
        // networkidle can timeout on long-polling apps; continue anyway
      }
      return
    } catch (err) {
      lastErr = err as Error
      console.log(`    (retry ${attempt + 1}/3) ${url}`)
      await Bun.sleep(2000)
    }
  }
  throw lastErr ?? new Error(`Failed to open ${url} after 3 attempts`)
}

interface LinkInfo {
  text: string
  href: string
}

async function snapshot(): Promise<SnapshotResult> {
  const data = await abJson<{ refs: Record<string, SnapshotRef> }>(
    'snapshot',
    '-i',
  )
  // Get current URL + title via eval
  let url = ''
  let title = ''
  try {
    url = (await ab('eval', 'window.location.href'))
      .trim()
      .replace(/^"|"$/g, '')
    title = (await ab('eval', 'document.title')).trim().replace(/^"|"$/g, '')
  } catch {
    // non-critical
  }
  return { refs: data.refs ?? {}, url, title }
}

async function extractLinks(): Promise<LinkInfo[]> {
  const script =
    "JSON.stringify(Array.from(document.querySelectorAll('a[href]')).map(a=>({text:a.innerText.trim().slice(0,80),href:a.href})).filter(a=>a.text&&a.href))"
  const raw = await ab('eval', script)
  const cleaned = raw.trim().replace(/^"|"$/g, '').replace(/\\"/g, '"')
  try {
    return JSON.parse(cleaned) as LinkInfo[]
  } catch {
    return []
  }
}

// ─── Crawl (BFS) ─────────────────────────────────────────────────────────────

function sameOrigin(url1: string, url2: string): boolean {
  try {
    const u1 = new URL(url1, START_URL)
    const u2 = new URL(url2, START_URL)
    return u1.origin === u2.origin
  } catch {
    return false
  }
}

function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw, START_URL)
    // Strip hash + trailing slash for dedup
    u.hash = ''
    let s = u.toString()
    if (s.endsWith('/') && s !== u.origin + '/') s = s.slice(0, -1)
    return s
  } catch {
    return raw
  }
}

function isNavigable(href: string): boolean {
  if (
    !href ||
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('tel:')
  )
    return false
  if (!sameOrigin(href, START_URL)) return false
  // Skip dynamic/ephemeral routes (long hash-like path segments)
  const u = new URL(href, START_URL)
  const segments = u.pathname.split('/').filter(Boolean)
  for (const seg of segments) {
    // Skip if segment looks like an ID (long alphanumeric, >20 chars, no spaces)
    if (seg.length > 20 && /^[a-z0-9]+$/i.test(seg)) return false
  }
  return true
}

async function crawl(): Promise<{
  pages: Map<string, PageNode>
  journeys: Journey[]
}> {
  const pages = new Map<string, PageNode>()
  const journeys: Journey[] = []
  const queue: { url: string; depth: number }[] = [
    { url: normalizeUrl(START_URL), depth: 0 },
  ]
  const visited = new Set<string>()

  while (queue.length > 0 && pages.size < MAX_PAGES) {
    const { url, depth } = queue.shift()!
    const norm = normalizeUrl(url)
    if (visited.has(norm)) continue
    visited.add(norm)

    console.log(`  [depth ${depth}] ${norm}`)
    await openPage(norm)
    const snap = await snapshot()
    const links = await extractLinks()

    const elements = Object.entries(snap.refs).map(([ref, info]) => ({
      ref,
      name: info.name,
      role: info.role,
    }))

    // Filter to actionable elements with text (buttons/textboxes)
    const interactable = elements.filter(
      (e) =>
        e.name &&
        e.name.trim().length > 0 &&
        ['button', 'textbox', 'menuitem'].includes(e.role),
    )

    pages.set(norm, {
      url: norm,
      title: snap.title,
      depth,
      elements: [
        ...interactable,
        ...links.map((l) => ({
          ref: '',
          name: l.text,
          role: 'link',
          href: l.href,
        })),
      ],
    })

    // Build journeys from links (navigation)
    for (const link of links) {
      if (isNavigable(link.href)) {
        const targetNorm = normalizeUrl(link.href)
        if (targetNorm !== norm) {
          journeys.push({
            name: journeyName(norm, link.text, targetNorm),
            steps: [
              { action: 'launchApp', url: norm },
              { action: 'assertVisible', text: link.text },
              { action: 'tapOn', text: link.text },
              { action: 'assertVisible', text: link.text },
            ],
          })
          if (depth < MAX_DEPTH && !visited.has(targetNorm)) {
            queue.push({ url: targetNorm, depth: depth + 1 })
          }
        }
      }
    }

    // Build journeys from buttons/textboxes (interactions, no navigation)
    for (const el of interactable) {
      journeys.push({
        name: `${slugify(snap.title || norm)}-interact-${slugify(el.name)}`,
        steps: [
          { action: 'launchApp', url: norm },
          { action: 'assertVisible', text: el.name },
        ],
      })
    }
  }

  return { pages, journeys }
}

// ─── YAML emission ───────────────────────────────────────────────────────────

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function journeyName(
  fromUrl: string,
  _linkText: string,
  toUrl: string,
): string {
  const fromPath = new URL(fromUrl, START_URL).pathname || '/'
  const toPath = new URL(toUrl, START_URL).pathname || '/'
  const fromSlug = fromPath === '/' ? 'home' : slugify(fromPath)
  const toSlug = toPath === '/' ? 'home' : slugify(toPath)
  return `${fromSlug}-to-${toSlug}`.slice(0, 60)
}

function escapeYaml(s: string): string {
  return s.replace(/"/g, '\\"')
}

function emitFlow(journey: Journey): string {
  const url = journey.steps[0]?.url ?? START_URL
  const lines: string[] = [
    `# Discovered journey: ${journey.name}`,
    `# Review and promote to tests/maestro/flows/${PRODUCT}/ to include in CI.`,
    `url: ${url}`,
    `---`,
  ]

  for (const step of journey.steps) {
    if (step.action === 'launchApp') {
      lines.push(`- launchApp`)
    } else if (step.action === 'assertVisible' && step.text) {
      lines.push(`- extendedWaitUntil:`)
      lines.push(`    visible:`)
      lines.push(`      text: "${escapeYaml(step.text)}"`)
      lines.push(`    timeout: 10000`)
      lines.push(`- assertVisible:`)
      lines.push(`    text: "${escapeYaml(step.text)}"`)
    } else if (step.action === 'tapOn' && step.text) {
      lines.push(`- tapOn:`)
      lines.push(`    text: "${escapeYaml(step.text)}"`)
    }
  }

  return lines.join('\n') + '\n'
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\nDiscovering journeys for ${PRODUCT}`)
  console.log(`  Start URL: ${START_URL}`)
  console.log(`  Max depth: ${MAX_DEPTH}, Max pages: ${MAX_PAGES}`)
  console.log(`  Output:    ${OUTPUT_DIR}\n`)

  // Clean previous discovery output for this product
  await rm(OUTPUT_DIR, { recursive: true, force: true })
  await mkdir(OUTPUT_DIR, { recursive: true })

  // Start browser session — use agent-browser's managed Chromium.
  // (Comet CDP works for single-page tasks but is unreliable for crawling
  // due to many background tabs overwhelming the daemon.)
  // In CI, set AGENT_BROWSER_ENGINE=lightpanda or use --engine flag.
  await openPage(START_URL)

  const { pages, journeys } = await crawl()

  // Deduplicate journeys by name
  const seen = new Set<string>()
  const unique = journeys.filter((j) => {
    if (seen.has(j.name)) return false
    seen.add(j.name)
    return true
  })

  // Emit flows
  let emitted = 0
  for (const journey of unique) {
    const filePath = join(OUTPUT_DIR, `${journey.name}.yaml`)
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, emitFlow(journey), 'utf-8')
    emitted++
  }

  // Close session
  await ab('close').catch(() => {})

  // Summary
  console.log(`\n── Discovery complete ──`)
  console.log(`  Pages crawled:  ${pages.size}`)
  console.log(`  Journeys found: ${unique.length}`)
  console.log(`  Flows emitted:  ${emitted}`)
  console.log(`  Output:         ${OUTPUT_DIR}/`)
  console.log(`\nNext steps:`)
  console.log(`  1. Review emitted flows in ${OUTPUT_DIR}/`)
  console.log(
    `  2. Promote approved flows: cp ${OUTPUT_DIR}/*.yaml tests/maestro/flows/${PRODUCT}/`,
  )
  console.log(`  3. Test locally: maestro test tests/maestro/flows/${PRODUCT}/`)
  console.log(`  4. Commit promoted flows to include in CI journey gates\n`)
}

main().catch((err) => {
  console.error(`\nDiscovery failed: ${err.message}`)
  // Try to close the browser session on failure
  ab('close').catch(() => {})
  process.exit(1)
})
