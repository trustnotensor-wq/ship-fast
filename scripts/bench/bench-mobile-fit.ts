/**
 * Model-ladder bench for narrow-viewport quality.
 *
 * `docs/engine-design-improvement-plan-2026-08-27.md` Phase 1 calls the
 * corrected Flash-ladder re-test the single highest-leverage design lever and
 * records that the bench script was never written. Ledger row 38 falsified
 * gemini-3.7-flash under a broken 8,192-token cap at ~55 tok/s; it now runs an
 * order of magnitude faster. Separately, responsive quality has had zero
 * measurements in this engine's history.
 *
 * This runs one arm per process because the runner reads PLAYGROUND_MODEL at
 * module load. It generates artifacts and records wall time, size and usage —
 * the fit measurement is a separate render pass, because layout only exists
 * after layout.
 *
 *   PLAYGROUND_MODEL=google/gemini-3.7-flash BENCH_OUT=/tmp/arm \
 *     infisical run --env=dev -- bun run scripts/bench/bench-mobile-fit.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'

import {
  EXEMPLAR_PREAMBLE,
  loadExemplar,
} from '../responsive-loop/exemplars.mjs'
import { ART_DIRECTOR_PROMPT } from '../../src/features/generation/server/generation-prompts'
import { classifyBrief } from '../../src/features/generation/server/site-kind'
import { runPlaygroundGeneration } from '../../src/features/generation/server/generation-runner'
import type {
  GenerationPersistence,
  PersistCompleteGenerationInput,
} from '../../src/features/generation/server/generation-runner'

const OUT = process.env.BENCH_OUT ?? '/tmp/bench-mobile-fit'
const ARM = process.env.PLAYGROUND_MODEL ?? 'google/gemini-3.1-flash-lite'
const REPS = Number(process.env.BENCH_REPS ?? 2)
mkdirSync(OUT, { recursive: true })

/** The hard case first: `fr` never produced a clean narrow render in 8 samples. */
const BRIEFS: ReadonlyArray<readonly [string, string, string]> = [
  [
    'fr',
    'fr',
    "Une app qui permet de vendre ses données numériques françaises directement pour faire de l'argent et pas laisser le gouvernement le faire gratos. C'est clairement un site pour troller suite aux différentes fuites de sécurité de la DGFiP etc.",
  ],
  [
    'jira',
    'en',
    'Build Jira Jr., a gamified project management SaaS designed for children aged 7-11. The application translates core Agile workflows (Kanban boards, backlog grooming, sprint planning, story points) into an intuitive chore and project tracker that feels like a videogame, paired with a parent-facing administrative dashboard.',
  ],
  [
    'news',
    'en',
    'A daily technology news magazine with sections for AI, hardware, policy, culture, reviews and opinion, plus an archive and a newsletter signup.',
  ],
]

/**
 * Prompt arms.
 *
 * The RESPONSIVENESS paragraph is ~1,085 chars of aspirational prose in the
 * middle of an 11k prompt, and the measured clean rate with it present is
 * 0.417 — it is not landing. Meanwhile the scorecard shows the model reliably
 * honours CRAFT CONTRACTS and OUTPUT RULES (two font families, hover states,
 * motion, Tailwind CDN). Those are terse, imperative and declared binding.
 *
 * So arm B does not add prose. It states the same requirement once, in the
 * register the model demonstrably obeys, as positive construction rather than
 * refusal — ledger row 39: naming a thing in a refusal produces the thing.
 */
const CRAFT_ANCHOR = '- ARCHETYPE:'
const RESPONSIVE_CONTRACT =
  '- RESPONSIVE: Author every multi-column arrangement single-column first and widen it at a breakpoint (grid-cols-1 then md:grid-cols-N). Wide data tables sit inside an overflow-x-auto wrapper that carries a min-w. Rows of links, badges or controls carry flex-wrap. Every column count above one is written with a breakpoint prefix.\n'

/**
 * Arm C — request-local, not system-prompt.
 *
 * `buildKindContract` already proves this channel works: the one-line category
 * contract in the user message measurably changes output (software briefs stop
 * receiving stock photography and grow a real data surface). The runner's own
 * comment calls it "request-local reinforcement ... so a high-temperature run
 * doesn't drift". Arm B put the requirement in the system prompt and moved
 * nothing; arm C states it where this engine's effective constraints live.
 *
 * Appended to the brief so it rides in the same message as the kind contract.
 */
const REQUEST_LOCAL_CONTRACT =
  '\n\nLayout contract: this page is read at 390px as often as at 1440px. Every column count above one carries a breakpoint prefix, wide data tables scroll inside their own wrapper, and rows of links or controls wrap. Compose it so nothing overlaps, nothing is cut off, and no text column falls below a readable width.'

/**
 * Arm D — learned, not authored.
 *
 * A page this engine produced that a browser confirmed renders correctly at a
 * phone width, reduced to a content-free skeleton and selected by site kind.
 * Nothing in it is written by hand: it earns its place by being measured, so
 * the reference improves as the engine does and a failure mode nobody
 * anticipated is covered as soon as one good page demonstrates the handling.
 */
const EXEMPLAR_DIR = process.env.BENCH_EXEMPLARS ?? ''

const PROMPT_VARIANT = process.env.BENCH_PROMPT ?? 'control'
const systemPromptOverride =
  PROMPT_VARIANT === 'craft'
    ? ART_DIRECTOR_PROMPT.replace(
        CRAFT_ANCHOR,
        RESPONSIVE_CONTRACT + CRAFT_ANCHOR,
      )
    : undefined
if (
  PROMPT_VARIANT === 'craft' &&
  systemPromptOverride === ART_DIRECTOR_PROMPT
) {
  throw new Error('craft anchor not found — prompt changed')
}

const armSlug = `${PROMPT_VARIANT}-${ARM.replace(/[^a-z0-9.]+/gi, '-')}`

const buildPrompt = (prompt: string): string => {
  if (PROMPT_VARIANT === 'request') return prompt + REQUEST_LOCAL_CONTRACT
  if (PROMPT_VARIANT !== 'exemplar') return prompt
  const exemplar = loadExemplar(EXEMPLAR_DIR, classifyBrief(prompt))
  if (!exemplar) return prompt
  return `${prompt}\n\n${EXEMPLAR_PREAMBLE}\n\n${exemplar.skeleton}`
}

const runOne = async (
  slug: string,
  lang: string,
  prompt: string,
  rep: number,
) => {
  let captured: PersistCompleteGenerationInput | null = null
  const persistence: GenerationPersistence = {
    completeGeneration: async (input) => {
      captured = input
      return { previewVersion: 1 }
    },
    failGeneration: async () => null,
    persistSubpage: async () => null,
  }
  const startedAt = Date.now()
  const result = await runPlaygroundGeneration({
    sessionId: `bench-${armSlug}-${slug}-${rep}`,
    prompt: buildPrompt(prompt),
    preferredLanguage: lang,
    ...(systemPromptOverride
      ? {
          promptStyle: 'custom' as const,
          customSystemPrompt: systemPromptOverride,
        }
      : {}),
    persistence,
  })
  const elapsedMs = Date.now() - startedAt
  if (result.status !== 'completed' || captured === null) {
    console.log(
      JSON.stringify({
        arm: ARM,
        slug,
        rep,
        status: result.status,
        elapsedMs,
        message: result.status === 'failed' ? result.message : undefined,
      }),
    )
    return
  }
  const done = captured as PersistCompleteGenerationInput
  const source = done.source ?? ''
  const name = `${armSlug}--${slug}--${rep}`
  writeFileSync(`${OUT}/${name}.html`, source)
  console.log(
    JSON.stringify({
      arm: ARM,
      name,
      elapsedMs,
      bytes: source.length,
      cost: done.cost ?? null,
      outputTokens: done.usage?.outputTokens ?? null,
    }),
  )
}

for (const [slug, lang, prompt] of BRIEFS)
  for (let rep = 1; rep <= REPS; rep += 1) await runOne(slug, lang, prompt, rep)
