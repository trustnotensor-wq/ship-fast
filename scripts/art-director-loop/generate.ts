/**
 * generate — one homepage through the REAL production path
 * (runPlaygroundGeneration: decide → sitegen → media/brand/repair), with
 * persistence mocked exactly like scripts/bench/bench-sitegen.ts.
 *
 * Candidate edits replace fields of one rubric category entry for this run
 * only, through the explicit `categoryOverrides` harness argument
 * (runPlaygroundGeneration → generateSite). The category sitegen picked is
 * read back from the composition spec so the loop counts only sites that
 * actually used the edited entry.
 */
import { runPlaygroundGeneration } from '@/features/generation/server/generation-runner'
import type { CategoryOverrides } from '@/features/generation/sitegen/rubric'
import type { SharedPromptOverrides } from '@/features/generation/sitegen/shared-prompt'
import type { Id } from '../../convex/_generated/dataModel'

export type GenerateResult =
  | { ok: true; html: string; category: string; wallMs: number }
  | { ok: false; error: string; wallMs: number }

let seq = 0

export type Prompting = {
  categoryOverrides: CategoryOverrides
  sharedPromptOverrides?: SharedPromptOverrides
  /** EXPERIMENT: sitegen fan-out engine arm */
  fanout?: boolean
}

const categoryOf = (compositionSpecJson: unknown): string => {
  if (typeof compositionSpecJson !== 'string') return 'unknown'
  try {
    const spec: unknown = JSON.parse(compositionSpecJson)
    const category: unknown =
      typeof spec === 'object' && spec !== null
        ? Reflect.get(spec, 'sitegenCategory')
        : undefined
    return typeof category === 'string' ? category : 'unknown'
  } catch {
    return 'unknown'
  }
}

// OpenRouter answers bursts with 429 (Mercury provider error); a loop runs
// dozens of generations, so back off and retry instead of losing samples.
const RETRY_DELAYS_MS = [20_000, 60_000]

export const generateHomepage = async (
  brief: string,
  prompting: Prompting,
  options: { maxRetries?: number } = {},
): Promise<GenerateResult> => {
  const maxRetries = options.maxRetries ?? RETRY_DELAYS_MS.length
  let result = await generateOnce(brief, prompting)
  for (const delay of RETRY_DELAYS_MS.slice(0, maxRetries)) {
    if (result.ok || !result.error.includes('429')) return result
    await new Promise((r) => setTimeout(r, delay))
    result = await generateOnce(brief, prompting)
  }
  return result
}

const generateOnce = async (
  brief: string,
  prompting: Prompting,
): Promise<GenerateResult> => {
  const t0 = Date.now()
  let html = ''
  let category = 'unknown'
  let failure = ''
  try {
    const result = await runPlaygroundGeneration({
      sessionId: `adloop-${Date.now()}-${seq++}` as Id<'sessions'>,
      prompt: brief,
      promptStyle: 'art-director',
      categoryOverrides: prompting.categoryOverrides,
      sharedPromptOverrides: prompting.sharedPromptOverrides,
      fanout: prompting.fanout,
      appOrigin: 'http://localhost:3000',
      runBackgroundTasks: false,
      persistence: {
        completeGeneration: async (input) => {
          html = input.source ?? ''
          category = categoryOf(input.compositionSpecJson)
          return { previewVersion: 1 }
        },
        failGeneration: async (input) => {
          failure = input.message
        },
      },
    })
    if (result.status !== 'completed' || !html) {
      return {
        ok: false,
        error: failure || `status=${result.status}`,
        wallMs: Date.now() - t0,
      }
    }
    return { ok: true, html, category, wallMs: Date.now() - t0 }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      wallMs: Date.now() - t0,
    }
  }
}
