import { describe, expect, it } from 'vite-plus/test'

import { createIpCountryLookup } from '@/lib/ip-country'

import { resolvePaymentGateway, resolveRequestCountry } from './payment-routing'

/**
 * Practical routing test: the real GeoLite2-Country database, the real IP
 * lookup, and the real gateway decision. Only the TCP peer and the headers are
 * set, the way the Nitro runtime exposes them. Run it against a copy of the
 * production database:
 *
 *   GEOIP_TEST_DB_PATH=/path/GeoLite2-Country.mmdb vp test run <this file>
 *
 * Without the variable the suite is skipped (no database, nothing to prove).
 */
const DB_PATH = process.env.GEOIP_TEST_DB_PATH?.trim()

/** Same shape the runtime exposes: node socket peer, optional `request.ip`. */
function requestFrom(
  peer: string,
  headers: Record<string, string> = {},
): Request {
  const built = new Request('https://staging.ship-fast.ai/api/checkout', {
    method: 'POST',
    headers,
  })
  return Object.assign(built, {
    runtime: { node: { req: { socket: { remoteAddress: peer } } } },
  })
}

const lookup = DB_PATH
  ? createIpCountryLookup({ dbPath: () => DB_PATH })
  : undefined

async function gatewayFor(request: Request): Promise<string> {
  if (!lookup) throw new Error('GEOIP_TEST_DB_PATH is not set')
  const country = await resolveRequestCountry(request, lookup)
  return resolvePaymentGateway(country)
}

describe.skipIf(!DB_PATH)(
  'payment gateway routing with the real GeoLite database',
  () => {
    it('a public client is routed by its own address, and a spoofed X-Forwarded-For is ignored', async () => {
      // An Indian client claims to be American: still Razorpay.
      expect(
        await gatewayFor(
          requestFrom('49.36.10.20', { 'x-forwarded-for': '8.8.8.8' }),
        ),
      ).toBe('razorpay')
      // An American client claims to be Indian: still Whop.
      expect(
        await gatewayFor(
          requestFrom('8.8.8.8', { 'x-forwarded-for': '49.36.10.20' }),
        ),
      ).toBe('whop')
    })

    it('behind the local proxy, the rightmost public X-Forwarded-For entry decides', async () => {
      // Traefik on the docker network (private peer) appends the real client.
      expect(
        await gatewayFor(
          requestFrom('172.18.0.4', {
            'x-forwarded-for': '8.8.8.8, 49.36.10.20',
          }),
        ),
      ).toBe('razorpay')
      // A client-supplied leftmost Indian entry does not beat the appended US one.
      expect(
        await gatewayFor(
          requestFrom('172.18.0.4', {
            'x-forwarded-for': '49.36.10.20, 8.8.8.8',
          }),
        ),
      ).toBe('whop')
    })

    it('IPv4-mapped IPv6 peers resolve like IPv4', async () => {
      expect(await gatewayFor(requestFrom('::ffff:49.36.10.20'))).toBe(
        'razorpay',
      )
    })

    it('an IPv6 public client resolves to its real country', async () => {
      expect(await gatewayFor(requestFrom('2a00:1450::1'))).toBe('whop')
    })

    it('unknown, private-only and malformed addresses fall back to Whop', async () => {
      expect(await gatewayFor(requestFrom('127.0.0.1'))).toBe('whop')
      expect(
        await gatewayFor(
          requestFrom('172.18.0.4', { 'x-forwarded-for': 'not-an-ip' }),
        ),
      ).toBe('whop')
      expect(
        await gatewayFor(
          requestFrom('172.18.0.4', { 'x-forwarded-for': '192.168.1.5' }),
        ),
      ).toBe('whop')
    })
  },
)
