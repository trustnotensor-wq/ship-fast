// sitegen — single-pass generation engine (ported from sitegen/src).
// decide → generate → parse-gate/FIM repair → assemble → polish → heal.
// Emits a complete single-file HTML site; the caller persists it.
import { parse } from 'acorn'
import { parseHTML } from 'linkedom'
import { AI, MODEL } from './ai.ts'
import { CATEGORIES, type Category, type CategoryOverrides } from './rubric.ts'
import { decide, type Decision } from './decide.ts'
import {
  CINEMATIC_MODEL,
  CINEMATIC_SURFACES,
  cinematicSystemPrompt,
} from './cinematic.ts'
import { getMercuryModel } from '../server/mercury-model'
import { assemble } from './runtime.ts'
import { polish, repairCalls } from './polish.ts'
import {
  renderSharedPromptBlocks,
  type SharedPromptOverrides,
} from './shared-prompt.ts'
import { bracketRepairCandidates } from './bracket-repair.ts'
import { heal } from './heal.ts'
import { fim, fimAvailable } from './fim.ts'
import { planSite, stitch, writeParts, type FanoutPlan } from './fanout.ts'
import {
  addUsage,
  addTokenUsage,
  newUsage,
  toReported,
  type ProviderUsage,
  type ReportedUsage,
  type RunUsage,
} from './usage.ts'

const ai = new AI()
// The document only. Models append a closing fence and sometimes a prose
// "design notes" block after </html>; the browser renders that text at the
// bottom of the page (4/10 mercury-3 pages, 2026-10-20). A model that reviews its page in prose and writes it again
// left both documents and the review in one file: the bakery rendered its reasoning and code below the footer (breadth
// run 127). A complete document after a closed one is the revision, and the only one kept
export const documentOnly = (t: string): string => {
  const low = t.toLowerCase(),
    end = low.lastIndexOf('</html>')
  if (end < 0) return t.replace(/\n?`{3,}\w*\s*$/, '')
  const prev = low.lastIndexOf('</html>', end - 1),
    again =
      prev < 0
        ? -1
        : low.slice(prev + '</html>'.length, end).search(/<!doctype|<html[\s>]/)
  return again < 0
    ? t.slice(0, end + '</html>'.length)
    : t.slice(prev + '</html>'.length + again, end + '</html>'.length)
}
const buildPrompt = (
  catC: Category | undefined,
  d: Decision,
  sharedPromptOverrides?: SharedPromptOverrides,
): string =>
  sharedPromptOverrides?.system ??
  `Emit a COMPLETE single-file HTML site — doctype, head (fonts + Tailwind CDN + config + any <style>), markup, one <script> of app code. Fully working, no placeholders. Write TIGHT: no comments, no blank lines, compact combined rules — density of content, brevity of code.
${rubricOf(catC, d, sharedPromptOverrides)}`
// the rules every writer follows — the single-call page and each fan-out part
const rubricOf = (
  catC: Category | undefined,
  d: Decision,
  sharedPromptOverrides?: SharedPromptOverrides,
): string =>
  sharedPromptOverrides?.system ??
  `${renderSharedPromptBlocks(sharedPromptOverrides)}
${d.prompt.join('\n')}
${catC ? `${catC.hero ? `HERO PATTERN: ${catC.hero}\n` : ''}DO: ${catC.activate}\nDON'T: ${catC.suppress}` : ''}`

const gen = (
  vague: string,
  catC: Category | undefined,
  d: Decision,
  usage: RunUsage,
  context?: string,
  signal?: AbortSignal,
  onProviderUsage?: (u: ProviderUsage | undefined) => void,
  sharedPromptOverrides?: SharedPromptOverrides,
  model?: string,
  regenNote = '',
): Promise<string> =>
  ai
    .call(
      buildPrompt(catC, d, sharedPromptOverrides) + regenNote,
      `REQUEST: ${vague}${context ? `\n\n${context}` : ''}`,
      {
        maxTokens: 32000,
        model,
        reasoning: { enabled: false },
        onUsage: (u) => {
          addUsage(usage, u)
          onProviderUsage?.(u)
        },
        signal,
      },
    )
    .then((r) => {
      let t = r.text.trim()
      if (!t.startsWith('<')) {
        const i = t.search(/<!doctype|<html/i)
        t = i >= 0 ? t.slice(i) : t
      }
      // truncations fired at 4–13s, far below the token cap — record why
      if (!/<\/html>/i.test(t))
        console.log(
          `    [sitegen] truncated output: finish_reason=${r.finishReason ?? '?'} chars=${t.length} completion_tokens=${r.usage?.completion_tokens ?? '?'}`,
        )
      return documentOnly(t)
    })

interface InlineScript {
  source: string
  sourceType: 'script' | 'module'
}

type ParseFault = { line: number; pos: number; message: string }

// Parse the original source in its actual browser grammar. Stripping imports
// can hide errors in same-line statements; parsing also avoids subprocesses.
// Returns the zero-based seam line + acorn's message, or null for valid source.
const parseFault = ({
  source,
  sourceType,
}: InlineScript): ParseFault | null => {
  try {
    parse(source, { ecmaVersion: 'latest', sourceType })
    return null
  } catch (error) {
    if (error instanceof SyntaxError && 'loc' in error) {
      const location = error.loc
      if (
        typeof location === 'object' &&
        location !== null &&
        'line' in location &&
        typeof location.line === 'number'
      )
        return {
          line: location.line - 1,
          pos: 'pos' in error && typeof error.pos === 'number' ? error.pos : 0,
          message: error.message,
        }
    }
    throw error
  }
}

const badLine = (script: InlineScript): number => parseFault(script)?.line ?? -1

// HTML script types follow the JavaScript MIME types from the WHATWG standard.
// Import maps, JSON-LD, templates and other data blocks are not executable JS.
const javascriptTypes = new Set([
  '',
  'module',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
])

const scriptBlocksOf = (html: string) =>
  Array.from(parseHTML(html).document.querySelectorAll('script'))
    .filter(
      (script) =>
        !script.hasAttribute('src') &&
        !script.closest('template') &&
        javascriptTypes.has(
          (script.getAttribute('type') ?? '').trim().toLowerCase(),
        ),
    )
    .map((script): InlineScript => ({
      source: script.textContent ?? '',
      sourceType:
        script.getAttribute('type')?.trim().toLowerCase() === 'module'
          ? 'module'
          : 'script',
    }))

export const htmlScriptsParse = (html: string): boolean =>
  scriptBlocksOf(html).every((script) => badLine(script) < 0)

/** Custom properties used without a fallback that nothing declares (CSS,
 * inline style or setProperty). Breadth run 2026-10-25: a dashboard whose
 * `:root` palette never shipped drew its chart in `var(--primary)` = none. */
export const undefinedCssVars = (html: string): string[] => {
  const declared = new Set(
    [...html.matchAll(/(--[\w-]+)\s*:|setProperty\(\s*["'`](--[\w-]+)/g)].map(
      (m) => m[1] ?? m[2],
    ),
  )
  const used = new Set(
    [...html.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1]),
  )
  return [...used].filter((v) => !declared.has(v) && !v.startsWith('--tw-'))
}

/** Ids the scripts look up (getElementById or a one-line wrapper of it) that
 * neither the markup nor any script-built markup declares. Breadth run
 * 2026-10-25: dashboards whose KPIs/charts target 4-5 such ids ship `$0`
 * placeholders and empty charts (judge 3). A single one is enough: over 960
 * saved breadth pages (runs 1–21) the two with exactly one dead ref scored 3 and
 * 4 (a `#prod-table tbody` lookup with no #prod-table left a table empty), and
 * no page scoring ≥5 had any. An id the markup answers with the wrong element is
 * as dead: `getContext` on an svg <path> threw in init and zeroed every KPI
 * (dashboard, run 22; the only such page in 1066). */
export const deadIdRefs = (html: string): string[] => {
  const js = scriptBlocksOf(html)
    .map((s) => s.source)
    .join('\n')
  const markup = html.replace(/<script\b[\s\S]*?<\/script>/gi, '')
  const ids = new Set(
    [...markup.matchAll(/\sid=["']([^"']+)["']/g)].map((m) => m[1]),
  )
  const tags = new Map(
    [...markup.matchAll(/<([a-z][\w-]*)\b[^>]*\sid=["']([^"']+)["']/gi)].map(
      (m) => [m[2], m[1].toLowerCase()],
    ),
  )
  for (const m of js.matchAll(
    /\bid=\\?["'`]([\w-]+)\\?["'`]|\.id\s*=\s*["'`]([\w-]+)["'`]/g,
  ))
    ids.add(m[1] ?? m[2])
  // getElementById('x') / querySelector('#x' or '#x tbody'), called directly or through a one-line wrapper
  const wrappers = (api: string) => [
    `document.${api}`,
    ...[
      ...js.matchAll(
        new RegExp(
          String.raw`(?:const|let|var|function)\s+([\w$]+)\s*=?\s*\(?\s*\w+\s*\)?\s*(?:=>)?\s*\{?\s*(?:return\s+)?document\.${api}\(`,
          'g',
        ),
      ),
    ].map((m) => m[1]),
  ]
  const refs = new Set<string>()
  const wrong = new Set<string>()
  for (const [api, prefix, rest] of [
    ['getElementById', '', ''],
    ['querySelector', '#', String.raw`(?:[\s>.:[][^"'\`]*)?`],
  ])
    for (const fn of wrappers(api))
      for (const m of js.matchAll(
        new RegExp(
          `${fn.replace(/[.$]/g, '\\$&')}\\(\\s*["'\`]${prefix}([\\w-]+)${rest}["'\`]\\s*\\)(\\s*\\.getContext\\()?`,
          'g',
        ),
      )) {
        refs.add(m[1])
        if (m[2] && tags.has(m[1]) && tags.get(m[1]) !== 'canvas')
          wrong.add(m[1])
      }
  return [...[...refs].filter((r) => !ids.has(r)), ...wrong]
}

// seam repair — diffusion seams are local: mask the bad line and let
// Mercury's native FIM redenoise ONLY that region (prefix+suffix).
const repairSeams = async (
  html: string,
  onAttempt: () => void,
  maxIter = 5,
): Promise<string> => {
  if (!fimAvailable) return html
  for (let iter = 0; iter < maxIter; iter++) {
    const blocks = scriptBlocksOf(html)
    const target = blocks
      .map((b, i) => ({
        i,
        at: badLine(b),
      }))
      .find((x) => x.at >= 0)
    if (!target) return html
    const blockText = blocks[target.i].source
    const lines = blockText.split('\n')
    const s = target.at,
      e = Math.min(target.at + 1, lines.length)
    const blockStart =
      html.indexOf(blockText) + lines.slice(0, s).join('\n').length
    const blockEnd =
      html.indexOf(blockText) + lines.slice(0, e).join('\n').length
    onAttempt()
    const infill = await fim(html.slice(0, blockStart), html.slice(blockEnd))
    if (infill === null) return html
    const clean = infill.replace(/<\/?(?:script|style|html|body)[^>]*>/gi, '')
    html = html.slice(0, blockStart) + clean + html.slice(blockEnd)
  }
  return html
}

// Block rewrite — when FIM cannot close a seam, rewrite ONLY the broken
// <script> block (~1.2K tokens) instead of regenerating the page (~13.5K
// tokens, +~37s median; 2026-10-16 latency analysis of 399 generations).
const BLOCK_FIX_SYSTEM = `You repair ONE inline <script> block of a generated single-file web page. It fails to parse as JavaScript. Return ONLY the corrected JavaScript source of that block: same behaviour, same identifiers, DOM selectors, strings and data — fix only the syntax (unterminated strings or template literals, apostrophes inside single-quoted strings, stray HTML or markdown, unbalanced brackets). No <script> tags, no markdown fences, no commentary.`

// A rewrite may only touch the neighbourhood of the parse fault: everything
// before and after must be byte-identical, so a "fix" can never quietly
// refactor working code elsewhere in the block.
const REWRITE_RADIUS = 5
const MAX_REWRITE_CHARS = 12_000
const changedNear = (before: string, after: string, line: number): boolean => {
  const a = before.split('\n')
  const b = after.split('\n')
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  return (
    head >= line - REWRITE_RADIUS &&
    a.length - tail <= line + 1 + REWRITE_RADIUS &&
    Math.abs(a.length - b.length) <= REWRITE_RADIUS
  )
}

const escapeInnerApostrophes = (source: string, line: number): string =>
  source
    .split('\n')
    .map((text, i) =>
      Math.abs(i - line) <= 1
        ? text.replace(/([\p{L}\p{N}])'(\p{L})/gu, "$1\\'$2")
        : text,
    )
    .join('\n')

// Deterministic, local, zero-token repairs, tried in order; the first edit
// that makes the block parse wins: escape an apostrophe inside a string, drop
// a stray closer, insert missing closers (bracket-repair.ts).
const localFix = (script: InlineScript, fault: ParseFault): string | null => {
  const candidates = [
    escapeInnerApostrophes(script.source, fault.line),
    ...bracketRepairCandidates(script.source, fault.pos),
  ]
  return (
    candidates.find(
      (source) =>
        source !== script.source &&
        !parseFault({ source, sourceType: script.sourceType }),
    ) ?? null
  )
}

const fixFaultsLocally = (html: string): string => {
  for (const script of scriptBlocksOf(html)) {
    const fault = parseFault(script)
    if (!fault) continue
    const fixed = localFix(script, fault)
    const at = html.indexOf(script.source)
    if (fixed === null || at < 0) continue
    console.log(
      `    [sitegen] local syntax fix: ${fault.message} (line ${fault.line + 1})`,
    )
    html = html.slice(0, at) + fixed + html.slice(at + script.source.length)
  }
  return html
}

const stripCodeFences = (text: string) =>
  text
    .trim()
    .replace(/^```[\w-]*\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .replace(/^<script[^>]*>/i, '')
    .replace(/<\/script>\s*$/i, '')
    .trim()

const rewriteBrokenBlocks = async (
  html: string,
  usage: RunUsage,
  onRewrite: () => void,
  signal?: AbortSignal,
): Promise<string> => {
  for (let i = 0; i < 3; i++) {
    const target = scriptBlocksOf(html)
      .map((script) => ({ script, fault: parseFault(script) }))
      .find((x) => x.fault !== null)
    if (!target?.fault) return html
    const { script, fault } = target
    const at = html.indexOf(script.source)
    if (at < 0) return html
    // Deterministic first: the commonest Mercury fault is an apostrophe inside
    // a single-quoted string ('Chef's table'). Escaping letter'letter on the
    // fault line is valid in every string/template/regex context — instant,
    // no tokens, no chance of a model touching anything else.
    const local = localFix(script, fault)
    if (local !== null) {
      html = html.slice(0, at) + local + html.slice(at + script.source.length)
      continue
    }
    // Mercury-authored app JS is ~3.9K chars (p90 7K); a huge block is
    // minified runtime code the rewrite cannot reproduce (6/6 failed, 12–23s
    // each on a 35K block) — leave it to regeneration.
    if (script.source.length > MAX_REWRITE_CHARS) {
      console.log(
        `    [sitegen] block rewrite skipped: ${script.source.length} chars > ${MAX_REWRITE_CHARS}`,
      )
      return html
    }
    onRewrite()
    const fixed = await ai
      .call(
        BLOCK_FIX_SYSTEM,
        `PARSE ERROR (${script.sourceType}) at line ${fault.line + 1}: ${fault.message}\n\n${script.source}`,
        {
          maxTokens: Math.min(
            16000,
            Math.ceil(script.source.length / 2) + 2000,
          ),
          reasoning: { enabled: false },
          onUsage: (u) => addUsage(usage, u),
          signal,
        },
      )
      .then((r) => stripCodeFences(r.text))
      .catch(() => null)
    if (
      !fixed ||
      parseFault({ source: fixed, sourceType: script.sourceType })
    ) {
      console.log(
        `    [sitegen] block rewrite failed: ${fixed ? 'still does not parse' : 'no response'}`,
      )
      return html
    }
    if (!changedNear(script.source, fixed, fault.line)) {
      console.log(
        `    [sitegen] block rewrite rejected: edits beyond ±${REWRITE_RADIUS} lines of the parse fault`,
      )
      return html
    }
    html = html.slice(0, at) + fixed + html.slice(at + script.source.length)
  }
  return html
}

const firstFaultSummary = (html: string): string => {
  if (!/<\/html>/i.test(html)) return 'truncated (no </html>)'
  const blocks = scriptBlocksOf(html)
  for (let i = 0; i < blocks.length; i++) {
    const fault = parseFault(blocks[i])
    if (!fault) continue
    const context = blocks[i].source
      .split('\n')
      .slice(Math.max(0, fault.line - 1), fault.line + 2)
      .join(' ⏎ ')
      .slice(0, 240)
    return `script#${i} (${blocks[i].sourceType}) line ${fault.line + 1}: ${fault.message} — ${context}`
  }
  return 'ok'
}

// Latency hedge: the first Mercury call is the median wall time (18.7s
// unloaded, ~30s under load, wide spread). RACE_WIDTH identical calls start
// together; the first output that parses (or parses after the instant local
// fix) wins and the others are aborted. Picks on validity + arrival only —
// never on judged quality.
const RACE_WIDTH = 2

const raceFirstValid = (
  width: number,
  run: (signal: AbortSignal) => Promise<string>,
  accept: (html: string) => boolean,
  faults: (html: string) => number,
  parent?: AbortSignal,
): Promise<{ html: string; winner: number; valid: boolean }> =>
  new Promise((resolve, reject) => {
    const controllers = Array.from(
      { length: width },
      () => new AbortController(),
    )
    const settled: { i: number; html: string }[] = []
    let lastError: unknown = null
    let done = false
    const finish = (html: string, winner: number, ok: boolean) => {
      done = true
      controllers.forEach((c, i) => {
        if (i !== winner) c.abort()
      })
      resolve({ html, winner, valid: ok })
    }
    controllers.forEach((controller, i) => {
      const signal = parent
        ? AbortSignal.any([parent, controller.signal])
        : controller.signal
      run(signal)
        .catch((error: unknown) => {
          if (parent?.aborted) throw error
          lastError = error
          return ''
        })
        .then(
          (html) => {
            if (done) return
            if (html && accept(html)) return finish(html, i, true)
            settled.push({ i, html })
            if (settled.length < width) return
            // every racer errored: fail like the single call used to
            if (settled.every((s) => !s.html)) {
              done = true
              return reject(lastError ?? new Error('all raced calls failed'))
            }
            const best = [...settled].sort(
              (a, b) =>
                Number(!a.html) - Number(!b.html) ||
                faults(a.html) - faults(b.html),
            )[0]
            finish(best.html, best.i, false)
          },
          (error: unknown) => {
            if (!done) {
              done = true
              reject(error)
            }
          },
        )
    })
  })

export interface SitegenTimings {
  decisionMs: number
  decisionWaitMs: number
  generationMs: number
  repairMs: number
  postprocessMs: number
  regenerations: number
  seamRepairAttempts: number
  blockRewrites: number
  /** parallel first calls raced (RACE_WIDTH) */
  racedCalls: number
  /** regenerations triggered by the copy-fidelity gate */
  copyRegenerations: number
}

// fan-out plan, started with the decision so it overlaps runner preflight;
// settled (never rejects) so an unconsumed failure cannot go unhandled
export type FanoutPlanning = Promise<
  | { plan: FanoutPlan; usage: (ProviderUsage | undefined)[] }
  | { error: unknown }
>

export type SitegenPreparation = {
  request: string
  decisionMs: number
  planning?: FanoutPlanning
} & ({ ok: true; decision: Decision } | { ok: false; error: unknown })

// Settle errors here so preparation may safely overlap other async work.
// generateSite rethrows the original error when it consumes this result.
export const prepareSiteGeneration = async (
  request: string,
  signal?: AbortSignal,
  fanout?: boolean,
): Promise<SitegenPreparation> => {
  const started = performance.now()
  const planUsage: (ProviderUsage | undefined)[] = []
  const planning: FanoutPlanning | undefined = fanout
    ? planSite(ai, request, undefined, signal, (u) => planUsage.push(u)).then(
        (plan) => ({ plan, usage: planUsage }),
        (error: unknown) => ({ error }),
      )
    : undefined
  try {
    const decision = await decide(request, signal)
    return {
      ok: true,
      request,
      decision,
      planning,
      decisionMs: performance.now() - started,
    }
  } catch (error) {
    return {
      ok: false,
      request,
      error,
      planning,
      decisionMs: performance.now() - started,
    }
  }
}

export interface SitegenResult {
  html: string
  meta: Record<string, string | number>
  usage: ReportedUsage
  elapsedSec: number
  timings: SitegenTimings
}

export interface SitegenOpts {
  context?: string // media/brand/subpage/custom-prompt blocks appended to the request
  preparation?: Promise<SitegenPreparation>
  /** Evaluation-harness override of CATEGORIES fields, per category key. */
  categoryOverrides?: CategoryOverrides
  /** Evaluation-harness replacement of the shared global prompt blocks. */
  sharedPromptOverrides?: SharedPromptOverrides
  /** aborts every model call of this generation (runner timeout/cancel) */
  signal?: AbortSignal
  /** EXPERIMENT (harness argument): plan call + parallel part calls instead of the raced single call */
  fanout?: boolean
  /** OpenRouter model for the page-writing calls; defaults to MODEL (Mercury). */
  model?: string
  /**
   * Brand surfaces (see CINEMATIC_SURFACES) get the cinematic writer:
   * MengTo craft + Ship Fast rules on CINEMATIC_MODEL, runtime in skill mode.
   * Ignored when `model` is set — a language-specific writer keeps its path.
   */
  cinematic?: boolean
  /**
   * Copy-fidelity check on a complete, parseable page: returns the defects
   * that warrant one regeneration (empty = accept) and a weight used to keep
   * the better of the two attempts.
   */
  copyCheck?: (html: string) => { notes: string[]; weight: number }
}

export const generateSite = async (
  vague: string,
  opts: SitegenOpts = {},
): Promise<SitegenResult> => {
  const t0 = Date.now()
  const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`
  // per-run: a module-level accumulator let concurrent generations clobber
  // each other, so one session could persist a partial (often zero) cost
  const model = opts.model ?? MODEL
  const usage = newUsage(model)

  const decisionWaitStarted = performance.now()
  const prepared = await (opts.preparation ??
    prepareSiteGeneration(vague, opts.signal, opts.fanout))
  if (prepared.request !== vague)
    throw new Error(
      'Site generation preparation belongs to a different request',
    )
  if (!prepared.ok) throw prepared.error
  const d = prepared.decision
  const timings: SitegenTimings = {
    decisionMs: prepared.decisionMs,
    decisionWaitMs: performance.now() - decisionWaitStarted,
    generationMs: 0,
    repairMs: 0,
    postprocessMs: 0,
    regenerations: 0,
    seamRepairAttempts: 0,
    blockRewrites: 0,
    racedCalls: 0,
    copyRegenerations: 0,
  }
  // the routing decision is a real LLM call; it was previously only logged
  if (d.usage) addTokenUsage(usage, d.usage.input_tokens, d.usage.output_tokens)
  const cat = String(d.meta.category || 'other')
  // Data tools stay photo-free: offered stock photos, the writer put them in
  // as product thumbnails and even a "chart" (breadth run 2026-10-25).
  const context =
    cat === 'app'
      ? opts.context?.replace(
          /Real photos available[^\n]*\n(?:\s+\d+\. [^\n]*(?:\n|$))*/,
          'No photography for this interface: use typography, icons, tables, charts and CSS surfaces.\n',
        )
      : opts.context
  const override = opts.categoryOverrides?.[cat]
  const catC: Category | undefined = override
    ? { ...(CATEGORIES[cat] ?? { activate: '', suppress: '' }), ...override }
    : CATEGORIES[cat]
  console.log(`    [sitegen ${elapsed()}] decide → ${JSON.stringify(d.meta)}`)
  const cinematic =
    !!opts.cinematic && !opts.model && CINEMATIC_SURFACES.has(cat)
  const mercuryModel = cinematic ? await getMercuryModel() : CINEMATIC_MODEL
  const writer = cinematic ? mercuryModel : model
  if (cinematic) usage.model = writer
  const shared: SharedPromptOverrides | undefined = cinematic
    ? { ...opts.sharedPromptOverrides, system: cinematicSystemPrompt(cat, d) }
    : opts.sharedPromptOverrides

  // a closed document can still be a bare <head> ending in `</head></html>` — a blank page that
  // scored 0 (food blog, breadth run 25): it counts as truncated, so the other racer or a regen wins
  // A body that is only a preloader is blank too: 450 lines of CSS, a preloader, then an unclosed `<!--`
  // (slang, breadth run 38, judged 1) — the body needs readable text outside scripts, styles and comments,
  // or a script that renders it (an app shell is `<div id="app"></div>` + render())
  const bodyOf = (h: string) =>
    h.slice(h.search(/<\/head>/i) + 1).replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
  const hasContent = (h: string) => {
    const body = bodyOf(h)
    const text = body
      .replace(
        /<script\b[\s\S]*?(?:<\/script>|$)|<style\b[\s\S]*?(?:<\/style>|$)/gi,
        ' ',
      )
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return (
      text.length >= 60 ||
      /<script\b[^>]*>[\s\S]*?(?:\.innerHTML\s*\+?=|insertAdjacentHTML|createElement\(|\.append(?:Child)?\()/i.test(
        body,
      )
    )
  }
  const complete = (h: string) =>
    /<\/html>/i.test(h) &&
    /<(?:body|main|section|header|nav|h1|article|div)\b/i.test(
      h.slice(h.search(/<\/head>/i) + 1),
    ) &&
    hasContent(h)
  const valid = (h: string) => complete(h) && htmlScriptsParse(h)
  const faults = (h: string) =>
    scriptBlocksOf(h).filter((script) => parseFault(script) !== null).length +
    (complete(h) ? 0 : 1)

  const generationStarted = performance.now()
  let html: string
  if (opts.fanout) {
    const track = (u: ProviderUsage | undefined) => addUsage(usage, u)
    const trackEstimated = (u: ProviderUsage | undefined) => {
      if (u) addTokenUsage(usage, u.prompt_tokens, u.completion_tokens)
    }
    const planned = await (prepared.planning ??
      planSite(ai, vague, undefined, opts.signal, track).then((plan) => ({
        plan,
        usage: [],
      })))
    if ('error' in planned) throw planned.error
    planned.usage.forEach(track)
    const { plan } = planned
    console.log(
      `    [sitegen ${elapsed()}] fanout plan: ${plan.brand} — ${plan.parts.map((p) => p.id).join(', ')}`,
    )
    const parts = await writeParts(
      ai,
      rubricOf(catC, d, shared),
      plan,
      vague,
      context,
      opts.signal,
      track,
      trackEstimated,
    )
    console.log(
      `    [sitegen ${elapsed()}] fanout parts written (${parts.map((p) => p.length).join('/')} chars)`,
    )
    timings.racedCalls = parts.length
    html = stitch(plan, parts)
    timings.generationMs += performance.now() - generationStarted
  } else {
    const racerUsage = new Map<number, ProviderUsage | undefined>()
    let racer = 0
    const raced = await raceFirstValid(
      RACE_WIDTH,
      (signal) => {
        const i = racer++
        return gen(
          vague,
          catC,
          d,
          usage,
          context,
          signal,
          (u) => racerUsage.set(i, u),
          shared,
          writer,
        )
      },
      // a racer whose scripts target ids the markup lacks, or whose palette tokens were never declared,
      // renders an empty or colourless shell — let the other racer win
      (h) =>
        (valid(h) || valid(fixFaultsLocally(h))) &&
        deadIdRefs(h).length === 0 &&
        undefinedCssVars(h).length < 3,
      (h) =>
        faults(h) +
        Number(deadIdRefs(h).length > 0) +
        Number(undefinedCssVars(h).length >= 3),
      opts.signal,
    )
    html = raced.html
    timings.generationMs += performance.now() - generationStarted
    // An aborted non-streaming call is still billed upstream (OpenRouter stops
    // billing on abort only for STREAMING requests on supporting providers) but
    // reports no usage. Book each silent loser at the winner's token counts as
    // an ESTIMATE so session cost never under-reports the race.
    const winnerUsage = racerUsage.get(raced.winner)
    for (let i = 0; i < RACE_WIDTH; i++) {
      if (i === raced.winner || racerUsage.has(i) || !winnerUsage) continue
      addTokenUsage(
        usage,
        winnerUsage.prompt_tokens ?? 0,
        winnerUsage.completion_tokens ?? 0,
      )
    }
    timings.racedCalls = RACE_WIDTH
    console.log(
      `    [sitegen ${elapsed()}] race: call #${raced.winner} won (${raced.valid ? 'valid' : 'least broken'}) of ${RACE_WIDTH}`,
    )
  }
  // Cheap, local recovery first: deterministic syntax fixes (instant),
  // FIM the bad line (2 passes — a third recovered 1 of 17 sessions), then
  // rewrite only the broken <script> block. A full regeneration is reserved for truncated output or a block
  // neither could fix.
  const recover = async (h: string): Promise<string> => {
    if (valid(h) || !complete(h)) return h
    console.log(
      `    [sitegen ${elapsed()}] parse fault: ${firstFaultSummary(h)}`,
    )
    const repairStarted = performance.now()
    let out = fixFaultsLocally(h)
    if (valid(out)) {
      timings.repairMs += performance.now() - repairStarted
      return out
    }
    out = await repairSeams(
      out,
      () => {
        timings.seamRepairAttempts++
      },
      2,
    )
    if (!htmlScriptsParse(out))
      out = await rewriteBrokenBlocks(
        out,
        usage,
        () => {
          timings.blockRewrites++
        },
        opts.signal,
      )
    timings.repairMs += performance.now() - repairStarted
    return out
  }
  html = await recover(html)
  for (let attempt = 0; attempt < 2 && !valid(html); attempt++) {
    const why = complete(html) ? 'script parse error' : 'truncated output'
    console.log(
      `    [sitegen ${elapsed()}] ${why} — regenerating (attempt ${attempt + 1}): ${firstFaultSummary(html)}`,
    )
    const retryStarted = performance.now()
    timings.regenerations++
    const retry = await ai
      .call(
        buildPrompt(catC, d, shared) +
          `\nREGEN NOTE: previous attempt had a ${why} — emit clean, complete, parseable code.`,
        `REQUEST: ${vague}${context ? `\n\n${context}` : ''}`,
        {
          maxTokens: 32000,
          model: writer,
          reasoning: { enabled: false },
          onUsage: (u) => addUsage(usage, u),
          signal: opts.signal,
        },
      )
      .then((r) =>
        documentOnly(
          r.text.replace(/^[\s\S]*?(<!doctype|<html)/i, '$1').trim(),
        ),
      )
      .catch(() => '')
    timings.generationMs += performance.now() - retryStarted
    // a retry with one bad line is repaired, not thrown away
    const candidate = retry ? await recover(retry) : ''
    if (valid(candidate)) {
      html = candidate
      break
    }
    // keep the least-broken page; the runner neutralises what still fails
    if (candidate && faults(candidate) < faults(html)) html = candidate
  }
  console.log(
    `    [sitegen ${elapsed()}] generated ${html.split('\n').length} lines`,
  )

  // structural gate — a decided pinned story must contain a real chapter
  // cluster inside a scrollable track. Two unrescuable shapes: too few
  // chapters (single-element text-swap), and a position:fixed story overlay
  // with no tall track — the runtime has no scroll distance to drive beats
  // across, and such pages are usually viewport-locked app shells whose
  // other sections are gated on a dead driver too.
  // Match the runtime's chapter selector: quotes do not change HTML semantics,
  // and an element with both a chapter class and data-beat is still one chapter.
  const chapterCount = (s: string) =>
    parseHTML(s).document.querySelectorAll(
      '[class*="chapter"], [class*="beat"], [data-beat]',
    ).length
  const usableStory = (s: string) => {
    if (chapterCount(s) < 4) return false
    const storyFixed =
      /[#.][\w-]*(?:story|scrolly|pinned|chapters?)[\w-]*\s*[^{}]*\{[^}]*position\s*:\s*fixed/i.test(
        s,
      ) ||
      /<(?:section|div)[^>]*(?:story|chapter)[^>]*style="[^"]*position\s*:\s*fixed/i.test(
        s,
      )
    const hasTrack =
      /(?:min-)?h-\[(?:[2-9]\d\d|\d{4,})vh\]|(?:min-)?height\s*:\s*(?:[2-9]\d\d|\d{4,})vh/i.test(
        s,
      )
    return !(storyFixed && !hasTrack)
  }
  for (
    let attempt = 0;
    attempt < 2 && +d.meta.storyscene > 0.5 && !usableStory(html);
    attempt++
  ) {
    console.log(
      `    [sitegen ${elapsed()}] pinned story unusable (chapters=${chapterCount(html)}) — regenerating (attempt ${attempt + 1})`,
    )
    const retryStarted = performance.now()
    timings.regenerations++
    const retry = await ai
      .call(
        buildPrompt(catC, d, shared) +
          `\nREGEN NOTE — the previous output was REJECTED: it had no chapter story. This is mandatory, not optional. Emit this EXACT structure inside <section data-chapters>:

<section data-chapters class="relative h-screen overflow-hidden">
  <div id="subject" role="img" aria-label="{product} illustrated concept" class="absolute left-[60%] top-1/2 -translate-y-1/2 w-[36vmin]">{original SVG/CSS illustration}</div>
  <div class="absolute inset-y-0 right-8 flex flex-col justify-center gap-3" data-rail><i class="w-1.5 h-1.5 rounded-full bg-white/20"></i>…one dot per chapter</div>
  <article class="chapter absolute inset-0 flex items-center"><div class="w-[38%] ml-[7%]">{numeral kicker serif-headline body spec-strip}</div></article>
  …7 sibling .chapter articles, each with data-beat="glow:0.x,pose:deg" — then specs + order + footer sections AFTER </section>.`,
        `REQUEST: ${vague}${context ? `\n\n${context}` : ''}`,
        {
          maxTokens: 32000,
          model: writer,
          reasoning: { enabled: false },
          onUsage: (u) => addUsage(usage, u),
          signal: opts.signal,
        },
      )
      .then((r) =>
        documentOnly(
          r.text.replace(/^[\s\S]*?(<!doctype|<html)/i, '$1').trim(),
        ),
      )
      .catch(() => '')
    timings.generationMs += performance.now() - retryStarted
    if (
      htmlScriptsParse(retry) &&
      /<\/html>/i.test(retry) &&
      usableStory(retry)
    )
      html = retry
    else if (attempt === 1)
      console.log(
        `    [sitegen ${elapsed()}] regen exhausted — keeping best-effort output`,
      )
  }

  // Copy-fidelity gate: the parse/structure gates above never read the words,
  // so wrong-script copy, mixed-script tokens and leaked template syntax
  // shipped. One targeted regeneration; the better of the two pages wins.
  if (opts.copyCheck && valid(html)) {
    const first = opts.copyCheck(html)
    if (first.notes.length) {
      console.log(
        `    [sitegen ${elapsed()}] copy fidelity: ${first.notes.join(' | ')} — regenerating`,
      )
      const retryStarted = performance.now()
      timings.regenerations++
      timings.copyRegenerations++
      const retry = await gen(
        vague,
        catC,
        d,
        usage,
        context,
        opts.signal,
        undefined,
        shared,
        writer,
        `\nREGEN NOTE — the previous output was REJECTED: ${first.notes.join('; ')}.`,
      ).catch(() => '')
      timings.generationMs += performance.now() - retryStarted
      const candidate = retry ? await recover(retry) : ''
      if (valid(candidate) && opts.copyCheck(candidate).weight < first.weight)
        html = candidate
    }
  }

  const postprocessStarted = performance.now()
  html = assemble(
    repairCalls(html),
    cinematic
      ? 'skill'
      : d.meta.fallback
        ? 'cinematic'
        : String(d.meta.motion || 'standard'),
  )
  html = polish(html, vague)
  timings.postprocessMs = performance.now() - postprocessStarted

  return {
    html,
    meta: d.meta,
    usage: toReported(usage),
    elapsedSec: +((Date.now() - t0) / 1000).toFixed(1),
    timings,
  }
}

// Browser verification + repair pass. Runs AFTER the homepage is persisted —
// loads the real preview-raw URL (the artifact users actually see), and each
// repaired revision is persisted by the caller so the next round's reload
// observes the fix. Fire-and-forget from the runner, same as subpages.
export const healSite = async (
  html: string,
  opts: {
    pageUrl: string
    persist?: (html: string) => Promise<void> | void
    scrollyReq: boolean
    meta?: Record<string, unknown>
    /** Heal rounds are real LLM spend; reported so they reach cost accounting. */
    onUsage?: (usage: ProviderUsage | undefined) => void
  },
): Promise<string> => {
  const t0 = Date.now()
  const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`
  try {
    const healed = await heal(html, { ...opts, elapsed })
    return healed.html
  } catch (e) {
    console.warn(
      `    [sitegen heal ${elapsed()}] browser unavailable — skipped: ${String(e).slice(0, 120)}`,
    )
    return html
  }
}
