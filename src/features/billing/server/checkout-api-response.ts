import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createLogger } from '@/lib/logger'
import { checkRateLimit, checkoutStartHits } from '@/lib/rate-limit'
import {
  isGatewayConfigured,
  resolvePaymentCurrency,
  resolvePaymentGateway,
  resolveRequestCountry,
  type PaymentGateway,
} from '@/features/billing/server/payment-routing.js'
import {
  createWhopCheckoutConfiguration,
  whopRedirectUrl,
} from '@/features/billing/server/whop-checkout'
import {
  areCreditPacksEnabled,
  CREDIT_PACKS_DISABLED_CODE,
  CREDIT_PACKS_DISABLED_MESSAGE,
} from '@/features/billing/server/credit-packs-gate'

type CheckoutConvexClient = Pick<ConvexHttpClient, 'query' | 'setAuth'>

type CheckoutBody = {
  mode?: unknown
  tier?: unknown
  packId?: unknown
  gateway?: unknown
  countryCode?: unknown
  sessionId?: unknown
}

type CheckoutEnv = NodeJS.ProcessEnv
type WhopCheckoutContext = { userId: string; affiliateCode: string | null }
type BillingOverviewForCheckout = {
  userId?: string
  subscription?: { active?: boolean }
  generationQuota?: { canRenew?: boolean }
}

const logger = createLogger('api.checkout')

const creditPacks = {
  '3_credits': {
    razorpayAmountEnv: 'RAZORPAY_CREDITS_3_PAISE',
    credits: 3,
  },
  '10_credits': {
    razorpayAmountEnv: 'RAZORPAY_CREDITS_10_PAISE',
    credits: 10,
  },
} as const

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

function getBearerToken(request: Request): string | null {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || null
}

function normalizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /UNAUTHENTICATED|Unauthenticated|Unauthorized|No auth provider|auth/i.test(
    message,
  )
}

const fetchRazorpayCheckout = async (
  env: CheckoutEnv,
  body: CheckoutBody,
  userId: string,
  referralUnlocked: boolean,
) => {
  const mode = normalizeString(body.mode)
  const packId = normalizeString(body.packId) as keyof typeof creditPacks

  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return json(
      { error: 'Razorpay checkout is not configured.' },
      { status: 503 },
    )
  }

  const auth = btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)

  if (mode === 'subscription') {
    const planId = proPlanFor(
      env.RAZORPAY_PRO_PLAN_ID,
      env.RAZORPAY_PRO_REFERRAL_PLAN_ID,
      referralUnlocked,
    )
    if (!planId) {
      return json(
        { error: 'Razorpay subscription plan is not configured.' },
        { status: 503 },
      )
    }

    let response: Response
    try {
      response = await fetch('https://api.razorpay.com/v1/subscriptions', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plan_id: planId,
          total_count: 120,
          customer_notify: 1,
          notes: { userId, tier: 'pro' },
        }),
      })
    } catch {
      return json({ error: 'Razorpay subscription failed.' }, { status: 502 })
    }
    let data: {
      id?: string
      error?: { description?: string }
    }
    let parseFailed = false
    try {
      data = (await response.json()) as typeof data
    } catch {
      data = {}
      parseFailed = true
    }
    if (!response.ok) {
      // Never pass through Razorpay 401 as our own 401 — the frontend
      // interprets 401 as a Clerk session failure. Razorpay auth failures
      // are a server config issue, not a user auth issue.
      const status = response.status === 401 ? 502 : response.status
      return json(
        {
          error: `Razorpay: ${data.error?.description ?? 'subscription failed.'}`,
        },
        // Razorpay 401 means OUR API keys are bad, not that the user is
        // unauthenticated. Map it to 502 so the client doesn't confuse it
        // with a Clerk auth failure and show a "sign in" prompt.
        { status },
      )
    }
    if (parseFailed) {
      return json({ error: 'Razorpay subscription failed.' }, { status: 502 })
    }
    if (!data.id) {
      return json({ error: 'Razorpay subscription failed.' }, { status: 502 })
    }
    return json({
      provider: 'razorpay',
      keyId: env.RAZORPAY_KEY_ID,
      subscriptionId: data.id,
      planId,
    })
  }

  const pack = creditPacks[packId]
  const amount = pack
    ? Number.parseInt(env[pack.razorpayAmountEnv] ?? '0', 10)
    : 0
  if (!pack || !amount) {
    return json(
      { error: 'Invalid or unconfigured credit pack.' },
      { status: 400 },
    )
  }

  let response: Response
  try {
    response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency: 'INR',
        notes: { userId, packId, credits: pack.credits },
      }),
    })
  } catch {
    return json({ error: 'Razorpay order failed.' }, { status: 502 })
  }
  let data: {
    id?: string
    amount?: number
    currency?: string
    error?: { description?: string }
  }
  let parseFailed = false
  try {
    data = (await response.json()) as typeof data
  } catch {
    data = {}
    parseFailed = true
  }
  if (!response.ok) {
    const status = response.status === 401 ? 502 : response.status
    return json(
      { error: `Razorpay: ${data.error?.description ?? 'order failed.'}` },
      { status },
    )
  }
  if (parseFailed) {
    return json({ error: 'Razorpay order failed.' }, { status: 502 })
  }
  if (!data.id || data.amount === undefined) {
    return json({ error: 'Razorpay order failed.' }, { status: 502 })
  }
  return json({
    provider: 'razorpay',
    keyId: env.RAZORPAY_KEY_ID,
    orderId: data.id,
    amount: data.amount,
    currency: data.currency ?? 'INR',
  })
}

export async function createCheckoutApiResponse(
  request: Request,
  env: CheckoutEnv = process.env,
  clientOverride?: CheckoutConvexClient,
  gatewayOverride?: unknown,
): Promise<Response> {
  const token = getBearerToken(request)
  if (token === null) {
    return json({ error: 'Sign in before checkout.' }, { status: 401 })
  }

  let body: CheckoutBody = {}
  try {
    body = (await request.json()) as CheckoutBody
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const mode = normalizeString(body.mode)
  if (mode !== 'subscription' && mode !== 'credit_pack') {
    return json({ error: 'Invalid checkout mode.' }, { status: 400 })
  }

  logger.info('checkout initiated', { mode, tier: normalizeString(body.tier) })
  // One choke point ahead of every gateway dispatch, so a disabled pack can
  // never reach a provider and create an order we would have to refund.
  // Deliberately *not* also checked per-gateway: a second copy of this test is
  // a second thing that can drift out of agreement with the first.
  if (
    mode === 'credit_pack' &&
    !areCreditPacksEnabled({
      BILLING_CREDIT_PACKS_ENABLED: env.BILLING_CREDIT_PACKS_ENABLED,
    })
  ) {
    return json(
      {
        code: CREDIT_PACKS_DISABLED_CODE,
        error: CREDIT_PACKS_DISABLED_MESSAGE,
      },
      { status: 403 },
    )
  }
  const tier = normalizeString(body.tier)
  if (mode === 'subscription' && tier !== '' && tier !== 'pro') {
    return json({ error: 'Invalid subscription plan.' }, { status: 400 })
  }

  // The route alias (`/api/payments/razorpay/start`) is server-side and only
  // ever passes 'razorpay'. A client-sent `body.gateway` is ignored: the
  // server alone routes (see the routing step below).
  const routeGateway = normalizeString(gatewayOverride)
  if (routeGateway !== '' && routeGateway !== 'razorpay') {
    return json({ error: 'Invalid payment gateway.' }, { status: 400 })
  }

  const client = clientOverride ?? createRuntimeConvexHttpClient()
  client.setAuth(token)
  let overview: BillingOverviewForCheckout
  try {
    overview = (await client.query(
      api.billing.getBillingOverview,
      {},
    )) as BillingOverviewForCheckout
  } catch (error) {
    logger.error('convex_auth_error', {
      message: error instanceof Error ? error.message : String(error),
      tokenLength: token.length,
    })
    if (isAuthFailure(error)) {
      return json({ error: 'Sign in before checkout.' }, { status: 401 })
    }
    return json({ error: 'Unable to start checkout.' }, { status: 503 })
  }
  if (!overview || !overview.userId) {
    return json({ error: 'Sign in before checkout.' }, { status: 401 })
  }

  // Server-side twin of the pricing page's "already Pro" check: a buyer who
  // returns before the webhook lands (or double-clicks) must not open a
  // second paid subscription. Renewal stays allowed when the Pro quota is
  // used up (`canRenew`, the BillingPanel "Renew Pro" flow).
  if (
    mode === 'subscription' &&
    overview.subscription?.active === true &&
    overview.generationQuota?.canRenew !== true
  ) {
    return json(
      { code: 'ALREADY_PRO', error: 'Pro is already your current plan.' },
      { status: 409 },
    )
  }

  // Rate limit per authenticated user, not per IP. A per-IP ceiling on a
  // revenue path collides legitimate users behind NAT/CGNAT (offices, mobile
  // carriers) and trips on ordinary retry patterns (modal dismiss + retry,
  // trying multiple packs). 20 starts per 10 minutes is well above any real
  // human checkout flow while still bounding a runaway script. Anonymous
  // callers never reach here — they are 401'd above before any provider call.
  if (!checkRateLimit(overview.userId, checkoutStartHits, 20, 10 * 60 * 1000)) {
    return json(
      { error: 'Too many checkout requests. Please wait a few minutes.' },
      { status: 429 },
    )
  }

  // Routing: a Whop-affiliate-referred subscription goes to Whop whatever the
  // country, so the creator is credited; otherwise India → Razorpay and every
  // other (or unknown) country → Whop; credit packs always Razorpay. The
  // attribution is read before routing — reading it only inside the Whop path
  // sent every referred Indian buyer to Razorpay, where no creator is paid.
  let whopContext: WhopCheckoutContext | null = null
  if (mode === 'subscription') {
    try {
      whopContext = await client.query(api.whop.getMyWhopCheckoutContext, {})
    } catch (error) {
      if (isAuthFailure(error)) {
        return json({ error: 'Sign in before checkout.' }, { status: 401 })
      }
      return json({ error: 'Unable to start checkout.' }, { status: 503 })
    }
  }
  const gateway: PaymentGateway = resolvePaymentGateway(
    await resolveRequestCountry(request),
    mode,
    whopContext?.affiliateCode != null,
  )
  logger.info('checkout routed', {
    gateway,
    affiliateReferred: whopContext?.affiliateCode != null,
  })

  if (!isGatewayConfigured(gateway, env)) {
    return json(
      {
        error: `${gateway} checkout is not configured.`,
        gateway,
        currency: resolvePaymentCurrency(gateway),
      },
      { status: 503 },
    )
  }

  // Resolve the lifetime referral reward for unlocked referrers starting a new
  // subscription, on either provider. Best-effort: a lookup failure must not
  // block checkout (the reward is then applied after activation instead).
  let referralUnlocked = false
  const secret = env.BILLING_WEBHOOK_MUTATION_SECRET
  if (mode === 'subscription' && secret) {
    try {
      const eligibility = (await client.query(
        api.referrals.isDiscountUnlockedForUser,
        { secret, userId: overview.userId },
      )) as { unlocked?: boolean }
      referralUnlocked = Boolean(eligibility?.unlocked)
    } catch {
      referralUnlocked = false
    }
  }

  if (gateway === 'whop') {
    if (whopContext === null) {
      return json(
        { error: 'Credit packs are not sold through Whop.' },
        { status: 400 },
      )
    }
    return await startWhopCheckout(request, env, whopContext, referralUnlocked)
  }

  return await fetchRazorpayCheckout(
    env,
    body,
    overview.userId,
    referralUnlocked,
  )
}

/**
 * The plan a new Pro subscription starts on: the referral plan (the price
 * book's discounted price) for an unlocked referrer when it is configured,
 * otherwise the full-price plan. A missing referral plan never blocks
 * checkout; the reward is then applied after activation.
 */
function proPlanFor(
  fullPlanId: string | undefined,
  referralPlanId: string | undefined,
  referralUnlocked: boolean,
): string | undefined {
  const referral = referralPlanId?.trim()
  if (referralUnlocked && referral) return referral
  if (referralUnlocked) {
    logger.warn('referral plan not configured; full price at checkout', {})
  }
  return fullPlanId?.trim() || undefined
}

/**
 * Whop Pro checkout. Sign-in is already enforced by the caller. The Convex
 * user id becomes `metadata.shipfastUserId`, and a first-touch Whop affiliate
 * code is handed to Whop so it credits the creator.
 */
async function startWhopCheckout(
  request: Request,
  env: CheckoutEnv,
  context: WhopCheckoutContext,
  referralUnlocked: boolean,
): Promise<Response> {
  const planId = proPlanFor(
    env.WHOP_PRO_PLAN_ID,
    env.WHOP_PRO_REFERRAL_PLAN_ID,
    referralUnlocked,
  )
  if (!planId) {
    return json({ error: 'Whop checkout is not configured.' }, { status: 503 })
  }

  const result = await createWhopCheckoutConfiguration(env, {
    planId,
    userId: context.userId,
    redirectUrl: whopRedirectUrl(request),
    affiliateCode: context.affiliateCode,
  })
  if (!result.ok) {
    logger.error('whop checkout configuration failed', {
      status: result.status,
    })
    return json({ error: result.error }, { status: result.status })
  }

  if (result.affiliateCodeDropped) {
    // Whop rejected the creator code (not a Whop username); the sale goes
    // through but no creator is credited.
    logger.warn('whop affiliate code rejected; checkout without creator', {
      checkoutId: result.checkoutId,
      affiliateCode: context.affiliateCode,
    })
  }
  logger.info('whop checkout created', {
    checkoutId: result.checkoutId,
    hasAffiliateCode:
      context.affiliateCode !== null && !result.affiliateCodeDropped,
  })
  return json({
    provider: 'whop',
    url: result.purchaseUrl,
    purchaseUrl: result.purchaseUrl,
    checkoutId: result.checkoutId,
  })
}
