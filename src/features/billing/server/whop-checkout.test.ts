import { getFunctionName } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { detectCountryFromRequest } from '@/lib/image-location'

import { createCheckoutApiResponse } from './checkout-api-response'
import { resolvePaymentGateway, resolveRequestCountry } from './payment-routing'
import {
  buildWhopCheckoutBody,
  createWhopCheckoutConfiguration,
  whopRedirectUrl,
} from './whop-checkout'

// The GeoLite2 reader is mocked: the test database is a map of public IPs.
const GEO_COUNTRY_BY_IP: Record<string, string> = {
  '49.36.10.20': 'IN',
  '8.8.8.8': 'US',
  '5.1.2.3': 'DE',
}
vi.mock('maxmind', () => ({
  open: async () => ({
    get: (ip: string) =>
      GEO_COUNTRY_BY_IP[ip]
        ? { country: { iso_code: GEO_COUNTRY_BY_IP[ip] } }
        : null,
  }),
}))

const IP_BY_COUNTRY: Record<string, string> = {
  IN: '49.36.10.20',
  US: '8.8.8.8',
  DE: '5.1.2.3',
}

/** Give a Request the TCP peer the runtime (srvx) would attach as `ip`. */
function withPeer(request: Request, peerIp: string): Request {
  return Object.assign(request, { ip: peerIp })
}

type CheckoutClient = NonNullable<
  Parameters<typeof createCheckoutApiResponse>[2]
>

const USER_ID = 'https://clerk.example|user_123'
const ENV = {
  WHOP_API_KEY: 'apik_test_key',
  WHOP_PRO_PLAN_ID: 'plan_pro',
  RAZORPAY_KEY_ID: 'rzp_test_id',
  RAZORPAY_KEY_SECRET: 'rzp_test_secret',
  RAZORPAY_PRO_PLAN_ID: 'plan_rzp_pro',
}

type FetchCall = { url: string; init: RequestInit | undefined }

/** Mock fetch: records calls and answers like Whop / Razorpay would. */
function mockFetch(): FetchCall[] {
  const calls: FetchCall[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.endsWith('/checkout_configurations')) {
        return Response.json({
          id: 'ch_1',
          purchase_url: 'https://whop.com/checkout/ch_1',
        })
      }
      if (url === 'https://api.razorpay.com/v1/subscriptions') {
        return Response.json({ id: 'sub_rzp_1' })
      }
      throw new Error(`unexpected fetch ${url}`)
    }),
  )
  return calls
}

function fakeConvex(affiliateCode: string | null) {
  const client = {
    setAuth: () => {},
    query: async (ref: unknown) => {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0])
      if (name === 'billing:getBillingOverview') return { userId: USER_ID }
      if (name === 'whop:getMyWhopCheckoutContext') {
        return { userId: USER_ID, affiliateCode }
      }
      if (name === 'referrals:isDiscountUnlockedForUser') {
        return { unlocked: false }
      }
      throw new Error(`unexpected query ${name}`)
    },
  }
  return client as unknown as CheckoutClient
}

function checkoutRequest(
  country: string | null,
  body: Record<string, unknown> = { mode: 'subscription', tier: 'pro' },
  extraHeaders: Record<string, string> = {},
): Request {
  const request = new Request('https://ship-fast.ai/api/checkout/start', {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-token',
      'content-type': 'application/json',
      // A browser locale must never decide the gateway, only the IP country.
      'accept-language': 'en-IN',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  })
  return country ? withPeer(request, IP_BY_COUNTRY[country]!) : request
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('payment routing by IP country', () => {
  it('sends India to Razorpay and every other country to Whop', () => {
    expect(resolvePaymentGateway('IN')).toBe('razorpay')
    expect(resolvePaymentGateway('in')).toBe('razorpay')
    expect(resolvePaymentGateway('US')).toBe('whop')
    expect(resolvePaymentGateway('GB')).toBe('whop')
    expect(resolvePaymentGateway(null)).toBe('whop')
  })

  it('keeps credit packs on Razorpay (Whop sells Pro only)', () => {
    expect(resolvePaymentGateway('US', 'credit_pack')).toBe('razorpay')
  })

  it('resolves the country of the connecting IP and ignores Accept-Language', async () => {
    const request = (peer: string | null, headers: Record<string, string>) => {
      const built = new Request('https://ship-fast.ai/', { headers })
      return peer ? withPeer(built, peer) : built
    }
    expect(await resolveRequestCountry(request('49.36.10.20', {}))).toBe('IN')
    expect(await resolveRequestCountry(request('8.8.8.8', {}))).toBe('US')
    expect(
      await resolveRequestCountry(
        request(null, { 'accept-language': 'hi-IN' }),
      ),
    ).toBeNull()
  })

  it('does not let cf-ipcountry, x-vercel-ip-country or x-country-code decide', async () => {
    const spoofed = {
      'cf-ipcountry': 'IN',
      'x-vercel-ip-country': 'IN',
      'x-country-code': 'IN',
    }
    // A US connection claiming India stays US; a connection with no known
    // peer stays unknown instead of becoming India.
    expect(
      await resolveRequestCountry(
        withPeer(
          new Request('https://ship-fast.ai/', { headers: spoofed }),
          '8.8.8.8',
        ),
      ),
    ).toBe('US')
    expect(
      await resolveRequestCountry(
        new Request('https://ship-fast.ai/', { headers: spoofed }),
      ),
    ).toBeNull()
    expect(
      detectCountryFromRequest(
        new Request('https://ship-fast.ai/', { headers: spoofed }),
      ),
    ).toBeNull()
    // Accept-Language is still the only (non-IP) signal for image search.
    expect(
      detectCountryFromRequest(
        new Request('https://ship-fast.ai/', {
          headers: { ...spoofed, 'accept-language': 'en-GB' },
        }),
      ),
    ).toBe('GB')
  })
})

describe('Whop checkout configuration', () => {
  it('builds the body with the plan, the signed-in user and the redirect', () => {
    expect(
      buildWhopCheckoutBody({
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: null,
      }),
    ).toEqual({
      variant_id: 'plan_pro',
      metadata: { shipfastUserId: USER_ID },
      redirect_url: 'https://ship-fast.ai/pricing?checkout=whop',
    })
  })

  it('adds affiliate_code only when the user came from a Whop affiliate', () => {
    expect(
      buildWhopCheckoutBody({
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: 'creator_one',
      }),
    ).toMatchObject({ affiliate_code: 'creator_one' })
  })

  it('POSTs to the Whop API with the bearer key and returns purchase_url', async () => {
    const calls: FetchCall[] = []
    const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      return Response.json({
        id: 'ch_1',
        purchase_url: 'https://whop.com/checkout/ch_1',
      })
    }
    const result = await createWhopCheckoutConfiguration(
      ENV,
      {
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: null,
      },
      fetchImpl,
    )
    expect(result).toEqual({
      ok: true,
      purchaseUrl: 'https://whop.com/checkout/ch_1',
      checkoutId: 'ch_1',
      affiliateCodeDropped: false,
    })
    expect(calls[0]?.url).toBe(
      'https://api.whop.com/api/v1/checkout_configurations',
    )
    expect(calls[0]?.init?.method).toBe('POST')
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe(
      'Bearer apik_test_key',
    )
  })

  it('maps a Whop auth failure to 502, never to our own 401', async () => {
    const result = await createWhopCheckoutConfiguration(
      ENV,
      {
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing',
        affiliateCode: null,
      },
      async () => Response.json({ error: 'nope' }, { status: 401 }),
    )
    expect(result).toMatchObject({ ok: false, status: 502 })
  })

  it('retries once without affiliate_code when Whop rejects the code with a 4xx', async () => {
    const bodies: Array<Record<string, unknown>> = []
    const fetchImpl = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      bodies.push(body)
      if ('affiliate_code' in body) {
        return Response.json(
          { error: { message: 'Unknown affiliate code' } },
          { status: 422 },
        )
      }
      return Response.json({
        id: 'ch_2',
        purchase_url: 'https://whop.com/checkout/ch_2',
      })
    }
    const result = await createWhopCheckoutConfiguration(
      ENV,
      {
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: 'bad_code',
      },
      fetchImpl,
    )
    expect(result).toEqual({
      ok: true,
      purchaseUrl: 'https://whop.com/checkout/ch_2',
      checkoutId: 'ch_2',
      affiliateCodeDropped: true,
    })
    expect(bodies).toHaveLength(2)
    expect(bodies[0]).toMatchObject({ affiliate_code: 'bad_code' })
    expect(bodies[1]).not.toHaveProperty('affiliate_code')
    expect(bodies[1]).toMatchObject({
      variant_id: 'plan_pro',
      metadata: { shipfastUserId: USER_ID },
    })
  })

  it('enrols the creator as a store affiliate before creating the checkout', async () => {
    const urls: string[] = []
    const bodies: Array<Record<string, unknown>> = []
    const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(input))
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      if (String(input).endsWith('/affiliates'))
        return Response.json({ id: 'aff_1', status: 'active' })
      return Response.json({
        id: 'ch_3',
        purchase_url: 'https://whop.com/checkout/ch_3',
      })
    }
    const result = await createWhopCheckoutConfiguration(
      { ...ENV, WHOP_COMPANY_ID: 'biz_shipfast' },
      {
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: 'creator_one',
      },
      fetchImpl,
    )
    expect(result).toMatchObject({ ok: true, affiliateCodeDropped: false })
    expect(urls.map((url) => url.split('/').pop())).toEqual([
      'affiliates',
      'checkout_configurations',
    ])
    expect(bodies[0]).toEqual({
      company_id: 'biz_shipfast',
      user_identifier: 'creator_one',
    })
    expect(bodies[1]).toMatchObject({ affiliate_code: 'creator_one' })
  })

  it('still opens the checkout when enrolment fails', async () => {
    const fetchImpl = async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/affiliates')) throw new Error('timeout')
      return Response.json({
        id: 'ch_4',
        purchase_url: 'https://whop.com/checkout/ch_4',
      })
    }
    const result = await createWhopCheckoutConfiguration(
      { ...ENV, WHOP_COMPANY_ID: 'biz_shipfast' },
      {
        planId: 'plan_pro',
        userId: USER_ID,
        redirectUrl: 'https://ship-fast.ai/pricing?checkout=whop',
        affiliateCode: 'creator_one',
      },
      fetchImpl,
    )
    expect(result).toMatchObject({ ok: true, checkoutId: 'ch_4' })
  })

  it('does not retry a 4xx when no affiliate code was sent, nor a 401', async () => {
    let calls = 0
    const reject = (status: number) => async () => {
      calls += 1
      return Response.json({ error: 'nope' }, { status })
    }
    const input = {
      planId: 'plan_pro',
      userId: USER_ID,
      redirectUrl: 'https://ship-fast.ai/pricing',
    }
    expect(
      await createWhopCheckoutConfiguration(
        ENV,
        { ...input, affiliateCode: null },
        reject(400),
      ),
    ).toMatchObject({ ok: false, status: 502 })
    expect(calls).toBe(1)
    calls = 0
    expect(
      await createWhopCheckoutConfiguration(
        ENV,
        { ...input, affiliateCode: 'creator_one' },
        reject(401),
      ),
    ).toMatchObject({ ok: false, status: 502 })
    expect(calls).toBe(1)
  })

  it('uses the forwarded public host for the redirect URL', () => {
    const request = new Request('http://127.0.0.1:3000/api/checkout/start', {
      headers: { 'x-forwarded-host': 'ship-fast.ai' },
    })
    expect(whopRedirectUrl(request)).toBe(
      'https://ship-fast.ai/pricing?checkout=whop',
    )
  })
})

describe('checkout route', () => {
  it('routes a US buyer to Whop with metadata and the affiliate code', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('US'),
      ENV,
      fakeConvex('creator_one'),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      provider: 'whop',
      url: 'https://whop.com/checkout/ch_1',
      purchaseUrl: 'https://whop.com/checkout/ch_1',
      checkoutId: 'ch_1',
    })
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      variant_id: 'plan_pro',
      metadata: { shipfastUserId: USER_ID },
      redirect_url: 'https://ship-fast.ai/pricing?checkout=whop',
      affiliate_code: 'creator_one',
    })
  })

  it('omits affiliate_code for a user without a Whop affiliate source', async () => {
    const calls = mockFetch()
    await createCheckoutApiResponse(
      checkoutRequest('DE'),
      ENV,
      fakeConvex(null),
    )
    expect(JSON.parse(String(calls[0]?.init?.body))).not.toHaveProperty(
      'affiliate_code',
    )
  })

  it('ignores a client-sent gateway: razorpay from a non-India IP still routes to Whop', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('US', {
        mode: 'subscription',
        tier: 'pro',
        gateway: 'razorpay',
      }),
      ENV,
      fakeConvex(null),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ provider: 'whop' })
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.whop.com/api/v1/checkout_configurations',
    ])
  })

  it('ignores a client-sent gateway: whop from an India IP still routes to Razorpay', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('IN', {
        mode: 'subscription',
        tier: 'pro',
        gateway: 'whop',
      }),
      ENV,
      fakeConvex(null),
    )
    expect(await response.json()).toMatchObject({ provider: 'razorpay' })
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.razorpay.com/v1/subscriptions',
    ])
  })

  it('routes an Indian buyer to Razorpay', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('IN'),
      ENV,
      fakeConvex(null),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      provider: 'razorpay',
      subscriptionId: 'sub_rzp_1',
    })
    expect(calls.map((call) => call.url)).toEqual([
      'https://api.razorpay.com/v1/subscriptions',
    ])
  })

  it('routes a US buyer to Whop even when cf-ipcountry claims India', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('US', undefined, {
        'cf-ipcountry': 'IN',
        'x-country-code': 'IN',
      }),
      ENV,
      fakeConvex(null),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ provider: 'whop' })
    expect(calls.map((call) => call.url)).toEqual([
      expect.stringContaining('/checkout_configurations'),
    ])
  })

  it('requires sign-in before any Whop call', async () => {
    const calls = mockFetch()
    const request = new Request('https://ship-fast.ai/api/checkout/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-ipcountry': 'US' },
      body: JSON.stringify({ mode: 'subscription' }),
    })
    const response = await createCheckoutApiResponse(
      request,
      ENV,
      fakeConvex(null),
    )
    expect(response.status).toBe(401)
    expect(calls).toEqual([])
  })

  it('answers 503 when Whop is not configured', async () => {
    const calls = mockFetch()
    const response = await createCheckoutApiResponse(
      checkoutRequest('US'),
      { RAZORPAY_KEY_ID: 'x', RAZORPAY_KEY_SECRET: 'y' },
      fakeConvex(null),
    )
    expect(response.status).toBe(503)
    expect(calls).toEqual([])
  })
})
