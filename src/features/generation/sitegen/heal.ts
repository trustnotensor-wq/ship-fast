// heal — smoke the artifact on a real http origin, let sensors produce facts,
// let Jev score/confirm them, and patch through the fixer for up to 3 rounds.
// All judgment is Jev's; sensors only measure.
import type { ProviderUsage } from './usage.ts'
import { localizeFault, scoreFaults } from './faults.ts'
import { fix } from './fixer.ts'
import { fim, fimAvailable } from './fim.ts'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { parse } from 'acorn'
import { CdpBrowser, type CdpTarget } from '@ship-fast/engine/sitegen/cdp.ts'
import { runAgent } from '@ship-fast/engine/sitegen/agent.ts'
import * as S from './sensors.ts'

declare const Bun: any

// Module-aware stripping for classic-script parse gates. `new Function` and
// `node --check` on .js parse as classic scripts: no import/export, no
// top-level await — yet generated pages ship `<script type="module">` blocks
// (Lenis runtime, WebGL boot) that are legal in the browser. Strip single-line
// import/export statements first; anything still failing is settled by
// `moduleParses`. [^\n] keeps every match on one line so a stray `import` can
// never swallow a function body on a later line, and a trailing-code Lenis
// line (`import*as _lm from '…';window.Lenis=_lm.default`) keeps its code.
const stripModuleSyntax = (s: string) =>
  s
    .replace(/^\s*import\s*[^;\n]*?\bfrom\s*['"][^'"]+['"];?[^\n]*$/gm, '')
    .replace(/^\s*import\s*['"][^'"]+['"];?\s*$/gm, '')
    .replace(
      /^\s*export\s+(?:const|let|var|function|class|default)\b[^\n]*$/gm,
      '',
    )

/** In-process module-context parse — settles import/export and top-level
 * await that classic-script parsing rejects, without a subprocess. */
const moduleParses = (js: string): boolean => {
  try {
    parse(js, { ecmaVersion: 'latest', sourceType: 'module' })
    return true
  } catch {
    return false
  }
}

const scriptBlocks = (html: string): string[] =>
  [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(
      (m) =>
        !/type=["'](?:importmap|application\/json|text\/template)/i.test(m[1]),
    )
    .map((m) => stripModuleSyntax(m[2]))

export const parses = (js: string) => {
  const body = stripModuleSyntax(js)
  try {
    new Function(body)
    return true
  } catch {
    return moduleParses(body)
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// evaluate a serialized sensor fn — sensors.ts exports plain browser-side
// functions; playwright used to serialize them, CDP wants the source string.
const sensor = <A, R>(p: CdpTarget, fn: (a: A) => R, arg?: A) =>
  p
    .evaluate<R>(`(${fn.toString()})(${JSON.stringify(arg ?? null)})`, true)
    .catch(() => null)

export const heal = async (
  html: string,
  opts: {
    pageUrl: string
    persist?: (html: string) => Promise<void> | void
    elapsed: () => string
    scrollyReq: boolean
    meta?: Record<string, unknown>
    goal?: string
    /** Heal rounds are real LLM spend; reported so they reach cost accounting. */
    onUsage?: (usage: ProviderUsage | undefined) => void
  },
): Promise<{ html: string; imgSrcs: string[] }> => {
  const imgSrcs = new Set<string>()
  const browser = await CdpBrowser.open()
  try {
    for (let round = 0; round < 3; round++) {
      const p = await browser.newPage() // fresh realm per round
      const errs: string[] = []
      const errLines: number[] = []
      p.on('Runtime.exceptionThrown', (pr) => {
        const d = pr.exceptionDetails as
          | { text?: string; exception?: { description?: string } }
          | undefined
        const msg = d?.exception?.description ?? d?.text ?? 'exception'
        errs.push(msg)
        const m = /:(\d+):\d+/.exec(msg)
        if (m) errLines.push(+m[1])
      })
      // auto-accept dialogs — generated code may alert/confirm
      p.on('Page.javascriptDialogOpening', () => {
        p.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
      })
      // load-time console errors — the agent's streams attach post-nav, so
      // errors thrown during initial load would escape without this.
      const consoleErrs: string[] = []
      p.on('Runtime.consoleAPICalled', (pr) => {
        const t = String(pr.type ?? '')
        if (t !== 'error') return
        const args = (
          (pr.args as Array<{ value?: unknown; description?: string }>) ?? []
        )
          .map((a) => a.value ?? a.description ?? '')
          .join(' ')
        consoleErrs.push(`console: ${args}`.slice(0, 300))
      })
      // ?r= busts the preview cache so a healed revision is seen on reload
      await p
        .navigate(
          `${opts.pageUrl}${opts.pageUrl.includes('?') ? '&' : '?'}r=${round}-${Date.now()}`,
        )
        .catch(() => {})
      // page unreachable or empty → skip the round entirely. Without this a
      // dead URL reports every sensor fault and the fixer would "repair" a
      // blank page over good HTML.
      const loadedLen = await p
        .evaluate<number>('document.body?.innerHTML?.length ?? 0')
        .catch(() => 0)
      if (loadedLen < 200) {
        console.log(
          `    heal: page not loadable (${loadedLen}b body) — skipping round`,
        )
        await p.close()
        continue
      }
      await sleep(2000)

      const probe =
        (await sensor(p, S.pageProbe, opts.scrollyReq)) ?? ([] as string[])

      // Jev-driven exploration — the agent reads the indexed element table,
      // picks what a user would try (click/fill/scroll), and streams console
      // errors, exceptions, and dead controls back as findings.
      const agent = await runAgent(
        p,
        opts.goal ??
          'Exercise this site like a curious user: click controls, fill inputs, scroll. Surface anything broken.',
        { steps: 10 },
      )
      probe.push(...agent.findings)
      if (agent.actionsTaken)
        console.log(
          `    [agent] ${agent.actionsTaken} actions, ${agent.findings.length} findings`,
        )

      // mobile — raw geometry facts at 375px
      await p.setViewport(375, 812)
      await sleep(600)
      const mobile = (await sensor(p, S.mobileProbe)) ?? ([] as string[])
      // harvest every img src the DOM resolved (incl. JS-built/template URLs) —
      // the browser fetched mounted ones; the set feeds the post-heal warm pass
      ;(
        await p
          .evaluate<string[]>('[...document.images].map(i => i.src)')
          .catch(() => [] as string[])
      )
        .filter((u) => u.includes('placeholdr.dev'))
        .forEach((u) => imgSrcs.add(u))
      await p.close()

      // sensors produce FACTS; Jev scores the taxonomy + confirms each finding
      let findings = [
        ...errs.map((e) => `runtime: ${e}`),
        ...consoleErrs,
        ...probe,
        ...mobile,
      ]
      const scored = await scoreFaults(html, findings)
      const jevFinds = scored.classes
        .filter((c) => !findings.some((f) => f.startsWith(c.split('-')[0])))
        .map(
          (c) =>
            `jev fault: ${c} detected — ${c.includes('gsa') ? 'layout/state defect' : 'interaction/data defect'}`,
        )
      findings = [...scored.confirmed, ...jevFinds]
      if (scored.classes.length)
        console.log(
          `    [jev] classes: ${scored.classes.join(', ')} | confirmed ${scored.confirmed.length}/${findings.length - jevFinds.length}`,
        )

      // contract-presence checks — fired tokens must have materialized.
      // name-agnostic structural checks, not naming conventions.
      const meta = opts.meta ?? {}
      if (+String(meta.vscomputer ?? 0) >= 0.5) {
        // AI opponent exists iff some non-click path calls the move engine —
        // a timer/scheduled call into the same move() the click handler uses
        const hasAi =
          /setTimeout\s*\(\s*\(?\s*\)?\s*=>?\s*(?:\w+\s*\(|[a-z_$][\w$]*move)/i.test(
            html,
          ) ||
          /\b(ai|computer|engine|bot|cpu|machine|opponent)[\w$]*\s*\(/i.test(
            html,
          )
        if (!hasAi)
          findings.push(
            "contract: no AI opponent — FIX BY APPEND: add aiMove(){ collect every legal {from,to} for the side to move, prefer captures, call the same move(from,to) the click handler uses } and invoke it via setTimeout from the post-move path when it's the AI's turn",
          )
      }
      if (+String(meta.audio ?? 0) >= 0.5 && !/<audio\b/i.test(html))
        findings.push(
          'contract: audio fired but no <audio> element exists in markup',
        )
      if (
        +String(meta.persist ?? 0) >= 0.5 &&
        !/localStorage|sessionStorage|indexedDB/i.test(html)
      )
        findings.push(
          'contract: persist fired but no storage API is used — state does not survive reload',
        )
      if (+String(meta.logo ?? 0) >= 0.5 && !/data-logo/i.test(html))
        findings.push(
          'contract: logo fired but no data-logo mark or wordmark exists in the nav',
        )
      // parse error in ANY inline script is a finding — fix must repair all of
      // them or the whole patch is rejected at the parses() gate below
      const blocks = scriptBlocks(html).sort((a, b) => b.length - a.length)
      const parseErrs = blocks
        .map((b, i) => {
          const body = stripModuleSyntax(b)
          try {
            new Function(body)
            return null
          } catch (e) {
            // valid ES module (imports / top-level await) — parses in the
            // browser, only the classic-script gate rejects it
            if (moduleParses(body)) return null
            return `script#${i} (${b.length}b): ${String(e).slice(0, 120)}`
          }
        })
        .filter(Boolean) as string[]
      for (const pe of parseErrs)
        if (!findings.some((f) => f.includes(pe)))
          findings.unshift(`runtime: parse error — ${pe}`)

      // FIM seam repair — node --check gives the exact seam line; tight mask
      // → infill → splice. Diffusion-native repair, far more reliable than the
      // batch fixer on syntax faults. Runs every round including the last.
      if (fimAvailable) {
        for (const b of blocks) {
          try {
            new Function(stripModuleSyntax(b))
            continue
          } catch {
            if (moduleParses(stripModuleSyntax(b))) continue
            /* locate below */
          }
          // .mjs so module-syntax blocks get a real line number instead of a
          // false "Cannot use import statement" that would FIM-mangle them
          const tmp = `/tmp/sitegen-heal-${Date.now()}-${Math.random()}.mjs`
          writeFileSync(tmp, b)
          const r = spawnSync('node', ['--check', tmp])
          const out =
            (r.stderr?.toString() ?? '') + (r.stdout?.toString() ?? '')
          const m = /:(\d+)\s*\n/.exec(out)
          if (!m) continue
          const li = +m[1] - 1
          const lines = b.split('\n')
          const bs = html.indexOf(b) + lines.slice(0, li).join('\n').length
          const be = bs + lines[li].length
          const infill = await fim(html.slice(0, bs), html.slice(be))
          if (infill === null) continue
          const clean = infill.replace(
            /<\/?(?:script|style|html|body)[^>]*>/gi,
            '',
          )
          const cand = html.slice(0, bs) + clean + html.slice(be)
          if (scriptBlocks(cand).every(parses)) {
            html = cand
            await opts.persist?.(html)
            console.log(`    fim: repaired seam at script L${li + 1}`)
          }
        }
      }

      // cross-script name collision — "Identifier 'X' has already been
      // declared" means a CDN/runtime top-level owns X. Structural fix:
      // scope the app script inside an IIFE — one change, kills the whole
      // class regardless of which names collide. Inline handlers are already
      // banned by contract, so scoping is safe.
      for (const e of errs) {
        const m = /Identifier '(\w+)' has already been declared/.exec(e)
        if (!m) continue
        const biggest = blocks[0]
        if (/^\s*\(\s*(?:async\s*)?(?:function|\()/.test(biggest)) {
          console.log(`    collision '${m[1]}': already scoped`)
          continue
        }
        const wrapped = `\n(async()=>{${biggest}\n})();\n`
        const cand = html.replace(biggest, () => wrapped) // fn form — $$ in content would be eaten as a $ escape otherwise
        if (cand === html) {
          console.log(`    collision '${m[1]}': replace miss`)
          continue
        }
        if (scriptBlocks(cand).every(parses)) {
          html = cand
          await opts.persist?.(html)
          console.log(
            `    scoped app script in IIFE — '${m[1]}' collision resolved`,
          )
        } else
          console.log(`    collision '${m[1]}': wrap rejected by parse gate`)
      }

      // FIM for runtime crashes too — the pageerror stack gives the file line;
      // mask it, redenoise. Catches TDZ/order seams that parse fine.
      if (fimAvailable && errs.length && errLines[0]) {
        const li = errLines[0] - 1
        const htmlLines2 = html.split('\n')
        if (li >= 0 && li < htmlLines2.length) {
          const bs = htmlLines2.slice(0, li).join('\n').length
          const infill = await fim(
            html.slice(0, bs),
            html.slice(bs + htmlLines2[li].length),
          )
          if (infill !== null) {
            const clean = infill.replace(
              /<\/?(?:script|style|html|body)[^>]*>/gi,
              '',
            )
            const cand =
              html.slice(0, bs) + clean + html.slice(bs + htmlLines2[li].length)
            if (scriptBlocks(cand).every(parses)) {
              html = cand
              await opts.persist?.(html)
              console.log(`    fim: repaired runtime fault at file L${li + 1}`)
            }
          }
        }
      }

      if (!findings.length) {
        console.log(`    [${opts.elapsed()}] smoke clean`)
        break
      }
      findings.forEach((f) => console.log(`    func: ${f}`))
      if (round === 2) break

      // fixer edits only inside Jev-localized ranges (+ script/style append sites)
      const htmlLines = html.split('\n')
      const ranges = await localizeFault('file', html, findings.join('; '))
      if (errLines[0]) {
        const li = errLines[0] - 1
        const depth = htmlLines.map(
          (l) => (l.match(/\{/g) || []).length - (l.match(/\}/g) || []).length,
        )
        let s = li,
          running = 0
        for (let i = li; i >= 0; i--) {
          running += depth[i]
          if (depth[i] > 0 && running > 0) {
            s = i
            break
          }
          s = i
        }
        let e = li,
          close = 0
        for (let i = li; i < htmlLines.length; i++) {
          close += depth[i]
          if (close <= -1 && depth[i] < 0) {
            e = i
            break
          }
          e = i
        }
        ranges.push({
          start: s,
          end: e + 1,
          range: `runtime-block L${s + 1}-${e + 1}`,
          text: '',
        })
      }
      for (const tag of ['</script>', '</style>']) {
        const i = htmlLines.findIndex((l) => l.includes(tag))
        if (i > 0)
          ranges.push({ start: i - 1, end: i, range: `${tag}-end`, text: '' })
      }
      // sparse-grid findings need the seed/init code in range — localizeFault
      // tends to point at render code, but the fix lives in the init block
      if (findings.some((f) => f.includes('game seed is incomplete'))) {
        const initIdx = htmlLines.findIndex((l) =>
          /state\.board\s*=|createBoard|initBoard|seed|INITIAL|\.fill\(null\)/.test(
            l,
          ),
        )
        if (initIdx > 0) {
          let s = initIdx,
            e = initIdx
          for (let i = initIdx; i >= 0; i--) {
            if (/function |const \w+\s*=\s*\(/.test(htmlLines[i])) {
              s = i
              break
            }
            s = i
          }
          for (let i = initIdx; i < htmlLines.length; i++) {
            if (/^\s*}/.test(htmlLines[i]) && i > initIdx) {
              e = i + 1
              break
            }
            e = i
          }
          ranges.push({
            start: s,
            end: e + 1,
            range: `seed-init L${s + 1}-${e + 1}`,
            text: '',
          })
        }
      }
      console.log(
        `    heal round ${round + 1}: fixer — ${ranges.length} ranges for ${findings.length} faults`,
      )
      const patched = await fix(html, findings, ranges, {
        onUsage: opts.onUsage,
      })
      if (patched && scriptBlocks(patched).every(parses)) {
        html = patched
        await opts.persist?.(html)
      } else if (patched) {
        console.log('    fixer rejected — script broke')
      }

      // surgical fallback — batch fixer often skips capability faults. Mask
      // the enclosing block and let Mercury's native FIM redenoise ONLY that
      // region — the designed infill path, not a chat simulation.
      // Needs INCEPTION_API_KEY; without it the batch fixer is the only path.
      const surgical = async (match: RegExp, span = 1) => {
        if (!fimAvailable) return
        const lines = html.split('\n')
        const idx = lines.findIndex((l) => match.test(l))
        if (idx < 0) return
        // FIM masks must stay small — it infills line-scale gaps, whole
        // functions make it stop after the opener
        const s = idx,
          e = Math.min(idx + span, lines.length)
        const blockStart =
          html.indexOf(lines.join('\n')) + lines.slice(0, s).join('\n').length
        const blockEnd =
          html.indexOf(lines.join('\n')) + lines.slice(0, e).join('\n').length
        const infill = await fim(
          html.slice(0, blockStart),
          html.slice(blockEnd),
        )
        if (infill === null) return // api miss — empty infill = "delete", still valid
        const clean = infill.replace(
          /<\/?(?:script|style|html|body)[^>]*>/gi,
          '',
        )
        const candidate =
          html.slice(0, blockStart) + clean + html.slice(blockEnd)
        if (scriptBlocks(candidate).every(parses)) {
          html = candidate
          await opts.persist?.(html)
          console.log(`    fim: infilled L${s + 1}-${e}`)
        }
      }
      if (findings.some((f) => f.includes('game seed is incomplete')))
        await surgical(
          /state\.board\s*=|createBoard|initBoard|\.fill\(null\)/,
          10,
        ) // cover the seed calls below the init line
      if (findings.some((f) => f.includes('glyph cells share')))
        await surgical(/piece|glyph|text-\w+.*bg-|\.textContent\s*=\s*\w+\[/, 3)
      // AI opponent missing — a feature-add, not a line fix. Anchor a
      // steering comment at the end of the main script, let FIM write the
      // function after it, then anchor the trigger comment at the turn-flip
      // and let FIM wire the call. Two small infills, bidirectional context.
      if (findings.some((f) => f.includes('no AI opponent')) && fimAvailable) {
        const scriptEnd = html.lastIndexOf('</script>')
        if (scriptEnd > 0) {
          const marker =
            '\n// aiMove(): collect every legal {from,to} move for the side to move, prefer captures, call the same move(from,to) the click handler uses\n'
          const infill = await fim(
            html.slice(0, scriptEnd) + marker,
            html.slice(scriptEnd),
          )
          if (infill !== null) {
            const candidate =
              html.slice(0, scriptEnd) +
              marker +
              infill.replace(/<\/?(?:script|style|html|body)[^>]*>/gi, '') +
              html.slice(scriptEnd)
            if (scriptBlocks(candidate).every(parses)) {
              html = candidate
              console.log('    fim: appended aiMove')
              // wire the trigger — anchor comment at the turn flip
              const lines = html.split('\n')
              const ti = lines.findIndex((l) =>
                /turn\s*=\s*[^;]+;|postMove|afterMove|switchSide/i.test(l),
              )
              if (ti >= 0) {
                const trig =
                  "\n// when it is now the AI's turn: setTimeout(()=>aiMove(), 300)\n"
                const bs =
                  html.indexOf(lines.join('\n')) +
                  lines.slice(0, ti + 1).join('\n').length
                const infill2 = await fim(
                  html.slice(0, bs) + trig,
                  html.slice(bs),
                )
                if (infill2 !== null) {
                  const c2 =
                    html.slice(0, bs) +
                    trig +
                    infill2.replace(
                      /<\/?(?:script|style|html|body)[^>]*>/gi,
                      '',
                    ) +
                    html.slice(bs)
                  if (scriptBlocks(c2).every(parses)) {
                    html = c2
                    console.log('    fim: wired aiMove trigger')
                  }
                }
              }
              await opts.persist?.(html)
            }
          }
        }
      }
    }
    return { html, imgSrcs: [...imgSrcs] }
  } finally {
    await browser.close()
  }
}
