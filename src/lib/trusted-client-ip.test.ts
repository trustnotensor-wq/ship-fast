import { describe, expect, it } from 'vite-plus/test'

import {
  getPeerAddress,
  isNonPublicAddress,
  resolveTrustedClientIp,
} from './trusted-client-ip'

function request(
  peer: string | undefined,
  headers: Record<string, string> = {},
) {
  const built = new Request('https://ship-fast.ai/', { headers })
  return peer ? Object.assign(built, { ip: peer }) : built
}

describe('resolveTrustedClientIp', () => {
  it('ignores X-Forwarded-For and X-Real-IP from an untrusted (public) peer', () => {
    expect(
      resolveTrustedClientIp(
        request('203.0.113.9', {
          'x-forwarded-for': '49.36.10.20',
          'x-real-ip': '49.36.10.21',
        }),
      ),
    ).toBe('203.0.113.9')
  })

  it('uses the rightmost non-private X-Forwarded-For entry from the local proxy', () => {
    // Traefik appends the address it saw; the left entry is client-supplied.
    expect(
      resolveTrustedClientIp(
        request('172.18.0.4', { 'x-forwarded-for': '1.2.3.4, 49.36.10.20' }),
      ),
    ).toBe('49.36.10.20')
    expect(
      resolveTrustedClientIp(
        request('127.0.0.1', { 'x-forwarded-for': '49.36.10.20, 10.0.0.7' }),
      ),
    ).toBe('49.36.10.20')
  })

  it('falls back to X-Real-IP from the proxy only when X-Forwarded-For is absent', () => {
    expect(
      resolveTrustedClientIp(
        request('172.18.0.4', { 'x-real-ip': '49.36.10.20' }),
      ),
    ).toBe('49.36.10.20')
  })

  it('returns null instead of guessing', () => {
    expect(resolveTrustedClientIp(request(undefined))).toBeNull()
    expect(resolveTrustedClientIp(request('172.18.0.4'))).toBeNull()
    expect(
      resolveTrustedClientIp(
        request('172.18.0.4', { 'x-forwarded-for': 'not-an-ip' }),
      ),
    ).toBeNull()
    expect(
      resolveTrustedClientIp(
        request('172.18.0.4', { 'x-forwarded-for': '192.168.1.5' }),
      ),
    ).toBeNull()
    expect(
      resolveTrustedClientIp(
        request('::1', { 'x-forwarded-for': '1.2.3.4, garbage' }),
      ),
    ).toBeNull()
  })

  it('reads the node socket before request.ip and unwraps IPv4-mapped peers', () => {
    const built = new Request('https://ship-fast.ai/')
    Object.assign(built, {
      ip: '8.8.4.4',
      runtime: {
        node: { req: { socket: { remoteAddress: '::ffff:49.36.10.20' } } },
      },
    })
    expect(getPeerAddress(built)).toBe('49.36.10.20')
  })
})

describe('isNonPublicAddress', () => {
  it('flags loopback, private, CGNAT, link-local and unique-local addresses', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.1',
      '100.64.0.1',
      '169.254.1.1',
      '::1',
      'fd12:3456::1',
      'fe80::1',
    ]) {
      expect(isNonPublicAddress(address)).toBe(true)
    }
  })

  it('treats public addresses as public', () => {
    for (const address of [
      '8.8.8.8',
      '172.32.0.1',
      '49.36.10.20',
      '2a00:1450::1',
    ]) {
      expect(isNonPublicAddress(address)).toBe(false)
    }
  })
})
