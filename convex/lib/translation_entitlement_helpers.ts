import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { isSessionOwner, isUserAdmin } from './session/session_access_helpers'
import {
  areExportPaywallsDisabled,
  checkExportEntitlementReadOnly,
} from './session/session_export_helpers'

export type TranslationEntitlementCode =
  | 'ok'
  | 'auth_required'
  | 'not_found'
  | 'forbidden'
  | 'payment_required'

export type TranslationEntitlementResult = {
  allowed: boolean
  code: TranslationEntitlementCode
  message?: string
  /**
   * Present on editing checks. Lets a caller render a countdown without a
   * second round trip, and — more importantly — lets it distinguish "not
   * entitled" from "entitled for another 4 days", which look identical in a
   * bare boolean.
   */
  grace?: EditingGraceDescription
}

export type CheckTranslationEntitlementInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
}

/**
 * Keep editing available for one billing cycle after Pro expires. Projects
 * remain online indefinitely; this is only the warning window before we block
 * paid editing features. Provider cancellation webhooks record `canceledAt`
 * at the effective subscription end, with `updatedAt` retained as a legacy
 * fallback for pre-existing cancelled records.
 */
export const EDITING_ENTITLEMENT_GRACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * When a lapsed subscription's grace window ends. `canceledAt` is the effective
 * subscription end recorded by the provider's cancellation webhook; `updatedAt`
 * and `createdAt` are fallbacks for records written before that field existed.
 */
const graceExpiryOf = (subscription: {
  canceledAt?: number
  updatedAt?: number
  createdAt: number
}): number =>
  (subscription.canceledAt ??
    subscription.updatedAt ??
    subscription.createdAt) + EDITING_ENTITLEMENT_GRACE_PERIOD_MS

const isLapsed = (status: string): boolean =>
  status === 'cancelled' || status === 'past_due'

export type EditingGraceState = 'none' | 'in_grace' | 'expired' | 'pending'

export type EditingGraceDescription = {
  state: EditingGraceState
  /** Epoch ms at which editing stops. Absent when no lapsed subscription exists. */
  expiresAt?: number
  /**
   * Whole days left, rounded **up**, so the last partial day still reads as
   * "1 day left" rather than "0" while editing genuinely still works.
   */
  remainingDays?: number
  /** True only while the window is open. Exactly at expiry it is false. */
  editable: boolean
}

async function loadUserSubscriptions(
  ctx: Pick<QueryCtx, 'db'>,
  userId: string,
) {
  return ctx.db
    .query('subscriptions')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .take(20)
}

/**
 * Full grace state for the UI: when the window closes, how long is left, and
 * whether editing is still permitted right now.
 *
 * The customer keeps whichever lapsed subscription grants the *most* time, so
 * an old cancellation cannot cut short the window a newer one opened.
 *
 * A `pending` subscription (payment is being processed but hasn't settled)
 * is reported as `state: 'pending'` so the UI can show "payment is being
 * processed" instead of a misleading cancellation grace notice.
 */
export async function describeEditingGrace(
  ctx: Pick<QueryCtx, 'db'>,
  userId: string | undefined,
  now = Date.now(),
): Promise<EditingGraceDescription> {
  if (userId === undefined) return { state: 'none', editable: false }

  const subscriptions = await loadUserSubscriptions(ctx, userId)

  const pending = subscriptions.some(
    (subscription) => subscription.status === 'pending',
  )
  if (pending) return { state: 'pending', editable: false }

  const lapsed = subscriptions.filter((subscription) =>
    isLapsed(subscription.status),
  )
  if (lapsed.length === 0) return { state: 'none', editable: false }

  const expiresAt = Math.max(...lapsed.map(graceExpiryOf))
  const editable = now < expiresAt

  return {
    state: editable ? 'in_grace' : 'expired',
    expiresAt,
    remainingDays: editable ? Math.ceil((expiresAt - now) / MS_PER_DAY) : 0,
    editable,
  }
}

export async function hasEditingGracePeriod(
  ctx: Pick<QueryCtx, 'db'>,
  userId: string | undefined,
  now = Date.now(),
): Promise<boolean> {
  return (await describeEditingGrace(ctx, userId, now)).editable
}

/**
 * Ownership + Pro entitlement gate for the `/api/translate` HTTP endpoint.
 * Mirrors the export API's `assertCanMutateSession` + `checkExportEntitlementReadOnly`
 * contract but returns a structured result (no throw) so the HTTP handler can
 * map it to 401/403/402 without catching ConvexError.
 *
 * Bypasses (matching exports): `DISABLE_PAYWALL`, admin.
 */
export async function checkTranslationEntitlement(
  ctx: QueryCtx,
  args: CheckTranslationEntitlementInput,
): Promise<TranslationEntitlementResult> {
  const session = await ctx.db.get(args.sessionId)
  if (session === null || session.deletedAt !== undefined) {
    return { allowed: false, code: 'not_found', message: 'Session not found' }
  }

  // Paywall-disabled / admin bypass ownership + pro entirely,
  // mirroring `assertCanMutateSession` and `checkExportEntitlementReadOnly`.
  if (areExportPaywallsDisabled()) {
    return { allowed: true, code: 'ok' }
  }

  const isAdmin = await isUserAdmin(ctx)
  if (isAdmin) {
    return { allowed: true, code: 'ok' }
  }

  const identity = await ctx.auth.getUserIdentity()
  const isOwner = await isSessionOwner(ctx, session, args.anonymousOwnerSecret)
  if (!isOwner) {
    // An anonymous caller with no auth identity and no owner secret is not an
    // owner — treat as auth_required so the client prompts sign-in, matching
    // the siderail's SignInGate behaviour.
    return {
      allowed: false,
      code: identity === null ? 'auth_required' : 'forbidden',
      message:
        identity === null
          ? 'Sign in to translate this site.'
          : 'You do not own this session',
    }
  }

  const userId = identity?.tokenIdentifier ?? identity?.subject
  const entitlement = await checkExportEntitlementReadOnly(ctx, userId, isAdmin)

  if (entitlement.status === 'ready') {
    return { allowed: true, code: 'ok' }
  }

  return {
    allowed: false,
    code: 'payment_required',
    message:
      entitlement.message ??
      'Subscribe to Pro to translate sites into other languages.',
  }
}

/**
 * Mirrors translation ownership checks, but keeps expired subscribers in the
 * configured editing grace period. Export/deployment and translation retain
 * their normal paid entitlement; the grace applies to editing only.
 */
export async function checkEditingEntitlement(
  ctx: QueryCtx,
  args: CheckTranslationEntitlementInput,
  now = Date.now(),
): Promise<TranslationEntitlementResult> {
  const session = await ctx.db.get(args.sessionId)
  if (session === null || session.deletedAt !== undefined) {
    return { allowed: false, code: 'not_found', message: 'Session not found' }
  }

  if (areExportPaywallsDisabled()) {
    return { allowed: true, code: 'ok' }
  }

  const isAdmin = await isUserAdmin(ctx)
  if (isAdmin) return { allowed: true, code: 'ok' }

  const identity = await ctx.auth.getUserIdentity()
  const isOwner = await isSessionOwner(ctx, session, args.anonymousOwnerSecret)
  if (!isOwner) {
    return {
      allowed: false,
      code: identity === null ? 'auth_required' : 'forbidden',
      message:
        identity === null
          ? 'Sign in to edit this site.'
          : 'You do not own this session',
    }
  }

  const userId = identity?.tokenIdentifier ?? identity?.subject
  const entitlement = await checkExportEntitlementReadOnly(ctx, userId, isAdmin)
  const grace = await describeEditingGrace(ctx, userId, now)

  if (entitlement.status === 'ready') {
    // Paid again: the warning must clear immediately, so no grace is reported
    // even if a lapsed subscription row still exists from before the payment.
    return {
      allowed: true,
      code: 'ok',
      grace: { state: 'none', editable: true },
    }
  }

  if (grace.state === 'pending') {
    // Payment is being processed — not lapsed, not active. Show a processing
    // notice instead of a cancellation grace notice or a paywall.
    return {
      allowed: false,
      code: 'payment_required',
      grace,
      message:
        'Your payment is being processed. Editing will unlock once it settles.',
    }
  }

  if (grace.editable) return { allowed: true, code: 'ok', grace }

  return {
    allowed: false,
    code: 'payment_required',
    grace,
    message:
      entitlement.message ?? 'Subscribe to Pro to continue editing this site.',
  }
}
