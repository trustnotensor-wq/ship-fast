import { createHmac } from 'node:crypto'
import { getFunctionName } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createWebhookApiResponse } from './webhook-api-response'

type WebhookClient = NonNullable<Parameters<typeof createWebhookApiResponse>[3]>

const SECRET = 'ws_test_secret_value'
const ENV = {
  WHOP_WEBHOOK_SECRET: SECRET,
  WHOP_COMPANY_ID: 'biz_shipfast',
  WHOP_PRO_PRODUCT_ID: 'prod_pro',
  WHOP_PRO_PLAN_ID: 'plan_pro',
  WHOP_API_KEY: 'apik_test_key',
  WHOP_API_BASE_URL: 'https://whop.test/api/v1',
  BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret',
}
const USER_ID = 'https://clerk.example|user_123'

function signedRefund(): Request {
  const body = JSON.stringify({
    id: 'evt_1',
    type: 'refund.created',
    api_version: 'v1',
    timestamp: '2026-11-05T00:00:00Z',
    account_id: 'biz_shipfast',
    data: {
      id: 'rfnd_1',
      status: 'succeeded',
      amount: 999,
      payment: {
        id: 'pay_1',
        total: 999,
        membership: { id: 'mem_1' },
        product: { id: 'prod_pro' },
        plan: { id: 'plan_pro' },
        metadata: { shipfastUserId: USER_ID },
      },
    },
  })
  const id = 'msg_refund_1'
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', SECRET)
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64')
  return new Request('https://ship-fast.ai/api/payments/whop/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${signature}`,
    },
    body,
  })
}

function stubWhop(cancelStatus: number, membershipStatus: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      if (!url.startsWith('https://whop.test/'))
        return new Response('{}', { status: 200 })
      if (url.endsWith('/memberships/mem_1/cancel') && init?.method === 'POST')
        return new Response('{}', { status: cancelStatus })
      if (url.endsWith('/memberships/mem_1'))
        return new Response(JSON.stringify({ status: membershipStatus }))
      return new Response('{}', { status: 404 })
    }),
  )
}

async function send() {
  const applied: Array<Record<string, unknown>> = []
  const client = {
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0])
      if (name === 'billing:applyBillingWebhook') applied.push(args)
      return { processed: true, duplicate: false, referralUnlock: null }
    },
    query: async () => null,
  }
  const response = await createWebhookApiResponse(
    signedRefund(),
    'whop',
    ENV,
    client as unknown as WebhookClient,
    async () => ({ applied: false, reason: 'test' }),
  )
  return { status: response.status, body: await response.json(), applied }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Whop full refund', () => {
  it('cancels the membership at Whop, then revokes Pro', async () => {
    stubWhop(200, 'canceled')
    const result = await send()
    expect(result.status).toBe(200)
    expect(result.applied).toEqual([
      expect.objectContaining({
        provider: 'whop',
        userId: USER_ID,
        subscription: expect.objectContaining({ status: 'cancelled' }),
      }),
    ])
  })

  // Retrying a permanent refusal for ~71 h makes Whop disable the endpoint,
  // which would stop every activation: acknowledge and alert instead.
  it('acknowledges without revoking when Whop refuses the cancel for good', async () => {
    stubWhop(403, 'active')
    const result = await send()
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ reason: 'cancel_refused' })
    expect(result.applied).toEqual([])
  })

  it('asks Whop to retry on a server error', async () => {
    stubWhop(502, 'active')
    const result = await send()
    expect(result.status).toBe(503)
    expect(result.applied).toEqual([])
  })
})
