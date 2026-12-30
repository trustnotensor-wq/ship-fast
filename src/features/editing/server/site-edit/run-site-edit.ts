import { z } from 'zod'

import type { SitePageModule } from '@ship-fast/engine/site-model.js'
import { applyUnitEdits, type AppliedPage, type UnitEdit } from './apply.ts'
import {
  packContext,
  packedUnit,
  type ContextPack,
  type PackedUnit,
} from './pack.ts'
import { buildSiteEditMessages } from './prompt.ts'
import { resolveRecipe } from './recipes.ts'
import { scopeTask, type Scope } from './scope.ts'
import { buildSiteGraph, estimateTokens, type SiteGraph } from './units.ts'

/**
 * Site edit orchestration: scope -> deterministic recipe or model -> verified
 * unit edits. The model only ever sees the skeleton plus the scoped units and
 * returns unit edits; the engine applies them (apply.ts) and refuses anything
 * outside the enforcement manifest.
 */

export type SiteEditModel = (prompt: {
  system: string
  user: string
}) => Promise<string>

export type SiteEditRequest = {
  modules: readonly SitePageModule[]
  instruction: string
  activeRoute?: string
  selectionText?: string
  recentInstructions?: readonly string[]
  model: SiteEditModel
  /** Model calls allowed per batch (first call + follow-ups). */
  maxCallsPerBatch?: number
  budget?: number
}

export type SiteEditTrace = {
  scope: Scope
  mode: 'recipe' | 'model'
  recipe?: string
  modelCalls: number
  contextTokens: number
  batches: number
  feedback: string[]
}

export type SiteEditOutcome =
  | ({
      ok: true
      pages: AppliedPage[]
      unitIds: string[]
      edits: UnitEdit[]
    } & SiteEditTrace)
  | ({
      ok: false
      reason: 'declined' | 'rejected' | 'no_edits'
      message: string
      errors: string[]
    } & SiteEditTrace)

const editSchema = z.union([
  z.object({
    unit: z.string().min(1),
    find: z.string().min(1),
    replace: z.string(),
    all: z.boolean().optional(),
  }),
  z.object({ unit: z.string().min(1), html: z.string().min(1) }),
  z.object({ unit: z.string().min(1), insertAfter: z.string().min(1) }),
  z.object({ unit: z.string().min(1), insertBefore: z.string().min(1) }),
  z.object({ unit: z.string().min(1), remove: z.literal(true) }),
])

const responseSchema = z.object({
  edits: z.array(editSchema).max(60).nullish(),
  needUnits: z.array(z.string()).max(10).nullish(),
  decline: z.string().nullish(),
})

export type SiteEditResponse = z.infer<typeof responseSchema>

/** Parse the model's JSON (tolerates code fences and surrounding prose). */
export const parseSiteEditResponse = (
  text: string,
): { ok: true; value: SiteEditResponse } | { ok: false; error: string } => {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? text
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start < 0 || end <= start)
    return { ok: false, error: 'Response was not a JSON object.' }
  let raw: unknown
  try {
    raw = JSON.parse(fenced.slice(start, end + 1))
  } catch (error) {
    return {
      ok: false,
      error: `Response JSON did not parse: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  const parsed = responseSchema.safeParse(raw)
  return parsed.success
    ? { ok: true, value: parsed.data }
    : {
        ok: false,
        error: `Response JSON has the wrong shape: ${parsed.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; ')}`,
      }
}

const packedFor = (graph: SiteGraph, unitId: string): PackedUnit | undefined =>
  packedUnit(graph, unitId, 'P1', ['requested by the model'])

type BatchResult =
  | { kind: 'edits'; edits: UnitEdit[]; allowed: Set<string> }
  | { kind: 'declined'; message: string }
  | { kind: 'failed'; errors: string[] }

const runBatch = async (
  request: SiteEditRequest,
  graph: SiteGraph,
  pack: ContextPack,
  trace: SiteEditTrace,
  /** Units another batch of the same site-wide edit owns. */
  reserved: ReadonlySet<string>,
): Promise<BatchResult> => {
  const shown = [...pack.units]
  const siteWide = trace.scope.wholeSite
  const feedback: string[] = []
  const maxCalls = request.maxCallsPerBatch ?? 3
  let lastErrors: string[] = []
  for (let call = 0; call < maxCalls; call += 1) {
    const messages = buildSiteEditMessages({
      instruction: request.instruction,
      activeRoute: request.activeRoute,
      recentInstructions: request.recentInstructions,
      skeleton: pack.skeleton,
      units: shown,
      feedback,
    })
    trace.modelCalls += 1
    trace.contextTokens += estimateTokens(messages.system + messages.user)
    const text = await request.model(messages)
    const parsed = parseSiteEditResponse(text)
    if (!parsed.ok) {
      lastErrors = [parsed.error]
      feedback.push(`${parsed.error} Return only the JSON object.`)
      continue
    }
    // A find/replace that changes nothing is noise, not an error.
    const edits = (parsed.value.edits ?? []).filter(
      (edit) => !('find' in edit) || edit.find !== edit.replace,
    )
    const needUnits = parsed.value.needUnits ?? []
    const decline = parsed.value.decline ?? undefined
    const missing = needUnits.filter(
      (id) =>
        graph.byId.has(id) &&
        !reserved.has(id) &&
        !shown.some((item) => item.unit.id === id),
    )
    if (missing.length > 0 && edits.length === 0) {
      for (const id of missing) {
        const item = packedFor(graph, id)
        if (item) shown.push(item)
      }
      feedback.push(
        `Added the source of ${missing.join(', ')}. Now return the edits.`,
      )
      continue
    }
    if (edits.length === 0) {
      if (decline) return { kind: 'declined', message: decline }
      lastErrors = ['The model returned no edits.']
      feedback.push(
        'You returned no edits. Make the requested change with the edit forms above, or reply {"decline":"<reason>"} if it is impossible.',
      )
      continue
    }
    const allowed = new Set(shown.map((item) => item.unit.id))
    const dryRun = applyUnitEdits(request.modules, edits, allowed)
    if (dryRun.ok) return { kind: 'edits', edits, allowed }
    lastErrors = dryRun.errors
    // Site-wide requests are many independent unit edits: on the last
    // attempt, keep the ones that verify on their own rather than losing the
    // whole restyle to one unmatched find. Targeted edits stay all-or-nothing.
    if (siteWide && call === maxCalls - 1 && dryRun.failedEdits) {
      const failed = new Set(dryRun.failedEdits)
      const kept = edits.filter((_edit, index) => !failed.has(index))
      if (
        kept.length > 0 &&
        applyUnitEdits(request.modules, kept, allowed).ok
      ) {
        trace.feedback.push(
          `kept ${kept.length} of ${edits.length} site-wide edits`,
        )
        return { kind: 'edits', edits: kept, allowed }
      }
    }
    trace.feedback.push(...dryRun.errors)
    feedback.push(
      `Your previous edits were rejected:\n- ${dryRun.errors.slice(0, 8).join('\n- ')}\nFix exactly these problems and return the complete corrected JSON.`,
    )
  }
  return { kind: 'failed', errors: lastErrors }
}

export const runSiteEdit = async (
  request: SiteEditRequest,
): Promise<SiteEditOutcome> => {
  const graph = buildSiteGraph(request.modules)
  const scope = scopeTask(graph, {
    instruction: request.instruction,
    activeRoute: request.activeRoute,
    selectionText: request.selectionText,
  })
  const trace: SiteEditTrace = {
    scope,
    mode: 'recipe',
    modelCalls: 0,
    contextTokens: 0,
    batches: 0,
    feedback: [],
  }

  const recipe = resolveRecipe(graph, scope, request.instruction)
  if (recipe) {
    const allowed = new Set(
      recipe.edits.map((edit) => edit.unit.split('@')[0] ?? ''),
    )
    const applied = applyUnitEdits(request.modules, recipe.edits, allowed)
    if (applied.ok) {
      return { ...applied, edits: recipe.edits, ...trace, recipe: recipe.name }
    }
    trace.feedback.push(...applied.errors)
  }

  trace.mode = 'model'
  const packs = packContext(graph, scope, request.budget)
  trace.batches = packs.length
  const results = await Promise.all(
    packs.map((pack) => {
      // In a site-wide edit every unit belongs to exactly one batch; a batch
      // may not pull in (and race on) another batch's units.
      const own = new Set(pack.units.map((item) => item.unit.id))
      const reserved = new Set(
        packs
          .flatMap((other) => other.units.map((item) => item.unit.id))
          .filter((id) => !own.has(id)),
      )
      return runBatch(request, graph, pack, trace, reserved)
    }),
  )
  const accepted = results.filter(
    (result): result is Extract<BatchResult, { kind: 'edits' }> =>
      result.kind === 'edits',
  )
  if (accepted.length === 0) {
    const declined = results.find(
      (result): result is Extract<BatchResult, { kind: 'declined' }> =>
        result.kind === 'declined',
    )
    if (declined) {
      return {
        ok: false,
        reason: 'declined',
        message: declined.message,
        errors: [],
        ...trace,
      }
    }
    const errors = results.flatMap((result) =>
      result.kind === 'failed' ? result.errors : [],
    )
    return {
      ok: false,
      reason: errors.length > 0 ? 'rejected' : 'no_edits',
      message: 'The requested site edit could not be applied safely.',
      errors,
      ...trace,
    }
  }
  // Merge batch results one by one; a batch that conflicts with the ones
  // already merged is dropped (and reported) instead of sinking the rest.
  let edits: UnitEdit[] = []
  let allowed = new Set<string>()
  for (const result of accepted) {
    const nextEdits = [...edits, ...result.edits]
    const nextAllowed = new Set([...allowed, ...result.allowed])
    if (
      edits.length === 0 ||
      applyUnitEdits(request.modules, nextEdits, nextAllowed).ok
    ) {
      edits = nextEdits
      allowed = nextAllowed
    } else {
      trace.feedback.push(
        `dropped a batch of ${result.edits.length} edits that conflicted with another batch`,
      )
    }
  }
  const applied = applyUnitEdits(request.modules, edits, allowed)
  if (!applied.ok) {
    return {
      ok: false,
      reason: 'rejected',
      message: 'The requested site edit could not be applied safely.',
      errors: applied.errors,
      ...trace,
    }
  }
  return { ...applied, edits, ...trace }
}
