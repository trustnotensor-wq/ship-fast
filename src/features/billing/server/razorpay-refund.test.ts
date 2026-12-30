import { createHmac } from 'node:crypto'
import { getFunctionName } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createWebhookApiResponse } from './webhook-api-response'

type WebhookClient = NonNullable<Parameters<typeof createWebhookApiResponse>[3]>

const ENV = {
  RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_secret',
  RAZORPAY_KEY_ID: 'rzp_test_key',
  RAZORPAY_KEY_SECRET: 'rzp_test_secret',
  BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret',
}

function signed(event: unknown): Request {
  const body = JSON.stringify(event)
  return new Request('https://ship-fast.ai/api/payments/razorpay/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', ENV.RAZORPAY_WEBHOOK_SECRET)
        .update(body)
        .digest('hex'),
    },
    body,
  })
}

/** A refund event as Razorpay sends it: the payment carries no user id. */
function refundEvent(
  refund: { amount: number; notes?: Record<string, string> },
  paymentRefunded: number,
) {
  return {
    id: 'evt_refund_1',
    event: 'refund.processed',
    payload: {
      refund: {
        entity: {
          id: 'rfnd_1',
          payment_id: 'pay_1',
          amount: refund.amount,
          currency: 'INR',
          notes: refund.notes ?? {},
        },
      },
      payment: {
        entity: {
          id: 'pay_1',
          amount: 99900,
          amount_refunded: paymentRefunded,
          currency: 'INR',
          invoice_id: 'inv_1',
          notes: { mode: 'subscription', tier: 'pro' },
        },
      },
    },
  }
}

function fakeConvex() {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  const client = {
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      calls.push({
        name: getFunctionName(ref as Parameters<typeof getFunctionName>[0]),
        args,
      })
      return { processed: true }
    },
    query: async () => null,
  }
  return { client: client as unknown as WebhookClient, calls }
}

/** Razorpay API double: records each call, answers from `routes`. */
function stubRazorpay(
  routes: Record<string, { status: number; body: unknown }>,
) {
  const calls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      if (!url.startsWith('https://api.razorpay.com/'))
        return new Response('{}', { status: 200 })
      const key = `${init?.method ?? 'GET'} ${url.replace('https://api.razorpay.com/v1', '')}`
      calls.push(key)
      const route = routes[key] ?? { status: 404, body: {} }
      return new Response(JSON.stringify(route.body), { status: route.status })
    }),
  )
  return calls
}

const send = async (event: unknown, convex = fakeConvex()) => {
  const response = await createWebhookApiResponse(
    signed(event),
    'razorpay',
    ENV,
    convex.client,
    async () => ({ applied: false, reason: 'test' }),
  )
  return { status: response.status, body: await response.json(), convex }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Razorpay refunds on subscription payments', () => {
  it('cancels the subscription at Razorpay and revokes Pro on a full refund', async () => {
    const calls = stubRazorpay({
      'GET /invoices/inv_1': {
        status: 200,
        body: { id: 'inv_1', subscription_id: 'sub_1' },
      },
      'POST /subscriptions/sub_1/cancel': {
        status: 200,
        body: { id: 'sub_1', status: 'cancelled' },
      },
    })
    const result = await send(refundEvent({ amount: 99900 }, 99900))

    expect(result.status).toBe(200)
    expect(result.body).toEqual({ received: true, revoked: true })
    expect(calls).toEqual([
      'GET /invoices/inv_1',
      'POST /subscriptions/sub_1/cancel',
    ])
    expect(result.convex.calls).toEqual([
      {
        name: 'billing:revokeBillingAccess',
        args: expect.objectContaining({
          provider: 'razorpay',
          providerSubscriptionId: 'sub_1',
          idempotencyKey: 'revoke:evt_refund_1',
        }),
      },
    ])
  })

  it('ignores our own referral rebate refund', async () => {
    const calls = stubRazorpay({})
    const result = await send(
      refundEvent({ amount: 9990, notes: { kind: 'referral_rebate' } }, 9990),
    )

    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({
      ignored: true,
      reason: 'referral_rebate',
    })
    expect(calls).toEqual([])
    expect(result.convex.calls).toEqual([])
  })

  it('leaves Pro alone on a partial refund', async () => {
    const calls = stubRazorpay({})
    const result = await send(refundEvent({ amount: 50000 }, 50000))

    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ reason: 'partial_refund' })
    expect(calls).toEqual([])
    expect(result.convex.calls).toEqual([])
  })

  it('acknowledges without revoking when Razorpay refuses the cancel for good', async () => {
    stubRazorpay({
      'GET /invoices/inv_1': {
        status: 200,
        body: { id: 'inv_1', subscription_id: 'sub_1' },
      },
      'POST /subscriptions/sub_1/cancel': { status: 400, body: {} },
      'GET /subscriptions/sub_1': {
        status: 200,
        body: { id: 'sub_1', status: 'active' },
      },
    })
    const result = await send(refundEvent({ amount: 99900 }, 99900))

    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ reason: 'refund_manual' })
    expect(result.convex.calls).toEqual([])
  })

  it('treats an already-cancelled subscription as done', async () => {
    stubRazorpay({
      'GET /invoices/inv_1': {
        status: 200,
        body: { id: 'inv_1', subscription_id: 'sub_1' },
      },
      'POST /subscriptions/sub_1/cancel': { status: 400, body: {} },
      'GET /subscriptions/sub_1': {
        status: 200,
        body: { id: 'sub_1', status: 'cancelled' },
      },
    })
    const result = await send(refundEvent({ amount: 99900 }, 99900))

    expect(result.status).toBe(200)
    expect(result.body).toEqual({ received: true, revoked: true })
  })

  it('asks Razorpay to retry when it cannot be reached', async () => {
    stubRazorpay({
      'GET /invoices/inv_1': { status: 503, body: {} },
    })
    const result = await send(refundEvent({ amount: 99900 }, 99900))

    expect(result.status).toBe(503)
    expect(result.convex.calls).toEqual([])
  })
})
