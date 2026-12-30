// decide — the entire routing/capability spec as ONE object.
// Speculative fan-out (TypeSafe's own pattern): every question is asked in a
// single systemOne call; `adds`/`addsBy` gates which tokens, sensors, and
// prevents actually reach the prompt. Reading this file = reading the spec —
// a rule lives in exactly one node, never scattered.
import { judge, choice, noul, score } from '@ship-fast/engine/sitegen/tsafe.ts'
import {
  UNIVERSAL_APP,
  APPSKEL,
  VIZ3DSKEL,
  WEBGL,
  SCROLLY,
  AWWWARDS,
  MOTION_RESTRAINED,
  MOTION_STANDARD,
  MOTION_CINEMATIC,
  GRAMMARS,
  MOTION_PRIMITIVES,
  SIGNATURE_VERBS,
} from './rubric.ts'
import * as C from './contracts.ts'

export interface Adds {
  prompt: string[]
  sensors: string[]
}
interface Node {
  id: string
  q: any // choice | noul | score question
  adds?: Adds // noul/score-threshold fire
  addsBy?: Record<string, Adds> // choice: keyed by option; score: keyed by level index
  fire?: number // noul probability threshold (default .5)
}

const none = { prompt: [], sensors: [] }

export const DECISION: Node[] = [
  // ── what is it ──
  {
    id: 'category',
    q: choice('What kind of site is this? Pick by what it DOES.', {
      landing: 'marketing/product page — narrative, hero, sections',
      commerce: 'shop — product grid, cart, checkout',
      app: 'stateful tool — dashboard, tracker, kanban, crud',
      content: 'articles/editorial — blog, journal, docs',
      social: 'feed/community — posts, votes, replies',
      media: 'audio/video player — playlist, transport',
      form: 'multi-input flow — survey, configurator, signup',
      game: 'playable — score, win/lose, input loop',
      viz3d: 'interactive 3D scene IS the product',
      other: 'none of these fit',
    }),
    addsBy: {
      commerce: {
        prompt: [UNIVERSAL_APP, APPSKEL],
        sensors: ['cart', 'dead-controls'],
      },
      app: {
        prompt: [UNIVERSAL_APP, APPSKEL],
        sensors: ['state', 'dead-controls'],
      },
      social: { prompt: [UNIVERSAL_APP, APPSKEL], sensors: ['dead-controls'] },
      form: {
        prompt: [UNIVERSAL_APP],
        sensors: ['validation', 'dead-controls'],
      },
      game: { prompt: [UNIVERSAL_APP], sensors: ['game-loop'] },
      media: { prompt: [UNIVERSAL_APP], sensors: ['audio-src', 'transport'] },
      landing: {
        prompt: [AWWWARDS, SCROLLY],
        sensors: ['stacked-chapters', 'scroll-lock'],
      },
      content: { prompt: [AWWWARDS], sensors: [] },
      viz3d: {
        prompt: [AWWWARDS, VIZ3DSKEL],
        sensors: ['webgl-boot', 'empty-canvas'],
      },
      other: none,
    },
  },

  // ── how it looks/moves ──
  {
    id: 'grammar',
    q: choice(
      'Which presentation grammar best fits this domain? Pick by what the DOMAIN is, not by spectacle.',
      GRAMMARS,
    ),
    addsBy: {
      webgl: { prompt: [WEBGL], sensors: ['webgl-boot'] },
      console: { prompt: [C.CONSOLE], sensors: [] },
      editorial: { prompt: [C.EDITORIAL], sensors: [] },
      minimal: none,
    },
  },

  // ── motion budget — how much movement the domain earns ──
  // choice (not score): score() returns a continuous value and addsBy keys
  // match exact levels, so a score node would never fire. Exactly one
  // MOTION token always reaches the prompt; cinematic additionally arms
  // SCROLLY so pinned/scrubbed structure exists outside landing too.
  {
    id: 'motion',
    q: choice(
      'How motion-rich should this site be? Pick for the DOMAIN and the reader task, not spectacle.',
      {
        restrained:
          'reading/working first — docs, dashboards, reference, checkout',
        standard: 'polished marketing/content — reveals, count-ups, hover life',
        cinematic:
          'narrative/brand experience — scroll story, depth, pinned scenes',
      },
    ),
    addsBy: {
      restrained: { prompt: [MOTION_RESTRAINED], sensors: [] },
      standard: { prompt: [MOTION_STANDARD], sensors: [] },
      cinematic: {
        prompt: [SCROLLY, MOTION_CINEMATIC],
        sensors: ['stacked-chapters', 'scroll-lock'],
      },
    },
  },

  // ── the one moment a visitor remembers — routed by what the brief is ABOUT ─
  // Without this every generated site reaches for the same flourish. Routed, so
  // the spread of moments across generations is decided by subject matter
  // rather than by whatever the model defaults to.
  {
    id: 'signature',
    q: choice(
      'Beyond the entrance, which ONE signature motion moment best fits what this site is actually about? Pick by the subject matter — a diagram wants a drawn line, a process wants an ordered assembly, a claim wants typography.',
      {
        draw: 'linework, contours, axes, diagrams, charts, maps — real geometry worth drawing',
        morph:
          'states and transitions — one thing genuinely becoming another thing',
        mask: 'a headline or claim worth reading line by line — editorial, manifesto, a big promise',
        path: 'a journey, route, delivery, signal or process arc — something that travels',
        sweep:
          'an ordered set whose sequence carries meaning — pipeline, steps, ranking',
        none: 'nothing beyond the entrance is needed here',
      },
    ),
    addsBy: {
      draw: { prompt: [MOTION_PRIMITIVES, SIGNATURE_VERBS.draw], sensors: [] },
      morph: {
        prompt: [MOTION_PRIMITIVES, SIGNATURE_VERBS.morph],
        sensors: [],
      },
      mask: { prompt: [MOTION_PRIMITIVES, SIGNATURE_VERBS.mask], sensors: [] },
      path: { prompt: [MOTION_PRIMITIVES, SIGNATURE_VERBS.path], sensors: [] },
      sweep: {
        prompt: [MOTION_PRIMITIVES, SIGNATURE_VERBS.sweep],
        sensors: [],
      },
      none: none,
    },
  },

  // ── capabilities — speculative nouls, applied only when true ──
  {
    id: 'imagery',
    q: noul(
      'Does this domain want real photographic imagery (product shots, food, people, places)?',
    ),
    adds: { prompt: [], sensors: ['images'] },
  },
  {
    id: 'logo',
    q: noul('Should this site carry a generated logo mark in the nav?'),
    adds: { prompt: [C.LOGO_CONTRACT], sensors: ['logo'] },
  },
  {
    id: 'scrolly',
    q: noul(
      'Is pinned scroll-driven storytelling (chapters scrubbed by scroll) the right structure?',
    ),
    adds: { prompt: [SCROLLY], sensors: ['stacked-chapters', 'scroll-lock'] },
  },
  {
    id: 'storyscene',
    q: noul(
      'Does the brief center on ONE persistent visual subject — a physical product, device, garment, map, diagram, or data object — that should stay pinned and transform through a scroll-driven chapter story?',
    ),
    adds: {
      prompt: [C.STORYSCENE],
      sensors: ['stacked-chapters', 'scroll-lock'],
    },
  },
  {
    id: 'audio',
    q: noul('Does the user expect real audio playback?'),
    adds: { prompt: [C.AUDIO], sensors: ['audio-src'] },
  },
  {
    id: 'persist',
    q: noul('Should user state survive reload (cart, settings, progress)?'),
    adds: { prompt: [C.PERSIST], sensors: ['persistence'] },
  },
  {
    id: 'density',
    q: score('How dense should the content be?', [
      'sparse hero-led',
      'standard',
      'dense — many items/data',
    ]),
    addsBy: { '2': { prompt: [C.DENSITY], sensors: ['empty'] } },
  },
  {
    id: 'vscomputer',
    q: noul(
      'Is this a game/tool where the user plays against or competes with the computer?',
    ),
    adds: { prompt: [C.GAMEAI], sensors: ['game-loop'] },
  },
]

// ── resolver ──
export interface Decision {
  prompt: string[] // token blocks to inject
  sensors: string[] // probe ids to run
  meta: Record<string, string | number> // raw answers for logging
  // the Jev decision call is a real LLM call and was previously only logged.
  // Its tokens are part of the generation's cost.
  usage?: { input_tokens?: number; output_tokens?: number }
}

export const decide = async (
  vague: string,
  signal?: AbortSignal,
): Promise<Decision> => {
  signal?.throwIfAborted()
  const questions = Object.fromEntries(DECISION.map((n) => [n.id, n.q]))
  const out: Decision = { prompt: [], sensors: [], meta: {} }
  try {
    const { answers, usage } = await judge(
      questions,
      { request: vague },
      { signal },
    )
    for (const n of DECISION) {
      const a = answers[n.id]
      if (!a) continue
      if (a.choice !== undefined) {
        out.meta[n.id] = a.choice
        const sel = n.addsBy?.[a.choice]
        if (sel) {
          out.prompt.push(...sel.prompt)
          out.sensors.push(...sel.sensors)
        }
      } else if (a.noul !== undefined) {
        out.meta[n.id] = +a.noul.toFixed(2)
        // vscomputer is meaningless outside games — gate it on category
        const gated = n.id === 'vscomputer' && out.meta.category !== 'game'
        if (!gated && a.noul >= (n.fire ?? 0.5) && n.adds) {
          out.prompt.push(...n.adds.prompt)
          out.sensors.push(...n.adds.sensors)
        }
      } else if (a.score !== undefined) {
        out.meta[n.id] = a.score
        const sel = n.addsBy?.[String(a.score)]
        if (sel) {
          out.prompt.push(...sel.prompt)
          out.sensors.push(...sel.sensors)
        }
      }
    }
    if (usage) out.usage = usage
  } catch {
    signal?.throwIfAborted()
    /* Jev down → fall through to defaults below */
  }
  // Jev failure or empty answers → safe default: the richest common path
  // (landing + scrolly + imagery + logo). Never ship a bare prompt.
  if (!out.prompt.length && !out.sensors.length) {
    out.prompt.push(AWWWARDS, SCROLLY, C.LOGO_CONTRACT)
    out.sensors.push('stacked-chapters', 'scroll-lock', 'images', 'logo')
    out.meta.fallback = 1
  }
  out.prompt = [...new Set(out.prompt)]
  out.sensors = [...new Set(out.sensors)]
  return out
}
