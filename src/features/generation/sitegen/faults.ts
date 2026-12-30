// faults — the complete GUI fault model, ported from Lelli/Blouin/Baudry
// "Classifying and Qualifying GUI Defects" (arXiv 1703.09567, validated on 279
// real bug reports) mapped onto our generated-site contract.
// Three uses: (1) prevention tokens in prompts, (2) deterministic probes in
// smoke, (3) Jev classification/localization for ambiguous findings.
import type { Question } from '@ship-fast/engine/sitegen/tsafe.ts'

export interface FaultClass {
  id: string
  asks: string // Jev phrasing for classification/scoring
  prevent: string // prompt token — tells the generator to not create this fault
}

// ── user interface faults (what's on screen) ──
const UI: FaultClass[] = [
  {
    id: 'gsa1-layout',
    asks: 'widgets laid out wrong — overlapping, inverted order, wrong size/position',
    prevent:
      'clean layout: no overlap, logical reading order | every region must earn its space — a rail/panel wider than ~25% viewport must be filled with content, not empty black space | hero/headline clears ALL fixed chrome — nav + announcement/meta bars stacked at top must not overlap each other or content; pad content below the combined bar height, no glyphs clipped at viewport edge | controls never overlap body text — absolutely-positioned buttons/toolbars get reserved space, never sit on top of paragraphs | sibling controls never overlap — action rows use flex+gap, no absolute siblings over buttons | keep readable text and image regions separate using grid/flex flow; intentional image collages and decorative layers may overlap when they do not obscure copy | when readable text overlays photography, put a solid or gradient scrim between image and copy | verify no readable text intersects a photo without a scrim | NEVER lock the viewport (overflow:hidden + height:100vh on body) unless content is designed to fit exactly — content that overflows a locked viewport is permanently unreachable',
  },
  {
    id: 'gsa2-state',
    asks: 'widget in wrong state — disabled when should be enabled, hidden when should show',
    prevent:
      'controls start enabled and visible unless the interaction explicitly disables them | scroll/IO-gated reveals must fire the handler once on init — chapter 0 active at load; never leave the first viewport at opacity:0 waiting for an event',
  },
  {
    id: 'gsa3-appear',
    asks: 'widget appearance broken — invisible icon/text, unreadable contrast',
    prevent:
      'every control has visible label/icon — no blank buttons | ambient overlays stay subtle — grain ≤7% opacity, never obscures content',
  },
  {
    id: 'dt1-render',
    asks: 'data rendered incorrectly — wrong field, mangled content, NaN/undefined visible',
    prevent:
      'render only fields the item actually has; never emit undefined/NaN to the DOM',
  },
  {
    id: 'dt2-props',
    asks: 'data properties wrong — text that should be a link/image is plain, dates not formatted',
    prevent:
      'respect field semantics — dates formatted, links clickable, images are <img>',
  },
  {
    id: 'dt3-type',
    asks: 'data type/format wrong — numbers as strings, unformatted currency',
    prevent:
      'format values for display — currency, dates, percentages | seed timestamps must match Date.now() units (milliseconds) — never seconds-since-epoch literals',
  },
]

// ── user interaction faults (what happens when you act) ──
const ACT: FaultClass[] = [
  {
    id: 'ib1-behavior',
    asks: 'interaction behavior broken — drag/scroll/hover interaction does not work',
    prevent:
      'declare every interaction the request implies — hover, drag, scroll, keyboard | render() must NOT rebuild the subtree containing a focused element — update item containers only, never the controls bar (typing must not steal focus)',
  },
  {
    id: 'act1-result',
    asks: 'action produces wrong result — like decrements, search returns wrong items',
    prevent:
      'each task does exactly what its name says — verify the semantics match the label',
  },
  {
    id: 'act2-dead',
    asks: 'control produces no action — click/type does nothing to state or DOM',
    prevent:
      'every control commits a task; every task mutates State or produces visible effect | every text input visibly responds to typing (filter, counter, live preview) — a silent input is a dead control',
  },
  {
    id: 'act3-wrong',
    asks: 'control triggers wrong action — button does something other than its label',
    prevent:
      'control → task mapping is exact; a button labeled X commits the task that does X',
  },
  {
    id: 'rvsb-undo',
    asks: 'reverting does not restore baseline — clear filter shows nothing, unlike fails, undo/redo wrong',
    prevent:
      'every interaction is reversible — empty input restores baseline, toggles toggle back',
  },
  {
    id: 'rvsb-inprog',
    asks: 'cannot interrupt an in-progress interaction — no cancel, escape does nothing',
    prevent: 'long/modal interactions are cancellable (Esc, cancel button)',
  },
  {
    id: 'fdbk-missing',
    asks: 'action gives no feedback — click produces no visible acknowledgment',
    prevent:
      'every action yields immediate visible feedback — state text, highlight, count change',
  },
  {
    id: 'fdbk-progress',
    asks: 'long action shows no progress — user cannot tell it is running',
    prevent:
      'async/long work shows progress — spinner, status line, disabled-until-done',
  },
]

// ── our generated-code specific classes (below the paper's level) ──
const CODE: FaultClass[] = [
  {
    id: 'ghost',
    asks: 'reads a value never set — window.* invented, undeclared global, missing helper',
    prevent:
      'only read declared State fields and provided slots — never invent globals',
  },
  {
    id: 'payload',
    asks: 'sender commits a payload shape the receiver does not read — wrong key or type',
    prevent:
      'payload keys must match the task expects list; ids stay consistent types',
  },
  {
    id: 'shape',
    asks: 'collection item fields disagree across tasks — seed writes content, search reads body',
    prevent:
      'one item shape for the whole spec — every task reads exactly the fields seed writes',
  },
  {
    id: 'empty',
    asks: 'declared region renders nothing — mount never painted, container stays empty',
    prevent: 'every declared region gets content on load — no dead containers',
  },
  {
    id: 'api-misuse',
    asks: 'DOM API used wrong — NodeList.indexOf, forEach on object, method on wrong type',
    prevent:
      'querySelectorAll returns a NodeList: forEach works, indexOf/map/filter do NOT — spread to array first ([...els].indexOf) | guard every element lookup — getElementById can return null; use ?. before .method()',
  },
]

export const FAULTS: FaultClass[] = [...UI, ...ACT, ...CODE]

// prevention tokens — the compact always-on line for fill/spec prompts.
// Derived from the fault model, not hand-rolled: every class contributes its
// prevent string so generation steers away from known failure modes.
export const PREVENT = `FAULT-FREE RULES: never put apostrophes inside single-quoted JS strings — use double quotes or backticks ("the dog's") | ${FAULTS.map((f) => f.prevent).join(' | ')}`

// ── localization fan-out ─────────────────────────────────────────────────
// one judge call: Noul per ~8-line chunk → the lines that own the fault.
// Returns structured ranges so the patch can splice — not just a hint string.
export interface FaultSpan {
  start: number
  end: number
  range: string
  text: string
}

export const localizeFault = async (
  slot: string,
  code: string,
  finding: string,
): Promise<FaultSpan[]> => {
  const lines = code.split('\n')
  if (lines.length < 12) return []
  const CH = 8
  const chunks: FaultSpan[] = []
  for (let i = 0; i < lines.length; i += CH)
    chunks.push({
      start: i,
      end: Math.min(i + CH, lines.length),
      range: `L${i + 1}-${Math.min(i + CH, lines.length)}`,
      text: lines.slice(i, i + CH).join('\n'),
    })
  try {
    const { judge, noul, prob } =
      await import('@ship-fast/engine/sitegen/tsafe.ts')
    const questions: Record<string, Question> = Object.fromEntries(
      chunks.map((_c, i) => [
        `c${i}`,
        noul(
          `Does THIS chunk contain the actual code responsible for: "${finding}"? (not merely related — the buggy lines themselves)`,
        ),
      ]),
    )
    const { answers } = await judge(questions, {
      slot,
      finding,
      chunks: chunks.map((c) => `${c.range}:\n${c.text}`),
    })
    // keep only the highest-confidence chunks — a fault lives in a few lines,
    // not everywhere; >60% of chunks firing means the question didn't localize
    const scoredChunks = chunks
      .map((c, i) => ({ c, p: prob(answers[`c${i}`]) }))
      .filter((x) => x.p > 0.55)
    scoredChunks.sort((a, b) => b.p - a.p)
    return scoredChunks.slice(0, 8).map((x) => x.c)
  } catch {
    return []
  }
}

// ── full-taxonomy scoring + FP gate ────────────────────────────────────────
// One judge call does two jobs: (a) score EVERY fault class against the
// artifact — coverage beyond what probes can sense (dt2, rvsb, fdbk, act1/3);
// (b) confirm each probe finding is a real user-visible defect, not an FP.
// Only confirmed findings may drive repairs.
export const scoreFaults = async (
  html: string,
  findings: string[],
): Promise<{ classes: string[]; confirmed: string[] }> => {
  try {
    const { judge, noul, prob } =
      await import('@ship-fast/engine/sitegen/tsafe.ts')
    const questions: Record<string, Question> = {
      ...Object.fromEntries(
        FAULTS.map((f) => [
          f.id,
          noul(`Does this generated site exhibit: ${f.asks}?`),
        ]),
      ),
      ...Object.fromEntries(
        findings.map((f, i) => [
          `f${i}`,
          noul(
            `Is this probe finding a REAL user-visible defect — not intentional design (layering, ghost text, marquee bleed), not a measurement artifact? "${f.slice(0, 140)}"`,
          ),
        ]),
      ),
    }
    const { answers } = await judge(questions, {
      html: html.slice(0, 12000),
      probe_findings: findings,
    })
    return {
      classes: FAULTS.filter((f) => prob(answers[f.id]) > 0.65).map(
        (f) => f.id,
      ),
      // runtime errors are execution facts — never subject to Jev veto
      confirmed: findings.filter(
        (f, i) => f.startsWith('runtime:') || prob(answers[`f${i}`]) > 0.5,
      ),
    }
  } catch {
    return { classes: [], confirmed: findings }
  }
}
