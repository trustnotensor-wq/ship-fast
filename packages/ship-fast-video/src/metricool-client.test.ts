import { describe, expect, it } from 'vite-plus/test'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'

import {
  assertMetricoolReady,
  createConvexTokenSource,
  createMcpCaller,
  matchScheduledPosts,
  parseMetricoolScheduledPosts,
  readLegacySeed,
  type AccessTokenSource,
  type ConvexCaller,
  type LegacySeed,
} from './metricool-client'

/**
 * Token selection + 401 retry for the Metricool MCP client. Everything is
 * injected (fetch, token source, Convex caller) so these run under both
 * `bun test` and vitest without global stubs.
 */

type Call = { auth: string; body: string }

const fetchReturning = (statuses: number[], calls: Call[]): typeof fetch =>
  Object.assign(
    async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      calls.push({
        auth: headers['X-Mc-Auth']
          ? `static:${headers['X-Mc-Auth']}`
          : (headers.Authorization ?? ''),
        body: String(init?.body),
      })
      const status = statuses[calls.length - 1] ?? 200
      return status === 200
        ? Response.json({ jsonrpc: '2.0', id: 1, result: { ok: true } })
        : new Response('unauthorized', { status })
    },
    { preconnect: () => undefined },
  ) as typeof fetch

const fakeSource = (
  tokens: string[],
  seen: (string | undefined)[],
): AccessTokenSource => ({
  getAccessToken: async (rejected) => {
    seen.push(rejected)
    return tokens[seen.length - 1] ?? 'exhausted'
  },
})

describe('createMcpCaller', () => {
  it('prefers the static METRICOOL_API_TOKEN and never asks Convex', async () => {
    const calls: Call[] = []
    let asked = false
    const call = createMcpCaller({
      fetchImpl: fetchReturning([200], calls),
      staticToken: () => 'static-1',
      tokenSource: () => {
        asked = true
        return fakeSource([], [])
      },
    })
    expect(await call('tools/list')).toEqual({ ok: true })
    expect(calls.map((c) => c.auth)).toEqual(['static:static-1'])
    expect(asked).toBe(false)
  })

  it('uses the Convex access token as a Bearer when no static token', async () => {
    const calls: Call[] = []
    const seen: (string | undefined)[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([200], calls),
      staticToken: () => null,
      tokenSource: () => fakeSource(['at-1'], seen),
    })
    await call('tools/list')
    expect(calls.map((c) => c.auth)).toEqual(['Bearer at-1'])
    expect(seen).toEqual([undefined])
  })

  it('on 401 forces exactly one rotation with the rejected token, then retries', async () => {
    const calls: Call[] = []
    const seen: (string | undefined)[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([401, 200], calls),
      staticToken: () => null,
      tokenSource: () => fakeSource(['at-old', 'at-new'], seen),
    })
    expect(await call('tools/call', { name: 'x' })).toEqual({ ok: true })
    expect(calls.map((c) => c.auth)).toEqual(['Bearer at-old', 'Bearer at-new'])
    expect(seen).toEqual([undefined, 'at-old'])
  })

  it('a second 401 fails loudly instead of looping', async () => {
    const calls: Call[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([401, 401, 200], calls),
      staticToken: () => null,
      tokenSource: () => fakeSource(['a', 'b', 'c'], []),
    })
    await expect(call('tools/list')).rejects.toThrow('HTTP 401')
    expect(calls).toHaveLength(2)
  })

  it('static token 401 is not retried', async () => {
    const calls: Call[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([401], calls),
      staticToken: () => 'static-1',
    })
    await expect(call('tools/list')).rejects.toThrow(
      'X-Mc-Auth static token rejected',
    )
    expect(calls).toHaveLength(1)
  })
})

type FreshResponse = Awaited<ReturnType<ConvexCaller['action']>>

const fakeConvex = (responses: FreshResponse[]) => {
  const actions: { rejectedAccessToken?: string }[] = []
  const seeds: (LegacySeed & { mode: string })[] = []
  const convex: ConvexCaller = {
    action: async (_name, args) => {
      actions.push({ rejectedAccessToken: args.rejectedAccessToken })
      const next = responses.shift()
      if (!next) throw new Error('no more responses')
      return next
    },
    mutation: async (_name, args) => {
      const { secret: _secret, ...rest } = args
      seeds.push(rest)
      return { seeded: true, version: 1 }
    },
  }
  return { convex, actions, seeds }
}

const HOUR = 60 * 60 * 1000

describe('createConvexTokenSource', () => {
  it('caches the access token until 5 minutes before expiry', async () => {
    let clock = 0
    const { convex, actions } = fakeConvex([
      { status: 'ok', accessToken: 'at-1', expiresAt: HOUR, version: 2 },
      { status: 'ok', accessToken: 'at-2', expiresAt: 2 * HOUR, version: 3 },
    ])
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      now: () => clock,
    })
    expect(await source.getAccessToken()).toBe('at-1')
    clock = HOUR - 6 * 60 * 1000
    expect(await source.getAccessToken()).toBe('at-1')
    clock = HOUR - 4 * 60 * 1000
    expect(await source.getAccessToken()).toBe('at-2')
    expect(actions).toHaveLength(2)
  })

  it('dedupes concurrent callers onto one Convex round-trip', async () => {
    const { convex, actions } = fakeConvex([
      { status: 'ok', accessToken: 'at-1', expiresAt: HOUR, version: 2 },
    ])
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      now: () => 0,
    })
    const tokens = await Promise.all(
      [1, 2, 3].map(() => source.getAccessToken()),
    )
    expect(tokens).toEqual(['at-1', 'at-1', 'at-1'])
    expect(actions).toHaveLength(1)
  })

  it('passes the rejected token through to Convex and bypasses the cache', async () => {
    const { convex, actions } = fakeConvex([
      { status: 'ok', accessToken: 'at-1', expiresAt: HOUR, version: 2 },
      { status: 'ok', accessToken: 'at-2', expiresAt: HOUR, version: 3 },
    ])
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      now: () => 0,
    })
    await source.getAccessToken()
    expect(await source.getAccessToken('at-1')).toBe('at-2')
    expect(actions[1]).toEqual({ rejectedAccessToken: 'at-1' })
    expect(await source.getAccessToken()).toBe('at-2')
    expect(actions).toHaveLength(2)
  })

  it('does not read a legacy seed when the Convex row is already seeded', async () => {
    const { convex, seeds } = fakeConvex([
      { status: 'ok', accessToken: 'at-live', expiresAt: HOUR, version: 2 },
    ])
    let readSeedCalls = 0
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      readSeed: async () => {
        readSeedCalls += 1
        return { refreshToken: 'rt-legacy', clientId: 'c' }
      },
    })

    expect(await source.getAccessToken()).toBe('at-live')
    expect(readSeedCalls).toBe(0)
    expect(seeds).toEqual([])
  })

  it('seeds an empty Convex row from the legacy source once, ifEmpty only', async () => {
    const { convex, seeds } = fakeConvex([
      { status: 'not_seeded' },
      { status: 'ok', accessToken: 'at-1', expiresAt: HOUR, version: 2 },
    ])
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      now: () => 0,
      readSeed: async () => ({ refreshToken: 'rt-file', clientId: 'c' }),
    })
    expect(await source.getAccessToken()).toBe('at-1')
    expect(seeds).toEqual([
      { mode: 'ifEmpty', refreshToken: 'rt-file', clientId: 'c' },
    ])
  })

  it('empty row and no legacy source → actionable error', async () => {
    const { convex } = fakeConvex([{ status: 'not_seeded' }])
    const source = createConvexTokenSource({
      convex,
      secret: 's',
      readSeed: async () => null,
    })
    await expect(source.getAccessToken()).rejects.toThrow(
      'metricool:oauth-connect',
    )
  })
})

describe('readLegacySeed', () => {
  it('ignores the shared session volume', async () => {
    const locations: string[] = []
    const seed = await readLegacySeed(undefined, async (location) => {
      locations.push(location)
      if (location === '/app/sessions/.metricool-token.json') {
        return JSON.stringify({
          refreshToken: 'rt-shared',
          clientId: 'c-shared',
        })
      }
      throw new Error('ENOENT')
    })

    expect(seed).toBeNull()
    expect(locations).not.toContain('/app/sessions/.metricool-token.json')
  })

  it('reads the first valid local token file', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'metricool-seed-'))
    const file = path.join(dir, 'token.json')
    await fs.writeFile(
      file,
      JSON.stringify({
        accessToken: 'a',
        refreshToken: 'rt-file',
        clientId: 'c',
        expiresAt: 5,
      }),
    )
    const seed = await readLegacySeed([path.join(dir, 'missing.json'), file])
    expect(seed).toEqual({
      accessToken: 'a',
      refreshToken: 'rt-file',
      clientId: 'c',
      expiresAt: 5,
    })
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('a METRICOOL_OAUTH_REFRESH_TOKEN env var no longer seeds the chain', async () => {
    const saved = {
      refresh: process.env.METRICOOL_OAUTH_REFRESH_TOKEN,
      client: process.env.METRICOOL_OAUTH_CLIENT_ID,
    }
    process.env.METRICOOL_OAUTH_REFRESH_TOKEN = 'rt-env'
    process.env.METRICOOL_OAUTH_CLIENT_ID = 'c-env'
    try {
      expect(await readLegacySeed([])).toBeNull()

      // And an empty Convex row therefore fails with the connect hint
      // instead of seeding from env.
      const { convex, seeds } = fakeConvex([{ status: 'not_seeded' }])
      const source = createConvexTokenSource({
        convex,
        secret: 's',
        readSeed: () => readLegacySeed([]),
      })
      await expect(source.getAccessToken()).rejects.toThrow(
        'metricool:oauth-connect',
      )
      expect(seeds).toEqual([])
    } finally {
      if (saved.refresh === undefined)
        delete process.env.METRICOOL_OAUTH_REFRESH_TOKEN
      else process.env.METRICOOL_OAUTH_REFRESH_TOKEN = saved.refresh
      if (saved.client === undefined)
        delete process.env.METRICOOL_OAUTH_CLIENT_ID
      else process.env.METRICOOL_OAUTH_CLIENT_ID = saved.client
    }
  })
})

describe('createMcpCaller auth-mode log', () => {
  it('logs the auth mode once, not per call', async () => {
    const logs: string[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([200, 200, 200], []),
      staticToken: () => null,
      tokenSource: () => fakeSource(['a', 'b', 'c'], []),
      log: (message) => logs.push(message),
    })
    await call('tools/list')
    await call('tools/list')
    await call('tools/list')
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('oauth')
  })

  it('names static mode when METRICOOL_API_TOKEN is in use', async () => {
    const logs: string[] = []
    const call = createMcpCaller({
      fetchImpl: fetchReturning([200], []),
      staticToken: () => 'static-1',
      log: (message) => logs.push(message),
    })
    await call('tools/list')
    expect(logs).toEqual([expect.stringContaining('static')])
  })
})

describe('assertMetricoolReady', () => {
  const brand = {
    id: 1,
    userId: 2,
    label: 'Ship Fast',
    timezone: 'UTC',
    networksData: {},
  }

  it('resolves when a token is issued and brands are readable', async () => {
    const seen: (string | undefined)[] = []
    let brandsCalls = 0
    await expect(
      assertMetricoolReady({
        staticToken: () => null,
        tokenSource: () => fakeSource(['at-1'], seen),
        listBrands: async () => {
          brandsCalls += 1
          return [brand]
        },
      }),
    ).resolves.toBeUndefined()
    expect(seen).toEqual([undefined])
    expect(brandsCalls).toBe(1)
  })

  it('fails clearly when Convex cannot issue a token (dead chain)', async () => {
    let brandsCalls = 0
    await expect(
      assertMetricoolReady({
        staticToken: () => null,
        tokenSource: () => ({
          getAccessToken: async () => {
            throw new Error(
              'Metricool refresh chain is dead (invalid_grant) — re-auth required',
            )
          },
        }),
        listBrands: async () => {
          brandsCalls += 1
          return [brand]
        },
      }),
    ).rejects.toThrow(/^Metricool not ready: .*re-auth required/u)
    expect(brandsCalls).toBe(0)
  })

  it('fails when getBrands is rejected or returns no brands', async () => {
    await expect(
      assertMetricoolReady({
        staticToken: () => null,
        tokenSource: () => fakeSource(['at-1'], []),
        listBrands: async () => {
          throw new Error('Metricool MCP tools/call HTTP 401: unauthorized')
        },
      }),
    ).rejects.toThrow('Metricool not ready: Metricool MCP tools/call HTTP 401')
    await expect(
      assertMetricoolReady({
        staticToken: () => null,
        tokenSource: () => fakeSource(['at-1'], []),
        listBrands: async () => [],
      }),
    ).rejects.toThrow(
      'Metricool not ready: the Metricool account has no brands',
    )
  })
})

// Exact getScheduledPosts tool result returned by the hosted Metricool MCP on
// 2026-11-06 for a verify-mode draft (trimmed to the fields we read). This is
// the runtime artifact under test: the Oct 25 parser expected
// `{"data":{"data":[…]}}` and rejected it.
const LIVE_SCHEDULED_POSTS_TEXT = JSON.stringify({
  data: [
    {
      id: 418611681,
      publicationDate: {
        dateTime: '2026-12-06T13:16:00',
        timezone: 'Asia/Katmandu',
      },
      text: 'Family bakery in Pokhara with cakes and fresh bread now has a stunning website.',
      providers: [
        { network: 'facebook', status: 'PENDING' },
        { network: 'instagram', status: 'PENDING' },
        { network: 'linkedin', status: 'PENDING' },
        { network: 'youtube', status: 'PENDING' },
      ],
      media: [
        'https://static.metricool.com/planner/202611/6906940-file-4714842225725091270.mp4',
      ],
      autoPublish: false,
      draft: true,
    },
  ],
})

describe('scheduled-post read-back against the live response shape', () => {
  it('parses the top-level data array the hosted MCP returns', () => {
    const posts = parseMetricoolScheduledPosts({
      content: [{ type: 'text', text: LIVE_SCHEDULED_POSTS_TEXT }],
    })
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ id: 418611681, draft: true })
  })

  it('still accepts the nested data.data shape', () => {
    const nested = JSON.stringify({
      data: JSON.parse(LIVE_SCHEDULED_POSTS_TEXT),
    })
    expect(
      parseMetricoolScheduledPosts({
        content: [{ type: 'text', text: nested }],
      }),
    ).toHaveLength(1)
  })

  it('matches at minute precision (Metricool drops the seconds)', () => {
    const posts = parseMetricoolScheduledPosts({
      content: [{ type: 'text', text: LIVE_SCHEDULED_POSTS_TEXT }],
    })
    const expected = {
      dateTime: '2026-12-06T13:16:47',
      timezone: 'Asia/Katmandu',
      text: 'Family bakery in Pokhara with cakes and fresh bread now has a stunning website.',
      networks: ['youtube', 'instagram', 'facebook', 'linkedin'],
    }
    expect(matchScheduledPosts(posts, expected)).toHaveLength(1)
    expect(
      matchScheduledPosts(posts, {
        ...expected,
        dateTime: '2026-12-06T13:17:00',
      }),
    ).toHaveLength(0)
  })
})
