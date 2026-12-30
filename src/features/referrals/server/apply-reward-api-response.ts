import { createLogger } from '@/lib/logger'
import { timingSafeEqual } from '@/lib/timingSafeEqual'
import { applyReferralDiscountForUser } from '@/features/referrals/server/referral-discount'
import { alertWebhookFailure } from '@/features/billing/server/webhook-api-response'

const logger = createLogger('api.referrals.apply-reward')

/** Outcomes that are not a failure: nothing to apply, or already applied. */
const QUIET_REASONS = new Set([
  'not_unlocked',
  'no_active_subscription',
  'already_applied',
  'razorpay_already_refunded',
])
/** Failures a retry cannot fix: a human must apply the discount. */
const FINAL_FAILURE_REASONS = new Set(['whop_membership_has_promo'])

const json = (body: unknown, init?: ResponseInit) =>
  Response.json(body, {
    ...init,
    headers: { 'Cache-Control': 'no-store', ...init?.headers },
  })

/**
 * Server-to-server: Convex's `referrals.applyReferralReward` action calls this
 * when a referrer's reward unlocks, because the payment-provider keys live in
 * the web server. Authenticated by the billing webhook mutation secret that
 * both runtimes already share; never reachable from a browser session.
 */
export async function createApplyReferralRewardApiResponse(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
  apply: typeof applyReferralDiscountForUser = applyReferralDiscountForUser,
): Promise<Response> {
  const expected = env.BILLING_WEBHOOK_MUTATION_SECRET
  const provided =
    request.headers.get('x-billing-webhook-mutation-secret') ?? ''
  if (!expected || !provided || !timingSafeEqual(provided, expected)) {
    return json({ error: 'Not authorized.' }, { status: 403 })
  }

  let userId = ''
  let finalAttempt = false
  try {
    const body = (await request.json()) as {
      userId?: unknown
      finalAttempt?: unknown
    }
    userId = typeof body.userId === 'string' ? body.userId.trim() : ''
    finalAttempt = body.finalAttempt === true
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 })
  }
  if (!userId) return json({ error: 'userId is required.' }, { status: 400 })

  const result = await apply(env, userId)
  logger.info('referral reward application', {
    applied: result.applied,
    reason: result.reason,
  })
  if (
    !result.applied &&
    !QUIET_REASONS.has(result.reason) &&
    (finalAttempt || FINAL_FAILURE_REASONS.has(result.reason))
  ) {
    alertWebhookFailure(
      {
        provider: result.provider ?? 'whop',
        eventType: 'referral.reward',
        statusCode: 200,
        reason: `Referral reward not applied for ${userId} (${result.reason}). Apply the discount manually at the provider.`,
      },
      env,
    )
  }
  return json(result)
}
