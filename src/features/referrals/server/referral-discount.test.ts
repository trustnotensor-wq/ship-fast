import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { PRO_PRICE_BOOK } from '../../../../convex/lib/billing/pro_price_book'
import { applyReferralDiscountForUser } from './referral-discount'

type DiscountClient = NonNullable<
  Parameters<typeof applyReferralDiscountForUser>[2]
>

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('applyReferralDiscountForUser — Whop members', () => {
  // Contract changed 2026-11-04 (owner-approved "lifetime once earned" rule):
  // a Whop member's reward is a single-use forever promo on the membership,
  // proven on the staging sandbox. It must never touch Razorpay or Stripe.
  it('applies a single-use forever promo to the membership and records it', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      if (method === 'GET' && url.endsWith('/memberships/mem_1'))
        return Response.json({ id: 'mem_1', promo_code_id: null })
      if (method === 'POST' && url.endsWith('/promo_codes'))
        return Response.json({ id: 'promo_1', code: String(body.code) })
      if (
        method === 'POST' &&
        url.endsWith('/memberships/mem_1/apply_promo_code')
      )
        return Response.json({ id: 'mem_1', promo_code_id: 'promo_1' })
      throw new Error(`unexpected request ${method} ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const mutation = vi.fn(async () => null)
    const client = {
      query: async () => ({
        unlocked: true,
        discountApplied: false,
        subscription: {
          provider: 'whop',
          providerSubscriptionId: 'mem_1',
          planId: 'plan_full',
        },
      }),
      mutation,
    }

    const result = await applyReferralDiscountForUser(
      {
        BILLING_WEBHOOK_MUTATION_SECRET: 'mutation-secret',
        WHOP_API_KEY: 'whop_key',
        WHOP_COMPANY_ID: 'biz_1',
        WHOP_PRO_PRODUCT_ID: 'prod_1',
        WHOP_API_BASE_URL: 'https://whop.test/api/v1',
        RAZORPAY_KEY_ID: 'rzp_test_id',
        RAZORPAY_KEY_SECRET: 'rzp_test_secret',
        STRIPE_SECRET_KEY: 'sk_test',
      },
      'https://clerk.example|user_123',
      client as unknown as DiscountClient,
    )

    expect(result).toEqual({
      applied: true,
      reason: 'whop_promo_applied',
      provider: 'whop',
    })
    expect(
      calls.every((call) => call.url.startsWith('https://whop.test/')),
    ).toBe(true)
    const created = calls.find((call) => call.url.endsWith('/promo_codes'))
    expect(created?.body).toMatchObject({
      amount_off: PRO_PRICE_BOOK.referral.discountPercent,
      promo_type: 'percentage',
      product_id: 'prod_1',
      stock: 1,
      one_per_customer: true,
    })
    expect(mutation).toHaveBeenCalledWith(expect.anything(), {
      secret: 'mutation-secret',
      userId: 'https://clerk.example|user_123',
      provider: 'whop',
      providerDiscountId: 'promo_1',
      subscriptionId: 'mem_1',
    })
  })
})
