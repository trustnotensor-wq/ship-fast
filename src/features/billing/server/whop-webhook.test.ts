import { createHmac } from 'node:crypto'

import { getFunctionName } from 'convex/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  isStaleSubscriptionEvent,
  isStaleWhopReactivation,
} from '../../../../convex/billing'
import { createWebhookApiResponse } from './webhook-api-response'
import {
  decideWhopWebhook,
  normalizeWhopMembershipStatus,
  verifyWhopSignature,
  whopPeriodEndMillis,
} from './whop-webhook'

type WebhookClient = NonNullable<Parameters<typeof createWebhookApiResponse>[3]>

const SECRET = 'ws_test_secret_value'
const ENV = {
  WHOP_WEBHOOK_SECRET: SECRET,
  WHOP_COMPANY_ID: 'biz_shipfast',
  WHOP_PRO_PRODUCT_ID: 'prod_pro',
  WHOP_PRO_PLAN_ID: 'plan_pro',
  BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret',
}
const USER_ID = 'https://clerk.example|user_123'
const PERIOD_END_SECONDS = 1_800_000_000

/** Independent reference signer (node:crypto), not the code under test. */
function sign(id: string, timestamp: string, body: string, secret = SECRET) {
  return createHmac('sha256', secret)
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64')
}

function membership(overrides: Record<string, unknown> = {}) {
  return {
    id: 'mem_1',
    user_id: 'user_whop_1',
    product_id: 'prod_pro',
    variant_id: 'plan_pro',
    status: 'active',
    current_period_end: PERIOD_END_SECONDS,
    cancel_at_period_end: false,
    metadata: { shipfastUserId: USER_ID },
    ...overrides,
  }
}

function envelope(
  type: string,
  data: Record<string, unknown>,
  extra: Record<string, unknown> = {},
) {
  return {
    id: 'evt_1',
    type,
    api_version: 'v1',
    api_version_date: '2026-10-29-8',
    timestamp: '2026-11-02T00:00:00Z',
    account_id: 'biz_shipfast',
    data,
    ...extra,
  }
}

function signedRequest(
  event: unknown,
  options: {
    id?: string
    timestamp?: number
    signature?: string
  } = {},
): Request {
  const body = JSON.stringify(event)
  const id = options.id ?? 'msg_1'
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000))
  return new Request('https://ship-fast.ai/api/payments/whop/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature':
        options.signature ?? `v1,${sign(id, timestamp, body)}`,
    },
    body,
  })
}

function fakeConvex(
  onApplied: (args: Record<string, unknown>) => void = () => {},
) {
  const seen = new Set<string>()
  const applied: Array<Record<string, unknown>> = []
  const client = {
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0])
      if (name !== 'billing:applyBillingWebhook') {
        throw new Error(`unexpected mutation ${name}`)
      }
      applied.push(args)
      const key = `${String(args.provider)}:${String(args.idempotencyKey)}`
      if (seen.has(key)) return { processed: false, duplicate: true }
      seen.add(key)
      onApplied(args)
      return { processed: true, duplicate: false, referralUnlock: null }
    },
    query: async () => null,
  }
  return { client: client as unknown as WebhookClient, applied }
}

function payment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay_1',
    membership_id: 'mem_1',
    product_id: 'prod_pro',
    variant_id: 'plan_pro',
    status: 'paid',
    user: { id: 'user_whop_1' },
    metadata: { shipfastUserId: USER_ID },
    ...overrides,
  }
}

/** Fake Convex that also keeps the latest subscription state per membership. */
function statefulConvex() {
  const subscriptions = new Map<string, Record<string, unknown>>()
  const convex = fakeConvex((args) => {
    const subscription = args.subscription as
      | Record<string, unknown>
      | undefined
    if (subscription !== undefined) {
      subscriptions.set(
        String(subscription.providerSubscriptionId),
        subscription,
      )
    }
  })
  return { ...convex, subscriptions }
}

async function send(
  request: Request,
  convex: {
    client: WebhookClient
    applied: Array<Record<string, unknown>>
  } = fakeConvex(),
  env: Record<string, string> = ENV,
) {
  const applyDiscount = vi.fn(async () => ({
    applied: false,
    reason: 'test',
  }))
  const response = await createWebhookApiResponse(
    request,
    'whop',
    env,
    convex.client,
    applyDiscount,
  )
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    applied: convex.applied,
    applyDiscount,
  }
}

beforeEach(() => {
  // No test may reach a real network endpoint (Whop, Slack, Convex).
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('network disabled in tests')
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('verifyWhopSignature', () => {
  const body = '{"type":"membership.activated"}'
  const now = 1_762_000_000

  it('accepts a Standard Webhooks v1 signature', async () => {
    const result = await verifyWhopSignature({
      rawBody: body,
      webhookId: 'msg_1',
      webhookTimestamp: String(now),
      webhookSignature: `v1,${sign('msg_1', String(now), body)}`,
      secret: SECRET,
      nowSeconds: now,
    })
    expect(result).toEqual({ valid: true })
  })

  it('accepts any of several space-separated signatures (rotation)', async () => {
    const result = await verifyWhopSignature({
      rawBody: body,
      webhookId: 'msg_1',
      webhookTimestamp: String(now),
      webhookSignature: `v1,${sign('msg_1', String(now), body, 'ws_old')} v1,${sign('msg_1', String(now), body)}`,
      secret: SECRET,
      nowSeconds: now,
    })
    expect(result.valid).toBe(true)
  })

  it('rejects a signature made with another secret or a tampered body', async () => {
    const wrongSecret = await verifyWhopSignature({
      rawBody: body,
      webhookId: 'msg_1',
      webhookTimestamp: String(now),
      webhookSignature: `v1,${sign('msg_1', String(now), body, 'ws_other')}`,
      secret: SECRET,
      nowSeconds: now,
    })
    const tampered = await verifyWhopSignature({
      rawBody: `${body} `,
      webhookId: 'msg_1',
      webhookTimestamp: String(now),
      webhookSignature: `v1,${sign('msg_1', String(now), body)}`,
      secret: SECRET,
      nowSeconds: now,
    })
    expect(wrongSecret).toEqual({ valid: false, reason: 'mismatch' })
    expect(tampered).toEqual({ valid: false, reason: 'mismatch' })
  })

  it('rejects timestamps more than 5 minutes away, either direction', async () => {
    for (const offset of [-301, 301]) {
      const timestamp = String(now + offset)
      const result = await verifyWhopSignature({
        rawBody: body,
        webhookId: 'msg_1',
        webhookTimestamp: timestamp,
        webhookSignature: `v1,${sign('msg_1', timestamp, body)}`,
        secret: SECRET,
        nowSeconds: now,
      })
      expect(result).toEqual({ valid: false, reason: 'stale_timestamp' })
    }
  })

  it('rejects missing headers', async () => {
    const result = await verifyWhopSignature({
      rawBody: body,
      webhookId: '',
      webhookTimestamp: String(now),
      webhookSignature: 'v1,abc',
      secret: SECRET,
      nowSeconds: now,
    })
    expect(result).toEqual({ valid: false, reason: 'missing_headers' })
  })
})

describe('Whop webhook endpoint', () => {
  it('grants Pro on membership.activated with the Whop membership as the subscription', async () => {
    const result = await send(
      signedRequest(envelope('membership.activated', membership())),
    )
    expect(result.status).toBe(200)
    expect(result.body).toEqual({ received: true })
    expect(result.applied).toEqual([
      {
        secret: 'mutation-secret',
        provider: 'whop',
        idempotencyKey: 'msg_1',
        userId: USER_ID,
        subscription: {
          status: 'active',
          planId: 'plan_pro',
          providerSubscriptionId: 'mem_1',
          currentPeriodEnd: PERIOD_END_SECONDS * 1000,
          cancelAtPeriodEnd: false,
        },
      },
    ])
  })

  it('returns 400 and applies nothing for a bad signature', async () => {
    const result = await send(
      signedRequest(envelope('membership.activated', membership()), {
        signature: 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      }),
    )
    expect(result.status).toBe(400)
    expect(result.applied).toEqual([])
  })

  it('returns 400 and applies nothing for a stale timestamp', async () => {
    const result = await send(
      signedRequest(envelope('membership.activated', membership()), {
        timestamp: Math.floor(Date.now() / 1000) - 600,
      }),
    )
    expect(result.status).toBe(400)
    expect(result.applied).toEqual([])
  })

  it('processes a redelivered webhook-id once', async () => {
    const convex = fakeConvex()
    const event = envelope('membership.activated', membership())
    const first = await send(signedRequest(event, { id: 'msg_dup' }), convex)
    const second = await send(signedRequest(event, { id: 'msg_dup' }), convex)

    expect(first.body).toEqual({ received: true })
    expect(second.status).toBe(200)
    expect(second.body).toEqual({ received: true, duplicate: true })
    expect(convex.applied.map((args) => args.idempotencyKey)).toEqual([
      'msg_dup',
      'msg_dup',
    ])
    // The duplicate does not re-run the referral discount reconcile.
    expect(first.applyDiscount).toHaveBeenCalledTimes(1)
    expect(second.applyDiscount).not.toHaveBeenCalled()
  })

  it('logs payment.succeeded and payment.failed without changing entitlement', async () => {
    for (const type of ['payment.succeeded', 'payment.failed']) {
      const result = await send(signedRequest(envelope(type, payment())))
      expect(result.status).toBe(200)
      expect(result.body).toEqual({ received: true, logged: true })
      expect(result.applied).toEqual([])
    }
  })

  it('a late payment.succeeded after membership.deactivated leaves the subscription cancelled', async () => {
    const convex = statefulConvex()
    await send(
      signedRequest(
        envelope('membership.deactivated', membership({ status: 'expired' })),
        { id: 'msg_deactivated' },
      ),
      convex,
    )
    const late = await send(
      signedRequest(envelope('payment.succeeded', payment()), {
        id: 'msg_late_payment',
      }),
      convex,
    )

    expect(late.body).toEqual({ received: true, logged: true })
    expect(convex.subscriptions.get('mem_1')?.status).toBe('cancelled')
    expect(convex.applied.map((args) => args.idempotencyKey)).toEqual([
      'msg_deactivated',
    ])
  })

  it('refetches the membership when membership.updated carries no period end', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe(
        'https://api.whop.com/api/v1/memberships/mem_1',
      )
      return Response.json({
        id: 'mem_1',
        status: 'canceling',
        current_period_end: PERIOD_END_SECONDS,
        cancel_at_period_end: true,
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await send(
      signedRequest(
        envelope(
          'membership.updated',
          membership({ current_period_end: undefined, status: 'active' }),
        ),
      ),
      fakeConvex(),
      { ...ENV, WHOP_API_KEY: 'apik_test_key' },
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.applied[0]?.subscription).toEqual({
      status: 'active',
      planId: 'plan_pro',
      providerSubscriptionId: 'mem_1',
      currentPeriodEnd: PERIOD_END_SECONDS * 1000,
      cancelAtPeriodEnd: true,
    })
  })

  // A 2xx here used to acknowledge (and so drop) a paid activation whose
  // membership could not be read; the delivery now fails so Whop retries it.
  it('fails the delivery for a retry when the period end is missing and cannot be fetched', async () => {
    const result = await send(
      signedRequest(
        envelope(
          'membership.activated',
          membership({ current_period_end: undefined }),
        ),
      ),
      fakeConvex(),
      { ...ENV, WHOP_API_KEY: 'apik_test_key' },
    )
    expect(result.status).toBe(503)
    expect(result.body).toEqual({
      error: 'Whop membership could not be read.',
    })
    expect(result.applied).toEqual([])
  })

  it('maps membership.deactivated to cancelled', async () => {
    const result = await send(
      signedRequest(
        envelope('membership.deactivated', membership({ status: 'expired' })),
      ),
    )
    expect(result.applied[0]?.subscription).toMatchObject({
      status: 'cancelled',
      providerSubscriptionId: 'mem_1',
    })
  })

  it('records cancel-at-period-end and the period end without removing access', async () => {
    const isoEnd = '2026-12-02T00:00:00.000Z'
    const result = await send(
      signedRequest(
        envelope(
          'membership.cancel_at_period_end_changed',
          membership({
            status: 'canceling',
            cancel_at_period_end: true,
            current_period_end: isoEnd,
          }),
        ),
      ),
    )
    expect(result.applied[0]?.subscription).toEqual({
      status: 'active',
      planId: 'plan_pro',
      providerSubscriptionId: 'mem_1',
      currentPeriodEnd: Date.parse(isoEnd),
      cancelAtPeriodEnd: true,
    })
  })

  it('maps membership.updated through the membership status', async () => {
    const result = await send(
      signedRequest(
        envelope('membership.updated', membership({ status: 'past_due' })),
      ),
    )
    expect(result.applied[0]?.subscription).toMatchObject({
      status: 'past_due',
    })
  })

  it('rejects a membership without metadata.shipfastUserId and never grants it', async () => {
    const result = await send(
      signedRequest(
        envelope('membership.activated', membership({ metadata: {} })),
      ),
    )
    expect(result.status).toBe(200)
    expect(result.body).toEqual({
      received: true,
      rejected: true,
      reason: 'missing_shipfast_user_id',
    })
    expect(result.applied).toEqual([])
  })

  it('ignores an event for another company', async () => {
    const result = await send(
      signedRequest(
        envelope('membership.activated', membership(), {
          account_id: 'biz_someone_else',
        }),
      ),
    )
    expect(result.body).toMatchObject({
      ignored: true,
      reason: 'other_company',
    })
    expect(result.applied).toEqual([])
  })

  it('ignores an event for another product (e.g. the free kit)', async () => {
    const result = await send(
      signedRequest(
        envelope(
          'membership.activated',
          membership({ product_id: 'prod_kit', variant_id: 'plan_kit' }),
        ),
      ),
    )
    expect(result.body).toMatchObject({
      ignored: true,
      reason: 'other_product',
    })
    expect(result.applied).toEqual([])
  })

  it('logs refunds and disputes without touching entitlement', async () => {
    for (const type of [
      'refund.created',
      'refund.updated',
      'dispute.created',
      'dispute.updated',
    ]) {
      const result = await send(
        signedRequest(envelope(type, { id: 'rfnd_1', membership_id: 'mem_1' })),
      )
      expect(result.status).toBe(200)
      expect(result.body).toEqual({ received: true, logged: true })
      expect(result.applied).toEqual([])
    }
  })

  it('answers 503 when the Whop webhook is not configured', async () => {
    const response = await createWebhookApiResponse(
      signedRequest(envelope('membership.activated', membership())),
      'whop',
      { BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret' },
      fakeConvex().client,
    )
    expect(response.status).toBe(503)
  })
})

describe('Whop mapping helpers', () => {
  it('denies access for unknown membership statuses', () => {
    expect(normalizeWhopMembershipStatus('active')).toBe('active')
    expect(normalizeWhopMembershipStatus('trialing')).toBe('trialing')
    expect(normalizeWhopMembershipStatus('canceled')).toBe('cancelled')
    expect(normalizeWhopMembershipStatus('completed')).toBe('cancelled')
    expect(normalizeWhopMembershipStatus('something_new')).toBe('cancelled')
  })

  it('reads the period end as unix seconds, milliseconds or ISO', () => {
    expect(whopPeriodEndMillis(1_800_000_000)).toBe(1_800_000_000_000)
    expect(whopPeriodEndMillis(1_800_000_000_000)).toBe(1_800_000_000_000)
    expect(whopPeriodEndMillis('1800000000')).toBe(1_800_000_000_000)
    expect(whopPeriodEndMillis('2026-12-02T00:00:00Z')).toBe(
      Date.parse('2026-12-02T00:00:00Z'),
    )
    expect(whopPeriodEndMillis('not a date')).toBeUndefined()
    expect(whopPeriodEndMillis(undefined)).toBeUndefined()
  })

  it('accepts the older company_id envelope and the older renewal_period_end name', () => {
    const decision = decideWhopWebhook(
      {
        type: 'membership.updated',
        company_id: 'biz_shipfast',
        data: membership({
          current_period_end: undefined,
          renewal_period_end: PERIOD_END_SECONDS,
        }),
      },
      'msg_old',
      ENV,
    )
    expect(decision).toMatchObject({
      kind: 'apply',
      mutation: {
        subscription: { currentPeriodEnd: PERIOD_END_SECONDS * 1000 },
      },
    })
  })

  it('ignores a membership.updated that carries no status', () => {
    const decision = decideWhopWebhook(
      envelope('membership.updated', membership({ status: undefined })),
      'msg_2',
      ENV,
    )
    expect(decision).toMatchObject({ kind: 'ignore', reason: 'missing_status' })
  })
})

describe('duplicate delivery skip is Whop-only', () => {
  const CARD_ENV = {
    RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_secret',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret',
  }

  function razorpayRequest(event: unknown): Request {
    const body = JSON.stringify(event)
    return new Request('https://ship-fast.ai/api/payments/razorpay/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': createHmac(
          'sha256',
          CARD_ENV.RAZORPAY_WEBHOOK_SECRET,
        )
          .update(body)
          .digest('hex'),
      },
      body,
    })
  }

  function stripeRequest(event: unknown): Request {
    const body = JSON.stringify(event)
    const timestamp = String(Math.floor(Date.now() / 1000))
    const v1 = createHmac('sha256', CARD_ENV.STRIPE_WEBHOOK_SECRET)
      .update(`${timestamp}.${body}`)
      .digest('hex')
    return new Request('https://ship-fast.ai/api/stripe/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': `t=${timestamp},v1=${v1}`,
      },
      body,
    })
  }

  async function deliverTwice(
    provider: 'razorpay' | 'stripe',
    makeRequest: () => Request,
  ) {
    const convex = fakeConvex()
    const applyDiscount = vi.fn(async () => ({
      applied: false,
      reason: 'test',
    }))
    const bodies: unknown[] = []
    for (let delivery = 0; delivery < 2; delivery += 1) {
      const response = await createWebhookApiResponse(
        makeRequest(),
        provider,
        CARD_ENV,
        convex.client,
        applyDiscount,
      )
      bodies.push(await response.json())
    }
    return { applied: convex.applied, applyDiscount, bodies }
  }

  it('Razorpay: a redelivered event still runs the discount reconcile, as before', async () => {
    const event = {
      id: 'evt_rzp_1',
      event: 'subscription.activated',
      payload: {
        subscription: {
          entity: {
            id: 'sub_rzp_1',
            status: 'active',
            plan_id: 'plan_rzp_pro',
            current_end: PERIOD_END_SECONDS,
            notes: { userId: USER_ID },
          },
        },
      },
    }
    const result = await deliverTwice('razorpay', () => razorpayRequest(event))
    expect(result.applied).toHaveLength(2)
    expect(result.bodies).toEqual([{ received: true }, { received: true }])
    expect(result.applyDiscount).toHaveBeenCalledTimes(2)
  })

  it('Stripe: a redelivered event still runs the discount reconcile, as before', async () => {
    const event = {
      id: 'evt_stripe_1',
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_stripe_1',
          status: 'active',
          current_period_end: PERIOD_END_SECONDS,
          metadata: { userId: USER_ID, tier: 'pro' },
        },
      },
    }
    const result = await deliverTwice('stripe', () => stripeRequest(event))
    expect(result.applied).toHaveLength(2)
    expect(result.bodies).toEqual([{ received: true }, { received: true }])
    expect(result.applyDiscount).toHaveBeenCalledTimes(2)
  })
})

type StoredSubscription = {
  status: 'active' | 'trialing' | 'past_due' | 'cancelled' | 'pending'
  currentPeriodEnd?: number
}

/**
 * Fake Convex whose subscription branch follows applyBillingWebhook: insert a
 * new provider subscription, return `stale` when isStaleWhopReactivation
 * holds, skip the patch when isStaleSubscriptionEvent holds, else patch.
 */
function guardedConvex() {
  const stored = new Map<string, StoredSubscription>()
  const seen = new Set<string>()
  const applied: Array<Record<string, unknown>> = []
  const client = {
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0])
      if (name !== 'billing:applyBillingWebhook') {
        throw new Error(`unexpected mutation ${name}`)
      }
      applied.push(args)
      const provider = args.provider as 'whop' | 'stripe' | 'razorpay'
      const key = `${provider}:${String(args.idempotencyKey)}`
      if (seen.has(key)) return { processed: false, duplicate: true }
      seen.add(key)
      const incoming = args.subscription as
        | (StoredSubscription & { providerSubscriptionId: string })
        | undefined
      if (incoming === undefined) {
        return { processed: true, duplicate: false, referralUnlock: null }
      }
      const storeKey = `${provider}:${incoming.providerSubscriptionId}`
      const existing = stored.get(storeKey) ?? null
      if (isStaleWhopReactivation(provider, existing, incoming)) {
        return {
          processed: true,
          duplicate: false,
          stale: true,
          referralUnlock: null,
        }
      }
      if (existing === null) {
        stored.set(storeKey, {
          status: incoming.status,
          currentPeriodEnd: incoming.currentPeriodEnd,
        })
      } else if (!isStaleSubscriptionEvent(existing, incoming)) {
        stored.set(storeKey, {
          status: incoming.status,
          currentPeriodEnd:
            incoming.currentPeriodEnd ?? existing.currentPeriodEnd,
        })
      }
      return { processed: true, duplicate: false, referralUnlock: null }
    },
    query: async () => null,
  }
  return { client: client as unknown as WebhookClient, applied, stored }
}

describe('a re-sent membership.activated after membership.deactivated', () => {
  const LATER_PERIOD_END_SECONDS = PERIOD_END_SECONDS + 30 * 24 * 60 * 60

  async function activateThenDeactivate(
    convex: ReturnType<typeof guardedConvex>,
  ) {
    await send(
      signedRequest(envelope('membership.activated', membership()), {
        id: 'msg_activated',
      }),
      convex,
    )
    await send(
      signedRequest(
        envelope('membership.deactivated', membership({ status: 'expired' })),
        { id: 'msg_deactivated' },
      ),
      convex,
    )
    expect(convex.stored.get('whop:mem_1')?.status).toBe('cancelled')
  }

  it('keeps the subscription cancelled when it is for the same period', async () => {
    const convex = guardedConvex()
    await activateThenDeactivate(convex)

    // Whop redelivers the original activation under a new webhook-id.
    const resent = await send(
      signedRequest(envelope('membership.activated', membership()), {
        id: 'msg_activated_resent',
      }),
      convex,
    )

    expect(resent.status).toBe(200)
    expect(resent.body).toEqual({ received: true, stale: true })
    expect(convex.stored.get('whop:mem_1')).toEqual({
      status: 'cancelled',
      currentPeriodEnd: PERIOD_END_SECONDS * 1000,
    })
    // No payment happened: no discount reconcile for the stale event.
    expect(resent.applyDiscount).not.toHaveBeenCalled()
  })

  it('keeps the subscription cancelled when it is for an earlier period', async () => {
    const convex = guardedConvex()
    await activateThenDeactivate(convex)

    const older = await send(
      signedRequest(
        envelope(
          'membership.activated',
          membership({ current_period_end: PERIOD_END_SECONDS - 60 }),
        ),
        { id: 'msg_activated_older' },
      ),
      convex,
    )

    expect(older.body).toEqual({ received: true, stale: true })
    expect(convex.stored.get('whop:mem_1')?.status).toBe('cancelled')
  })

  it('reactivates for a strictly later period', async () => {
    const convex = guardedConvex()
    await activateThenDeactivate(convex)

    const renewed = await send(
      signedRequest(
        envelope(
          'membership.activated',
          membership({ current_period_end: LATER_PERIOD_END_SECONDS }),
        ),
        { id: 'msg_activated_renewal' },
      ),
      convex,
    )

    expect(renewed.status).toBe(200)
    expect(renewed.body).toEqual({ received: true })
    expect(convex.stored.get('whop:mem_1')).toEqual({
      status: 'active',
      currentPeriodEnd: LATER_PERIOD_END_SECONDS * 1000,
    })
    expect(renewed.applyDiscount).toHaveBeenCalledTimes(1)
  })
})

describe('isStaleWhopReactivation', () => {
  const P = PERIOD_END_SECONDS * 1000
  const cancelled = { status: 'cancelled' as const, currentPeriodEnd: P }

  it('rejects a Whop grant for the same or an earlier period of a cancelled membership', () => {
    expect(
      isStaleWhopReactivation('whop', cancelled, {
        status: 'active',
        currentPeriodEnd: P,
      }),
    ).toBe(true)
    expect(
      isStaleWhopReactivation('whop', cancelled, {
        status: 'trialing',
        currentPeriodEnd: P - 1,
      }),
    ).toBe(true)
  })

  it('applies a later period, a non-granting status, or an active stored membership', () => {
    expect(
      isStaleWhopReactivation('whop', cancelled, {
        status: 'active',
        currentPeriodEnd: P + 1,
      }),
    ).toBe(false)
    expect(
      isStaleWhopReactivation('whop', cancelled, {
        status: 'cancelled',
        currentPeriodEnd: P,
      }),
    ).toBe(false)
    expect(
      isStaleWhopReactivation(
        'whop',
        { status: 'active', currentPeriodEnd: P },
        { status: 'active', currentPeriodEnd: P },
      ),
    ).toBe(false)
    expect(
      isStaleWhopReactivation('whop', null, {
        status: 'active',
        currentPeriodEnd: P,
      }),
    ).toBe(false)
  })

  it('applies when either side has no period end', () => {
    expect(
      isStaleWhopReactivation(
        'whop',
        { status: 'cancelled' },
        { status: 'active', currentPeriodEnd: P },
      ),
    ).toBe(false)
    expect(
      isStaleWhopReactivation('whop', cancelled, { status: 'active' }),
    ).toBe(false)
  })

  it('never applies to Stripe or Razorpay', () => {
    for (const provider of ['stripe', 'razorpay'] as const) {
      expect(
        isStaleWhopReactivation(provider, cancelled, {
          status: 'active',
          currentPeriodEnd: P,
        }),
      ).toBe(false)
    }
  })
})
