import { internal } from '../../_generated/api'
import type { Doc } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { REFERRAL_HOLD_MS } from '../billing/pro_price_book'
import {
  computeRewardState,
  REFERRAL_DISCOUNT_PERCENT,
  REFERRAL_THRESHOLD,
} from './referral_helpers'
import {
  sendSharedNotification,
  referralRewardUnlockedEvent,
} from '../slack_notifications_shared'

export type ReferralQualificationResult = {
  /** The referrer whose reward state was touched. */
  referrerUserId: string
  /** True only on the transition from locked → unlocked (apply discount now). */
  justUnlocked: boolean
  /** Current count of qualified referrals for the referrer. */
  qualifiedCount: number
}

async function countQualifiedReferrals(
  ctx: MutationCtx,
  referrerUserId: string,
): Promise<number> {
  const qualified = await ctx.db
    .query('referrals')
    .withIndex('by_referrer_status', (index) =>
      index.eq('referrerUserId', referrerUserId).eq('status', 'qualified'),
    )
    .collect()
  return qualified.length
}

/**
 * Recompute and persist a referrer's reward state from their qualified count.
 * Unlock is permanent (monotonic): once unlocked it never reverts here.
 */
export async function refreshReferralReward(
  ctx: MutationCtx,
  referrerUserId: string,
): Promise<ReferralQualificationResult> {
  const qualifiedCount = await countQualifiedReferrals(ctx, referrerUserId)
  const existing = await ctx.db
    .query('referralRewards')
    .withIndex('by_userId', (index) => index.eq('userId', referrerUserId))
    .first()

  const { unlocked, justUnlocked } = computeRewardState(
    qualifiedCount,
    existing?.unlocked ?? false,
  )
  const now = Date.now()

  if (existing === null) {
    await ctx.db.insert('referralRewards', {
      userId: referrerUserId,
      unlocked,
      unlockedAt: unlocked ? now : undefined,
      qualifiedCount,
      discountPercent: REFERRAL_DISCOUNT_PERCENT,
      updatedAt: now,
    })
  } else {
    await ctx.db.patch(existing._id, {
      unlocked,
      unlockedAt: existing.unlockedAt ?? (unlocked ? now : undefined),
      qualifiedCount,
      discountPercent: existing.discountPercent || REFERRAL_DISCOUNT_PERCENT,
      updatedAt: now,
    })
  }

  // Best-effort Slack notification when a referrer's reward unlocks.
  if (justUnlocked) {
    try {
      const session = await ctx.db
        .query('sessions')
        .withIndex('by_userId', (index) => index.eq('userId', referrerUserId))
        .order('desc')
        .first()
      void sendSharedNotification(
        referralRewardUnlockedEvent({
          userId: referrerUserId,
          userName: session?.ownerName,
          userEmail: session?.ownerEmail,
          qualifiedCount,
          threshold: REFERRAL_THRESHOLD,
        }),
      ).catch(() => {})
    } catch {
      // Best-effort — never blocks the reward unlock.
    }
  }

  return { referrerUserId, justUnlocked, qualifiedCount }
}

/**
 * The hold is confirmed just before it ends (12 h early), so a referred user
 * who cancelled at period end still counts — they paid for the whole period —
 * while the check runs before that period can lapse.
 */
const HOLD_CONFIRM_LEAD_MS = 12 * 60 * 60 * 1000

/**
 * Start the referral hold for a referred user who just paid: record `paidAt`
 * and schedule `confirmReferralQualification` for the end of the price
 * book's hold. Idempotent: a hold already running (or settled) is untouched.
 */
export async function startReferralHold(
  ctx: MutationCtx,
  referral: Doc<'referrals'>,
  now: number = Date.now(),
): Promise<void> {
  if (referral.status !== 'pending' || referral.paidAt !== undefined) return
  await ctx.db.patch(referral._id, { paidAt: now, updatedAt: now })
  await ctx.scheduler.runAfter(
    Math.max(0, REFERRAL_HOLD_MS - HOLD_CONFIRM_LEAD_MS),
    internal.referrals.confirmReferralQualification,
    { referralId: referral._id },
  )
}

/**
 * Called when `payerUserId` becomes a paying customer. If they were referred,
 * start the referral's hold (or disqualify it, for disposable emails). The
 * referral counts toward the reward only when the hold confirms the referred
 * user is still subscribed (PRODUCT-SPEC "Referral reward"); a refund or
 * cancellation inside the hold means it does not count.
 *
 * Never unlocks synchronously any more, so it returns null; kept as the
 * caller-facing contract of `applyBillingWebhook`.
 */
export async function qualifyReferralOnPayment(
  ctx: MutationCtx,
  payerUserId: string,
): Promise<ReferralQualificationResult | null> {
  const referral = await ctx.db
    .query('referrals')
    .withIndex('by_referred', (index) =>
      index.eq('referredUserId', payerUserId),
    )
    .first()

  if (referral === null) return null
  // Already settled — nothing to do (idempotent on repeated webhooks).
  if (referral.status !== 'pending') return null

  // Disposable-email accounts never count toward the reward — otherwise a
  // referrer can mint burner signups to unlock their own referral rewards.
  if (referral.emailDisposable === true) {
    const now = Date.now()
    await ctx.db.patch(referral._id, {
      status: 'disqualified',
      updatedAt: now,
    })
    return null
  }

  await startReferralHold(ctx, referral)
  return null
}
