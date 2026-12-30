// fanout — EXPERIMENT (harness argument `fanout`, not production).
// Mercury decodes ~220 tok/s per request for us (2026-10-16 probes), but
// concurrent requests do not slow each other. One ~4.4K-token page call is
// therefore ~20–33s; the same tokens split across parallel part calls cost
// roughly the longest part. A short plan call fixes the shared identity
// (brand, palette tokens, fonts, outline); code writes <head>; every part is
// written in parallel against that contract and stitched in outline order.
import type { AI } from './ai.ts'
import type { ProviderUsage } from './usage.ts'
import { parseHTML } from 'linkedom'

export interface FanoutPart {
  id: string
  role: string
  content: string
}

export interface FanoutPlan {
  brand: string
  lang: string
  title: string
  palette: {
    bg: string
    fg: string
    acc: string
    mut: string
    line: string
    alt: string
  }
  fonts: { display: string; body: string; mono: string }
  concept: string
  parts: FanoutPart[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null
const strings = (v: unknown, keys: string[]) =>
  isRecord(v) && keys.every((k) => typeof v[k] === 'string')
const isPlan = (v: unknown): v is FanoutPlan =>
  strings(v, ['brand', 'lang', 'title', 'concept']) &&
  isRecord(v) &&
  strings(v.palette, ['bg', 'fg', 'acc', 'mut', 'line', 'alt']) &&
  strings(v.fonts, ['display', 'body', 'mono']) &&
  Array.isArray(v.parts) &&
  v.parts.length > 0 &&
  v.parts.every((part) => strings(part, ['id', 'role', 'content']))

const PLAN_MODEL = 'openai/gpt-oss-120b'

export const PLAN_SYSTEM = `You are the art director planning ONE single-page website that several writers will build IN PARALLEL, one part each. Return ONE compact JSON object only (no markdown) with exactly these keys: brand, lang, title, palette{bg,fg,acc,mut,line,alt}, fonts{display,body,mono}, concept, parts[{id,role,content}].
- brand: the exact brand/product name the request names (verbatim — renaming a briefed brand is FATAL). A place, category or descriptor is NOT a brand name ("a roastery in Lyon" names no brand): then invent a distinctive, ownable name.
- lang: BCP-47 code of the language the REQUEST TEXT is written in (an English request about France is "en"), unless it explicitly asks for another language.
- title: the <title> text.
- palette: hex colors for a domain-metaphor palette — bg (page background), fg (main text, high contrast on bg), acc (accent), mut (muted text, still readable on bg), line (hairline borders), alt (alternate section background; fg must stay readable on it).
- fonts: Google Fonts family names — display, body, mono.
- concept: one sentence of art direction every writer follows (layout attitude, motif, imagery mood).
- parts: 6–8 parts in page order, content balanced so no part is much heavier than the others. FIRST part id "top" = fixed nav + the opening first viewport (hero, or the working interface for a tool/app brief). LAST part id "footer". Between them, 3–5 substantive sections covering EVERY concrete element the request names. id = short kebab-case anchor; role = what the part is; content = the specific content it carries (names, numbers, items — concrete, brief-specific, ONE dense sentence).`

export const planSite = async (
  ai: AI,
  request: string,
  context: string | undefined,
  signal: AbortSignal | undefined,
  onUsage: (u: ProviderUsage | undefined) => void,
): Promise<FanoutPlan> => {
  // gpt-oss-120b (OpenRouter routes it to Cerebras): ~1.2–1.6s for the plan
  // vs 4.6–17s on Mercury, which decodes ~220 tok/s for us. Two calls race;
  // the first that parses wins (1 of 6 probe outputs failed to parse).
  const controllers = [new AbortController(), new AbortController()]
  const attempt = async (controller: AbortController): Promise<FanoutPlan> => {
    const attemptSignal = signal
      ? AbortSignal.any([signal, controller.signal])
      : controller.signal
    const r = await ai.call(
      PLAN_SYSTEM,
      `REQUEST: ${request}${context ? `\n\n${context}` : ''}`,
      {
        model: PLAN_MODEL,
        maxTokens: 3000,
        reasoning: { effort: 'low' },
        onUsage,
        signal: attemptSignal,
      },
    )
    const json = r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)
    const plan: unknown = JSON.parse(json)
    if (!isPlan(plan))
      throw new Error(`fanout plan unusable: ${r.text.slice(0, 200)}`)
    return plan
  }
  const attempts = controllers.map((controller, index) =>
    attempt(controller).then((plan) => ({ plan, index })),
  )
  let winner: { plan: FanoutPlan; index: number }
  try {
    winner = await Promise.any(attempts)
  } catch (error) {
    controllers.forEach((controller) => controller.abort())
    await Promise.allSettled(attempts)
    throw error instanceof AggregateError ? error.errors[0] : error
  }
  controllers.forEach((controller, index) => {
    if (index !== winner.index) controller.abort()
  })
  // Drain the aborted loser before returning, so every completed response's
  // usage callback is included in the preparation snapshot. An aborted gpt-oss
  // call without provider usage stays unknown; pricing it as Mercury would be
  // a false estimate.
  await Promise.allSettled(attempts)
  return { ...winner.plan, palette: readablePalette(winner.plan.palette) }
}

// ── palette contrast (WCAG) ─────────────────────────────────────────────
// The plan's muted text came back at ~3.4:1 on its own background (judge:
// "nav items grey on grey"). Every part styles with these tokens, so fixing
// the tokens fixes every part at once: text tokens are pushed away from
// both surfaces (bg, alt) until they pass.
type Rgb = [number, number, number]
const rgbOf = (hex: string): Rgb | null => {
  const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  const at = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return [at(0), at(2), at(4)]
}
const hexOf = (c: Rgb) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

const legible = (text: string, surfaces: string[], min: number): string => {
  const c = rgbOf(text)
  const bgs = surfaces.map(rgbOf).filter((x): x is Rgb => x !== null)
  if (!c || !bgs.length) return text
  const passes = (x: Rgb) => bgs.every((b) => ratio(x, b) >= min)
  if (passes(c)) return text
  // move toward black on light surfaces, toward white on dark ones
  const target: Rgb = luminance(bgs[0]) > 0.35 ? [0, 0, 0] : [255, 255, 255]
  for (let t = 0.05; t <= 1; t += 0.05) {
    const next = mix(c, target, t)
    if (passes(next)) return hexOf(next)
  }
  return hexOf(target)
}

export const readablePalette = (
  raw: FanoutPlan['palette'],
): FanoutPlan['palette'] => {
  // 6-digit hex everywhere: the head appends alpha suffixes (bg + "e6")
  const norm = (v: string) => {
    const c = rgbOf(v)
    return c ? hexOf(c) : v
  }
  const p = {
    bg: norm(raw.bg),
    fg: norm(raw.fg),
    acc: norm(raw.acc),
    mut: norm(raw.mut),
    line: norm(raw.line),
    alt: norm(raw.alt),
  }
  const surfaces = [p.bg, p.alt]
  return {
    ...p,
    fg: legible(p.fg, surfaces, 7),
    mut: legible(p.mut, surfaces, 4.5),
    acc: legible(p.acc, [p.bg], 3),
  }
}

// One <link> per family and weight: Google css2 rejects the WHOLE request
// when any family lacks a requested axis/weight, so a bold link that 400s
// costs only bold, never the family.
const fontLinks = (f: FanoutPlan['fonts']) =>
  [...new Set([f.display, f.body, f.mono])]
    .flatMap((name) => {
      const family = encodeURIComponent(name).replace(/%20/g, '+')
      return [`family=${family}`, `family=${family}:wght@700`]
    })
    .map(
      (q) =>
        `<link href="https://fonts.googleapis.com/css2?${q}&display=swap" rel="stylesheet">`,
    )
    .join('')

// Hero copy over a full-bleed photo failed legibility in 9/16 fan-out pages
// (scrims were bottom-only gradients or absent). Dimming the background
// media of the opening part toward the page background is an always-correct
// scrim — the palette's fg already passes 7:1 on bg — with no stacking-order
// risk (no element is inserted above the text). A bg-coloured halo keeps
// copy readable over the brightest/busiest pixels that remain.
const heroLegibilityCss = (p: FanoutPlan) => {
  const top = `#${p.parts[0].id}`
  // the opening part's fixed nav: its own surface + text from the palette
  // (attribute selector outranks the runner's bg-black/40 text-white patch,
  // which keys on the nav tag alone and misses a bg on a child layer)
  const nav = `body>nav[class],body>header>nav[class]{background:${p.palette.bg}e6;color:${p.palette.fg};backdrop-filter:blur(12px)}`
  return `${nav}${top} :is(img,video,picture).absolute:is(.inset-0,.object-cover,.h-full){opacity:.45}${top} :is(h1,h2,p,li,span,a,div[class*=tracking]){text-shadow:0 1px 18px ${p.palette.bg}cc,0 0 2px ${p.palette.bg}99}`
}

// Written by code: every part styles against these token names, so parts
// written in parallel agree on colour and type without seeing each other.
export const headOf = (p: FanoutPlan): string => `<!doctype html>
<html lang="${p.lang || 'en'}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${p.title.replace(/</g, '&lt;')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${fontLinks(p.fonts)}
<script src="https://cdn.tailwindcss.com"></script>
<script>tailwind.config={theme:{extend:{colors:${JSON.stringify(p.palette)},fontFamily:{display:[${JSON.stringify(p.fonts.display)},'serif'],body:[${JSON.stringify(p.fonts.body)},'sans-serif'],mono:[${JSON.stringify(p.fonts.mono)},'monospace']}}}}</script>
<style>html,body{background:${p.palette.bg};color:${p.palette.fg}}${heroLegibilityCss(p)}</style>
</head>
<body class="bg-bg text-fg font-body antialiased">`

const partContract = (p: FanoutPlan, part: FanoutPart) => {
  const first = part.id === p.parts[0].id
  const last = part.id === p.parts[p.parts.length - 1].id
  const wrapper = first
    ? `<nav> (fixed top-0, links to the outline anchors) followed by <header id="${part.id}">`
    : last
      ? `<footer id="${part.id}">`
      : `<section id="${part.id}">`
  return `PARALLEL PART CONTRACT — this OVERRIDES any instruction to emit a complete document. Other writers are writing the other parts of this same page right now; you write ONLY your part.
BRAND (verbatim everywhere): ${p.brand}
ART DIRECTION: ${p.concept}
DESIGN SYSTEM — already in <head>, do NOT emit doctype/html/head/body/tailwind.config/font links: Tailwind token colors bg fg acc mut line alt (bg-bg, text-fg, text-acc, bg-alt, border-line, text-mut, from-acc/20 …), fonts font-display font-body font-mono. Use these tokens for every color and font; arbitrary hex only for subtle tints.
PAGE OUTLINE (anchors you may link to; other writers own the other parts' content — never repeat it): ${p.parts.map((x) => `#${x.id} — ${x.role}: ${x.content}`).join(' | ')}
YOUR PART: #${part.id} — ${part.role}: ${part.content}
PAGE-WIDE RULES: ${first ? "you own the page's ONLY <h1>, the nav wordmark (data-logo when a logo is asked for) and any PINNED SCENE / chapter story the rules ask for" : 'use h2/h3 only (the top part owns the single <h1>); ignore any PINNED SCENE / chapter-story / hero instruction and never use the class names chapter, beat, rail or hero'} | prefix every id you create with "${part.id}-" (except the wrapper id) so ids never collide with other parts.
EMIT ONLY: ${wrapper} … closed, then optionally ONE <style> for keyframes/complex selectors scoped under #${part.id}, then optionally ONE plain classic <script> (no type, no IIFE — code wraps it in its own scope) that only queries elements inside #${part.id} (and the nav if you wrote it) and never references elements of other parts; no inline on*= handler attributes — bind listeners in your script.
CONTENT: every card/item is distinct — no two share a title, number or copy | numbers are written as their final value in the markup (a counter that starts at 0 shows 0 to anyone who doesn't scroll) | never an empty box, grey skeleton, map/image placeholder or initials monogram where a picture belongs: use a supplied photo, or design a typographic / inline-SVG treatment.
LENGTH: your whole output stays under ~3,500 characters — dense and specific, never padded; parallel writers finish only as fast as the longest part. No markdown fences, no commentary.`
}

const stripFences = (t: string) =>
  t
    .trim()
    .replace(/^```[\w-]*\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .replace(
      /<\/?(?:html|body)[^>]*>|<!doctype[^>]*>|<head>[\s\S]*?<\/head>/gi,
      '',
    )
    .trim()

// Hedging: Mercury's per-request speed varies ~6x (73 vs 435 tok/s within
// one run), so one straggler part set the page's wall time. Once half the
// parts are back at time T, any part still running at HEDGE_FACTOR x T (or
// at HEDGE_MAX_MS) gets a duplicate request; the first copy back wins and
// the other is aborted.
const HEDGE_FACTOR = 1.5
const HEDGE_MAX_MS = 15_000
// DeepSeek parts peaked at 3,682 tokens on 2026-11-09; a runaway hits this sooner and retries
const PART_MAX_TOKENS = 4500

export const writeParts = (
  ai: AI,
  rubric: string,
  plan: FanoutPlan,
  request: string,
  context: string | undefined,
  signal: AbortSignal | undefined,
  onUsage: (u: ProviderUsage | undefined) => void,
  onEstimatedUsage: (u: ProviderUsage | undefined) => void,
): Promise<string[]> => {
  const t0 = Date.now()
  const n = plan.parts.length
  let done = 0
  const hedges: (() => void)[] = []
  const timers: ReturnType<typeof setTimeout>[] = []
  const hedgeAll = () => hedges.splice(0).forEach((h) => h())
  timers.push(setTimeout(hedgeAll, HEDGE_MAX_MS))
  const runController = new AbortController()
  const runSignal = signal
    ? AbortSignal.any([signal, runController.signal])
    : runController.signal

  const writeOne = (part: FanoutPart): Promise<string> =>
    new Promise((resolve, reject) => {
      const copies: AbortController[] = []
      const reportedUsage = new Map<number, ProviderUsage>()
      let winnerText: string | undefined
      let winnerCopy: number | undefined
      let completedCopies = 0
      let failures = 0
      let lastError: unknown
      const finishIfSettled = () => {
        if (winnerText !== undefined && completedCopies === copies.length)
          resolve(winnerText)
        else if (winnerText === undefined && failures >= copies.length)
          reject(lastError)
      }
      const launch = (copy: number, maxTokens = PART_MAX_TOKENS) => {
        const controller = new AbortController()
        copies.push(controller)
        const linked = AbortSignal.any([runSignal, controller.signal])
        ai.call(
          `${rubric}\n${partContract(plan, part)}`,
          `REQUEST: ${request}${context ? `\n\n${context}` : ''}`,
          {
            maxTokens,
            reasoning: { enabled: false },
            // Every returned provider response reports its own usage once.
            // Aborted copies without a usage payload remain unestimated here.
            onUsage: (u) => {
              if (
                u &&
                ((u.prompt_tokens ?? 0) > 0 || (u.completion_tokens ?? 0) > 0)
              )
                reportedUsage.set(copy, u)
              onUsage(u)
            },
            signal: linked,
          },
        ).then(
          (r) => {
            if (winnerText !== undefined) {
              completedCopies++
              finishIfSettled()
              return
            }
            if (r.finishReason === 'length') {
              console.log(
                `    [fanout] part ${part.id}${copy ? ' (retry)' : ''} truncated at ${r.usage?.completion_tokens ?? '?'} tokens`,
              )
              failures++
              lastError = new Error(`fanout part ${part.id} truncated`)
              if (copies.length === 1) {
                const at = hedges.indexOf(hedge)
                if (at >= 0) hedges.splice(at, 1)
                hedge(12_000)
              }
              completedCopies++
              finishIfSettled()
              return
            }
            winnerText = stripFences(r.text)
            winnerCopy = copy
            copies.forEach((c, i) => i !== copy && c.abort())
            console.log(
              `    [fanout] part ${part.id}${copy ? ' (hedge)' : ''}: ${r.sec}s ${r.usage?.completion_tokens ?? '?'} tok ${r.text.length} chars finish=${r.finishReason ?? '?'}`,
            )
            if (++done === Math.ceil(n / 2)) {
              const at = (Date.now() - t0) * HEDGE_FACTOR
              timers.push(setTimeout(hedgeAll, at - (Date.now() - t0)))
            }
            completedCopies++
            finishIfSettled()
          },
          (error: unknown) => {
            if (winnerText !== undefined) {
              if (copy !== winnerCopy && !reportedUsage.has(copy))
                onEstimatedUsage(
                  winnerCopy === undefined
                    ? undefined
                    : reportedUsage.get(winnerCopy),
                )
              completedCopies++
              finishIfSettled()
              return
            }
            lastError = error
            failures++
            if (runSignal.aborted) {
              completedCopies++
              finishIfSettled()
              return
            }
            if (copies.length === 1) {
              // the only copy failed: hedge it now instead of failing the page
              const at = hedges.indexOf(hedge)
              if (at >= 0) hedges.splice(at, 1)
              hedge()
            }
            completedCopies++
            finishIfSettled()
          },
        )
      }
      const hedge = (maxTokens = PART_MAX_TOKENS) => {
        if (winnerText !== undefined || runSignal.aborted || copies.length > 1)
          return
        console.log(
          `    [fanout] hedging part ${part.id} at ${((Date.now() - t0) / 1000).toFixed(1)}s`,
        )
        launch(1, maxTokens)
      }
      hedges.push(hedge)
      launch(0)
    })

  const pending = plan.parts.map((part) =>
    writeOne(part).catch((error: unknown) => {
      runController.abort(error)
      throw error
    }),
  )
  return Promise.allSettled(pending)
    .then((results) =>
      results.map((result) => {
        if (result.status === 'rejected') throw result.reason
        return result.value
      }),
    )
    .finally(() => timers.forEach(clearTimeout))
}

// Each part's classic inline script runs in its own function scope, so
// top-level names written by parallel writers can never collide. Done by
// code: asked to write the wrapper, Mercury emitted "((){" (parse fault).
const scopeScripts = (part: string): string =>
  part.replace(
    /<script(\s+type=["']?text\/javascript["']?)?\s*>([\s\S]*?)<\/script>/gi,
    (_m, _type: string | undefined, code: string) =>
      code.trim() ? `<script>(()=>{\n${code.trim()}\n})();</script>` : '',
  )

// Counters authored as <span data-count="25">0</span> show "0" until a scroll
// trigger fires — frozen at 0 for screenshots, crawlers and anyone who never
// scrolls there ("0 HAPPY FAMILIES"). Write the final value; the runtime's
// count-up still animates from 0 when the element scrolls into view.
const COUNTER_AT_ZERO_RE =
  /(<([a-z][\w-]*)\b[^>]*\bdata-(?:count|target|to|value|number|count-to)=["']?([\d.,]+)["']?[^>]*>)\s*0(?:[.,]0+)?(\s*[+%kKmM×x]?\s*)(<\/\2>)/g
const settleCounters = (part: string) =>
  part.replace(
    COUNTER_AT_ZERO_RE,
    (
      _m,
      open: string,
      _tag: string,
      value: string,
      suffix: string,
      close: string,
    ) => `${open}${value}${suffix}${close}`,
  )

const uniquePartIds = (parts: string[]): string[] => {
  const used = new Set<string>()
  return parts.map((part) => {
    const { document } = parseHTML(
      `<!doctype html><html><body>${part}</body></html>`,
    )
    for (const element of document.querySelectorAll('[id]')) {
      const id = element.getAttribute('id') ?? ''
      if (!used.has(id)) {
        used.add(id)
        continue
      }
      // Keep the first anchor as the canonical target. Removing a repeated id
      // preserves every existing #id reference's browser behavior while making
      // the document's anchors unique.
      element.removeAttribute('id')
    }
    return document.body.innerHTML
  })
}

export const stitch = (plan: FanoutPlan, parts: string[]): string =>
  `${headOf(plan)}\n${uniquePartIds(parts)
    .map((part) => settleCounters(scopeScripts(part)))
    .join('\n')}\n</body>\n</html>`
