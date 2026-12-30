import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import {
  type CheckTranslationEntitlementInput,
  type TranslationEntitlementCode,
  checkEditingEntitlement,
} from './translation_entitlement_helpers'

/** Free tier: AI refinements each generated site carries (spec "AI refinements"). */
export const FREE_REFINEMENTS_PER_SITE = 1

/**
 * Bounds the per-site read. Any site past this many refinement reservations is
 * far past the free allowance, so clamping the count here is safe.
 */
const REFINEMENT_SCAN_LIMIT = 50

export type AiRefinementEntitlementCode =
  | TranslationEntitlementCode
  | 'refinement_allowance_exhausted'

export type AiRefinementEntitlementResult = {
  allowed: boolean
  code: AiRefinementEntitlementCode
  message?: string
}

export type RefinementAllowance =
  | { unlimited: true }
  | { unlimited: false; limit: number; remaining: number }

/**
 * A reservation uses up a site's refinement unless it settled as failed: an
 * in-flight one counts (so two parallel requests cannot both take the last
 * refinement), a failed one is given back. Rows settled before `succeeded`
 * was recorded count as used.
 */
const usesRefinement = (reservation: Doc<'aiEditReservations'>): boolean =>
  !(reservation.status === 'settled' && reservation.succeeded === false)

export async function countRefinementsUsedOnSite(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
): Promise<number> {
  const reservations = await ctx.db
    .query('aiEditReservations')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
    .take(REFINEMENT_SCAN_LIMIT)
  return reservations.filter(usesRefinement).length
}

/**
 * Who may run an AI refinement (Edit-with-AI prompt or suggested refinement)
 * on a generated site.
 *
 * - Pro (or its editing grace), admin, paywalls disabled: unlimited. The
 *   global model-call backstop, rate limits and the inline-edit budget
 *   reservation still apply.
 * - Any other owner — anonymous (owner-secret header) or signed-in free:
 *   one refinement per generated site. When it is used up the verdict is
 *   `refinement_allowance_exhausted`, the client's cue for the upgrade
 *   prompt. Signing in never takes this away.
 * - Not the owner / not found: unchanged (`auth_required`, `forbidden`,
 *   `not_found`).
 *
 * Refinements do not consume generation quota. The authoritative check runs
 * inside `reserveInlineEditBudget`, in the same transaction that writes the
 * reservation spending the refinement.
 */
export async function checkAiRefinementEntitlement(
  ctx: QueryCtx,
  args: CheckTranslationEntitlementInput,
  now = Date.now(),
): Promise<AiRefinementEntitlementResult> {
  const editing = await checkEditingEntitlement(ctx, args, now)
  if (editing.allowed) return editing
  if (editing.code !== 'payment_required') return editing

  const used = await countRefinementsUsedOnSite(ctx, args.sessionId)
  if (used >= FREE_REFINEMENTS_PER_SITE) {
    return {
      allowed: false,
      code: 'refinement_allowance_exhausted',
      message:
        'This site has used its free AI refinement. Upgrade to Pro for unlimited refinements.',
    }
  }
  return { allowed: true, code: 'ok' }
}

/**
 * The site's refinement state for the owner's UI, or `null` when the caller
 * may not refine it at all.
 */
export async function describeRefinementAllowance(
  ctx: QueryCtx,
  args: CheckTranslationEntitlementInput,
  now = Date.now(),
): Promise<RefinementAllowance | null> {
  const editing = await checkEditingEntitlement(ctx, args, now)
  if (editing.allowed) return { unlimited: true }
  if (editing.code !== 'payment_required') return null
  const used = await countRefinementsUsedOnSite(ctx, args.sessionId)
  return {
    unlimited: false,
    limit: FREE_REFINEMENTS_PER_SITE,
    remaining: Math.max(0, FREE_REFINEMENTS_PER_SITE - used),
  }
}
