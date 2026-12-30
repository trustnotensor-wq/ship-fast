import { describe, expect, it, vi } from 'vite-plus/test'

import {
  createIpCountryLookup,
  resolveGeoliteDbPath,
  type CountryReader,
} from './ip-country'

const reader = (table: Record<string, unknown>): CountryReader => ({
  get: ((ip: string) => table[ip] ?? null) as CountryReader['get'],
})

describe('createIpCountryLookup', () => {
  it('maps a public IP to its ISO country code', async () => {
    const openReader = vi.fn(async () =>
      reader({
        '49.36.10.20': { country: { iso_code: 'IN' } },
        '8.8.8.8': { country: { iso_code: 'us' } },
        '9.9.9.9': { registered_country: { iso_code: 'CH' } },
      }),
    )
    const lookup = createIpCountryLookup({
      dbPath: () => '/geo.mmdb',
      openReader,
    })
    expect(await lookup('49.36.10.20')).toBe('IN')
    expect(await lookup('8.8.8.8')).toBe('US')
    // A registered country is not a location: do not guess from it.
    expect(await lookup('9.9.9.9')).toBeNull()
    expect(await lookup('1.1.1.1')).toBeNull()
    expect(openReader).toHaveBeenCalledTimes(1)
    expect(openReader).toHaveBeenCalledWith('/geo.mmdb')
  })

  it('returns null for private, unknown and malformed addresses without touching the database', async () => {
    const openReader = vi.fn(async () => reader({}))
    const lookup = createIpCountryLookup({ openReader })
    for (const ip of [
      '10.0.0.1',
      '127.0.0.1',
      '::1',
      'unknown',
      '',
      null,
      undefined,
    ]) {
      expect(await lookup(ip)).toBeNull()
    }
    expect(openReader).not.toHaveBeenCalled()
  })

  it('returns null when the database is missing and retries after a minute', async () => {
    let clock = 0
    let available = false
    const openReader = vi.fn(async () => {
      if (!available) throw new Error('ENOENT: no such file')
      return reader({ '8.8.8.8': { country: { iso_code: 'US' } } })
    })
    const lookup = createIpCountryLookup({ openReader, now: () => clock })

    expect(await lookup('8.8.8.8')).toBeNull()
    available = true
    clock = 30_000
    expect(await lookup('8.8.8.8')).toBeNull()
    expect(openReader).toHaveBeenCalledTimes(1)

    clock = 61_000
    expect(await lookup('8.8.8.8')).toBe('US')
    expect(openReader).toHaveBeenCalledTimes(2)
  })

  it('returns null when the reader throws on a lookup', async () => {
    const lookup = createIpCountryLookup({
      openReader: async () => ({
        get: () => {
          throw new Error('corrupt')
        },
      }),
    })
    expect(await lookup('8.8.8.8')).toBeNull()
  })
})

describe('resolveGeoliteDbPath', () => {
  it('uses MAXMIND_DB_PATH when set and a repo-relative default otherwise', () => {
    expect(resolveGeoliteDbPath({ MAXMIND_DB_PATH: ' /geoip/c.mmdb ' })).toBe(
      '/geoip/c.mmdb',
    )
    expect(resolveGeoliteDbPath({})).toMatch(
      /data\/geoip\/GeoLite2-Country\.mmdb$/,
    )
  })
})
