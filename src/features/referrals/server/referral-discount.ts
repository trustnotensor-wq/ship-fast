import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { WHOP_DEFAULT_API_BASE_URL } from '@/features/billing/server/whop-checkout'
import { PRO_PRICE_BOOK } from '../../../../convex/lib/billing/pro_price_book'

type ReferralDiscountEnv = NodeJS.ProcessEnv
type DiscountConvexClient = Pick<ConvexHttpClient, 'query' | 'mutation'>

const REFERRAL_DISCOUNT_PERCENT = PRO_PRICE_BOOK.referral.discountPercent
/** Stable id we reuse so we never pile up duplicate Stripe coupons. */
const STRIPE_REFERRAL_COUPON_ID = `shipfast_ref_${REFERRAL_DISCOUNT_PERCENT}_forever`

function formBody(entries: Record<string, string>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(entries)) {
    if (value) params.set(key, value)
  }
  return params
}

async function stripeRequest(
  env: ReferralDiscountEnv,
  path: string,
  body: URLSearchParams,
) {
  return await fetch(`https://api.stripe.com/v1${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  })
}

async function razorpayRequest(
  env: ReferralDiscountEnv,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: URLSearchParams | string,
  contentType = 'application/x-www-form-urlencoded',
) {
  const auth = Buffer.from(
    `${env.RAZORPAY_KEY_ID ?? ''}:${env.RAZORPAY_KEY_SECRET ?? ''}`,
  ).toString('base64')
  return await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': contentType,
    },
    body,
    signal: AbortSignal.timeout(8_000),
  })
}

/**
 * Resolve the Stripe coupon id for the lifetime referral discount.
 * Prefers an explicit env override; otherwise lazily creates a single reusable
 * price-book-percent `duration: forever` coupon and reuses it on subsequent calls.
 */
export async function ensureStripeReferralCoupon(
  env: ReferralDiscountEnv,
): Promise<string | null> {
  if (!env.STRIPE_SECRET_KEY) return null
  const override = (env.STRIPE_REFERRAL_COUPON_ID ?? '').trim()
  if (override) return override

  const response = await stripeRequest(
    env,
    '/coupons',
    formBody({
      id: STRIPE_REFERRAL_COUPON_ID,
      percent_off: String(REFERRAL_DISCOUNT_PERCENT),
      duration: 'forever',
      name: `Referral reward — ${REFERRAL_DISCOUNT_PERCENT}% for life`,
    }),
  )
  if (response.ok) return STRIPE_REFERRAL_COUPON_ID

  // Already created on a previous run → reuse it.
  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string }
  }
  if (data.error?.code === 'resource_already_exists') {
    return STRIPE_REFERRAL_COUPON_ID
  }
  return null
}

/** Attach the lifetime coupon to an existing Stripe subscription. */
export async function applyStripeReferralDiscountToSubscription(
  env: ReferralDiscountEnv,
  subscriptionId: string,
  couponId: string,
): Promise<boolean> {
  const response = await stripeRequest(
    env,
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    formBody({ 'discounts[0][coupon]': couponId }),
  )
  return response.ok
}

type RazorpayPayment = {
  id: string
  amount: number
  status: string
  amount_refunded?: number
}

type RazorpaySubscription = {
  id?: string
  plan_id?: string
  payment_method?: string
  status?: string
}

/**
 * The subscription's most recent captured payment. Razorpay has no
 * `/subscriptions/{id}/payments` route (404, verified 2026-11-05 on the test
 * account); its invoices carry the payment id, so read the latest invoice and
 * then the payment. Returns null when nothing is captured or a call fails.
 */
async function fetchLatestRazorpayPayment(
  env: ReferralDiscountEnv,
  subscriptionId: string,
): Promise<RazorpayPayment | null> {
  const invoices = await razorpayRequest(
    env,
    'GET',
    `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=1`,
  )
  if (!invoices.ok) return null
  const data = (await invoices.json().catch(() => ({ items: [] }))) as {
    items?: Array<{ payment_id?: string | null }>
  }
  const paymentId = data.items?.[0]?.payment_id
  if (!paymentId) return null
  const response = await razorpayRequest(
    env,
    'GET',
    `/payments/${encodeURIComponent(paymentId)}`,
  )
  if (!response.ok) return null
  const payment = (await response
    .json()
    .catch(() => null)) as RazorpayPayment | null
  return payment?.status === 'captured' ? payment : null
}

/** Refund notes mark our own referral rebates so webhooks can tell them apart. */
export const REFERRAL_REBATE_NOTE_KIND = 'referral_rebate'

/**
 * Refund the price book's referral percent of one captured Razorpay payment,
 * exactly once per payment: the payment is claimed in Convex first (two
 * webhooks arrive together), and the claim is released if Razorpay rejects
 * the refund so the next billing event retries it.
 */
async function refundRazorpayReferralDiscount(
  env: ReferralDiscountEnv,
  client: DiscountConvexClient,
  secret: string,
  userId: string,
  payment: RazorpayPayment,
): Promise<'refunded' | 'already_refunded' | 'failed'> {
  const refundAmount = Math.floor(
    (payment.amount * REFERRAL_DISCOUNT_PERCENT) / 100,
  )
  if ((payment.amount_refunded ?? 0) >= refundAmount) return 'already_refunded'

  const claim = (await client.mutation(api.referrals.claimReferralRebate, {
    secret,
    paymentId: payment.id,
  })) as { claimed: boolean }
  if (!claim.claimed) return 'already_refunded'

  const response = await razorpayRequest(
    env,
    'POST',
    `/payments/${encodeURIComponent(payment.id)}/refund`,
    formBody({
      amount: String(refundAmount),
      'notes[kind]': REFERRAL_REBATE_NOTE_KIND,
      'notes[userId]': userId,
    }),
  ).catch(() => null)
  if (response?.ok) return 'refunded'
  await client
    .mutation(api.referrals.releaseReferralRebate, {
      secret,
      paymentId: payment.id,
    })
    .catch(() => null)
  return 'failed'
}

/**
 * Razorpay can change the plan only of a CARD subscription: one authorised
 * by UPI or e-mandate is immutable (Razorpay "Update a Subscription": "You
 * cannot update a Subscription authorised via UPI mode or Emandate"). A card
 * subscription moves to the referral plan at the end of the current cycle.
 */
async function switchRazorpayToReferralPlan(
  env: ReferralDiscountEnv,
  subscriptionId: string,
  referralPlanId: string,
): Promise<'switched' | 'immutable' | 'failed'> {
  const current = await razorpayRequest(
    env,
    'GET',
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
  )
  if (!current.ok) return 'failed'
  const sub = (await current.json().catch(() => ({}))) as RazorpaySubscription
  if (sub.plan_id === referralPlanId) return 'switched'
  if (sub.payment_method !== 'card') return 'immutable'
  const response = await razorpayRequest(
    env,
    'PATCH',
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    JSON.stringify({
      plan_id: referralPlanId,
      schedule_change_at: 'cycle_end',
    }),
    'application/json',
  )
  return response.ok ? 'switched' : 'failed'
}

function whopBase(env: ReferralDiscountEnv): string {
  return (env.WHOP_API_BASE_URL?.trim() || WHOP_DEFAULT_API_BASE_URL).replace(
    /\/+$/,
    '',
  )
}

async function whopRequest(
  env: ReferralDiscountEnv,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const response = await fetch(`${whopBase(env)}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.WHOP_API_KEY ?? ''}`,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(8_000),
  })
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >
  return { ok: response.ok, status: response.status, data }
}

/** Unguessable, single-use promo code (Whop stores it lower case). */
function referralPromoCode(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return `ref${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Whop: give an existing Pro membership the lifetime referral discount by
 * creating a single-use, product-scoped promo (the price book's percent,
 * `promo_duration_months` 1200 — effectively forever) and applying it to the
 * membership. Proven on the staging sandbox (2026-11-04): ₹999 → ₹499.50 on
 * renewal at the then-50% reward. A Whop membership holds exactly ONE promo and it can never be
 * removed or replaced, which is why the reward is permanent by design.
 */
async function applyWhopReferralPromo(
  env: ReferralDiscountEnv,
  membershipId: string,
): Promise<{ ok: true; promoId: string } | { ok: false; reason: string }> {
  if (!env.WHOP_API_KEY || !env.WHOP_COMPANY_ID || !env.WHOP_PRO_PRODUCT_ID)
    return { ok: false, reason: 'whop_not_configured' }

  const membership = await whopRequest(
    env,
    'GET',
    `/memberships/${encodeURIComponent(membershipId)}`,
  )
  if (!membership.ok) return { ok: false, reason: 'whop_membership_unreadable' }
  const existingPromo = membership.data.promo_code_id
  if (typeof existingPromo === 'string' && existingPromo) {
    // Some promo is already on the membership and Whop allows only one.
    return { ok: false, reason: 'whop_membership_has_promo' }
  }

  const created = await whopRequest(env, 'POST', '/promo_codes', {
    company_id: env.WHOP_COMPANY_ID,
    product_id: env.WHOP_PRO_PRODUCT_ID,
    code: referralPromoCode(),
    amount_off: REFERRAL_DISCOUNT_PERCENT,
    promo_type: 'percentage',
    base_currency: PRO_PRICE_BOOK.currency,
    duration: 'forever',
    promo_duration_months: 1200,
    existing_memberships_only: false,
    new_users_only: false,
    one_per_customer: true,
    unlimited_stock: false,
    stock: 1,
  })
  const promoId = created.data.id
  const promoCode = created.data.code
  if (
    !created.ok ||
    typeof promoId !== 'string' ||
    typeof promoCode !== 'string'
  )
    return { ok: false, reason: 'whop_promo_create_failed' }

  const applied = await whopRequest(
    env,
    'POST',
    `/memberships/${encodeURIComponent(membershipId)}/apply_promo_code`,
    { promo_code: promoCode },
  )
  if (!applied.ok) {
    await whopRequest(
      env,
      'DELETE',
      `/promo_codes/${encodeURIComponent(promoId)}`,
    ).catch(() => null)
    return { ok: false, reason: 'whop_promo_apply_failed' }
  }
  return { ok: true, promoId }
}

/**
 * Best-effort: if `userId` has unlocked the referral reward and has an active
 * subscription that does not have the discount yet, give it the price book's
 * discount at the provider and record it. NEVER throws — discount
 * application must not break payment processing; failures are returned for
 * logging and retried on the next billing event or scheduled retry.
 *
 * One rule (the price book), one mechanism per provider capability:
 * - Already on a referral plan (an unlocked user who subscribed at the
 *   discounted price): recorded as applied, nothing to change.
 * - Whop: single-use forever promo applied to the membership.
 * - Razorpay card subscription: switches to the referral plan at cycle end.
 * - Razorpay UPI / e-mandate subscription: Razorpay forbids plan changes, so
 *   each captured payment is refunded by the discount (repeats every cycle;
 *   never marked applied).
 * - Stripe: lifetime coupon on the subscription (Stripe has no checkout path
 *   today; kept for existing subscriptions).
 */
export type ReferralDiscountResult = {
  applied: boolean
  reason: string
  /** The provider of the subscription the discount targeted, once known. */
  provider?: 'stripe' | 'razorpay' | 'whop'
}

export async function applyReferralDiscountForUser(
  env: ReferralDiscountEnv,
  userId: string,
  clientOverride?: DiscountConvexClient,
): Promise<ReferralDiscountResult> {
  const target: { provider?: ReferralDiscountResult['provider'] } = {}
  const result = await applyReferralDiscount(
    env,
    userId,
    target,
    clientOverride,
  )
  return target.provider ? { ...result, provider: target.provider } : result
}

async function applyReferralDiscount(
  env: ReferralDiscountEnv,
  userId: string,
  target: { provider?: ReferralDiscountResult['provider'] },
  clientOverride?: DiscountConvexClient,
): Promise<{ applied: boolean; reason: string }> {
  const secret = env.BILLING_WEBHOOK_MUTATION_SECRET
  if (!secret) return { applied: false, reason: 'not_configured' }

  try {
    const client = clientOverride ?? createRuntimeConvexHttpClient()
    const context = (await client.query(
      api.referrals.getDiscountApplicationContext,
      { secret, userId },
    )) as {
      unlocked: boolean
      discountApplied: boolean
      subscription: {
        provider: 'stripe' | 'razorpay' | 'whop'
        providerSubscriptionId: string | null
        planId: string | null
      } | null
    }

    if (!context.unlocked) return { applied: false, reason: 'not_unlocked' }
    const subscription = context.subscription
    if (subscription === null || !subscription.providerSubscriptionId)
      return { applied: false, reason: 'no_active_subscription' }
    const subscriptionId = subscription.providerSubscriptionId
    target.provider = subscription.provider
    if (context.discountApplied)
      return { applied: false, reason: 'already_applied' }

    const markApplied = async (providerDiscountId: string) => {
      await client.mutation(api.referrals.markReferralDiscountApplied, {
        secret,
        userId,
        provider: subscription.provider,
        providerDiscountId,
        subscriptionId,
      })
    }

    const referralPlanId = (
      subscription.provider === 'whop'
        ? env.WHOP_PRO_REFERRAL_PLAN_ID
        : subscription.provider === 'razorpay'
          ? env.RAZORPAY_PRO_REFERRAL_PLAN_ID
          : undefined
    )?.trim()
    if (referralPlanId && subscription.planId === referralPlanId) {
      await markApplied(referralPlanId)
      return { applied: true, reason: 'referral_plan' }
    }

    if (subscription.provider === 'whop') {
      const result = await applyWhopReferralPromo(env, subscriptionId)
      if (!result.ok) return { applied: false, reason: result.reason }
      await markApplied(result.promoId)
      return { applied: true, reason: 'whop_promo_applied' }
    }

    if (subscription.provider === 'stripe') {
      const couponId = await ensureStripeReferralCoupon(env)
      if (!couponId) return { applied: false, reason: 'coupon_unavailable' }
      const ok = await applyStripeReferralDiscountToSubscription(
        env,
        subscriptionId,
        couponId,
      )
      if (!ok) return { applied: false, reason: 'provider_rejected' }
      await markApplied(couponId)
      return { applied: true, reason: 'ok' }
    }

    // ── Razorpay ──────────────────────────────────────────────────────────
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET)
      return { applied: false, reason: 'razorpay_not_configured' }

    if (referralPlanId) {
      const switched = await switchRazorpayToReferralPlan(
        env,
        subscriptionId,
        referralPlanId,
      )
      if (switched === 'switched') {
        await markApplied(referralPlanId)
        return { applied: true, reason: 'razorpay_plan_switched' }
      }
      if (switched === 'failed')
        return { applied: false, reason: 'razorpay_plan_switch_failed' }
      // 'immutable' (UPI / e-mandate): fall through to the per-cycle refund.
    }

    const payment = await fetchLatestRazorpayPayment(env, subscriptionId)
    if (payment === null)
      return { applied: false, reason: 'no_captured_payment' }
    const refund = await refundRazorpayReferralDiscount(
      env,
      client,
      secret,
      userId,
      payment,
    )
    if (refund === 'refunded')
      return { applied: true, reason: 'razorpay_refund_issued' }
    return {
      applied: false,
      reason:
        refund === 'failed'
          ? 'razorpay_refund_failed'
          : 'razorpay_already_refunded',
    }
  } catch (error) {
    return {
      applied: false,
      reason: error instanceof Error ? error.message : 'unknown_error',
    }
  }
}
