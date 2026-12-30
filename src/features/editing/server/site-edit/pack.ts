import type { Scope } from './scope.ts'
import {
  estimateTokens,
  siteSkeleton,
  type SiteGraph,
  type SiteUnit,
} from './units.ts'

/**
 * Budget-fitted context (port of pixel's `pack-context` / `fit_items`): the
 * model always gets the cheap skeleton (one signature line per unit) and the
 * FULL source only of scoped targets — P0 first, then P1 while the budget
 * lasts. Targets that do not fit stay as skeleton lines; the model can ask
 * for them by id. A site-wide scope larger than one budget is split into
 * batches that are edited independently (units never overlap).
 */

export const DEFAULT_TARGET_BUDGET_TOKENS = 5_000

export type PackedUnit = {
  unit: SiteUnit
  /** The copy shown to the model (first page that carries the unit). */
  source: string
  tier: 'P0' | 'P1' | 'P2'
  reasons: string[]
}

export type ContextPack = {
  skeleton: string
  units: PackedUnit[]
  /** Scoped targets left out by the budget (still listed in the skeleton). */
  elided: string[]
  tokens: number
}

/**
 * The source shown for a unit. A shared unit whose page copies differ (an
 * active-link highlight, a page-specific line) shows every distinct variant
 * with the pages carrying it, so edits can be addressed per variant.
 */
export const unitSourceForModel = (unit: SiteUnit) => {
  const variants = new Map<string, string[]>()
  for (const copy of unit.copies) {
    variants.set(copy.source, [
      ...(variants.get(copy.source) ?? []),
      copy.moduleKey,
    ])
  }
  if (variants.size <= 1) return unit.copies[0]?.source ?? ''
  return [...variants]
    .map(
      ([source, pages], index) =>
        `<!-- variant ${index + 1}: pages ${pages.join(', ')} (address as "${unit.id}@${pages.join(',')}") -->\n${source}`,
    )
    .join('\n')
}

export const packedUnit = (
  graph: SiteGraph,
  unitId: string,
  tier: PackedUnit['tier'],
  reasons: string[],
): PackedUnit | undefined => {
  const unit = graph.byId.get(unitId)
  return unit && unit.copies.length > 0
    ? { unit, source: unitSourceForModel(unit), tier, reasons }
    : undefined
}

const render = (skeleton: string, units: PackedUnit[]) =>
  [skeleton, ...units.map((item) => item.source)].join('\n')

/** One pack (non site-wide) or several batches (site-wide). */
export const packContext = (
  graph: SiteGraph,
  scope: Scope,
  budget = DEFAULT_TARGET_BUDGET_TOKENS,
): ContextPack[] => {
  const skeleton = siteSkeleton(graph)
  const candidates = scope.targets
    .filter((target) => target.tier !== 'P2')
    .map((target) =>
      packedUnit(graph, target.unitId, target.tier, target.reasons),
    )
    .filter((item): item is PackedUnit => item !== undefined)

  if (scope.wholeSite) {
    const batches: PackedUnit[][] = []
    let current: PackedUnit[] = []
    let used = 0
    for (const item of candidates) {
      const cost = estimateTokens(item.source)
      if (current.length > 0 && used + cost > budget) {
        batches.push(current)
        current = []
        used = 0
      }
      current.push(item)
      used += cost
    }
    if (current.length > 0) batches.push(current)
    return batches.map((units) => ({
      skeleton,
      units,
      elided: [],
      tokens: estimateTokens(render(skeleton, units)),
    }))
  }

  const units: PackedUnit[] = []
  const elided: string[] = []
  let used = 0
  for (const item of candidates) {
    const cost = estimateTokens(item.source)
    // P0 always ships in full; P1 only while it fits.
    if (item.tier === 'P0' || used + cost <= budget) {
      units.push(item)
      used += cost
    } else {
      elided.push(item.unit.id)
    }
  }
  return [
    {
      skeleton,
      units,
      elided,
      tokens: estimateTokens(render(skeleton, units)),
    },
  ]
}
