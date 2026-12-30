import { describe, expect, test } from 'bun:test'

import {
  alertKindForFailure,
  alertKindForHealth,
  buildMetricoolAlert,
  canCommitRotation,
  classifyRefreshFailure,
  ensureFreshMetricoolToken,
  isAccessTokenFresh,
  isLeaseHeldByOther,
  MetricoolAuthError,
  metricoolDeploymentFromUrl,
  MetricoolRefreshError,
  refreshAtMetricool,
  refreshFailurePatch,
  REFRESH_LEASE_MS,
  shouldAlert,
  shouldAlertNotSeeded,
  summarizeMetricoolHealth,
  ALERT_THROTTLE_MS,
  NOT_SEEDED_ALERT_THROTTLE_MS,
  STALE_AFTER_MS,
  TRANSIENT_ALERT_THRESHOLD,
  type EnsureFreshDeps,
  type MetricoolAuthRow,
} from './metricool_auth_helpers'

/**
 * Metricool rotates the refresh token on every use. These tests drive the
 * single-writer loop against an in-memory store whose lease/commit semantics
 * mirror convex/metricoolAuth.ts, and a fake token endpoint that — like the
 * real one — rejects any refresh token that was already consumed.
 */

const HOUR = 60 * 60 * 1000

const makeWorld = (initial: Partial<MetricoolAuthRow> = {}) => {
  let clock = 1_000_000
  let row: MetricoolAuthRow | null = {
    accessToken: 'at-0',
    refreshToken: 'rt-0',
    clientId: 'client',
    expiresAt: clock - 1, // expired
    updatedAt: clock,
    version: 1,
    ...initial,
  }
  let liveRefreshToken = row.refreshToken
  let issued = 0
  const refreshCalls: string[] = []

  const endpoint = async (input: { refreshToken: string }) => {
    refreshCalls.push(input.refreshToken)
    if (input.refreshToken !== liveRefreshToken) {
      throw new MetricoolRefreshError('invalid_grant', 400)
    }
    issued += 1
    liveRefreshToken = `rt-${issued}`
    return {
      accessToken: `at-${issued}`,
      refreshToken: liveRefreshToken,
      expiresAt: clock + HOUR,
    }
  }

  const depsFor = (
    holderId: string,
    overrides: Partial<EnsureFreshDeps> = {},
  ): EnsureFreshDeps => ({
    holderId,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms
      await Promise.resolve()
    },
    readRow: async () => (row ? { ...row } : null),
    acquireLease: async (id) => {
      if (!row) return { acquired: false, row: null }
      if (isLeaseHeldByOther(row, id, clock))
        return { acquired: false, row: { ...row } }
      row = { ...row, leaseHolder: id, leaseUntil: clock + REFRESH_LEASE_MS }
      return { acquired: true, row: { ...row } }
    },
    commit: async (input) => {
      if (!row) return { committed: false, row: null }
      if (!canCommitRotation(row, input.expectedVersion))
        return { committed: false, row: { ...row } }
      const release = row.leaseHolder === input.holderId
      row = {
        ...row,
        accessToken: input.accessToken,
        refreshToken: input.refreshToken,
        expiresAt: input.expiresAt,
        version: row.version + 1,
        updatedAt: clock,
        lastError: undefined,
        consecutiveFailures: undefined,
        deadAt: undefined,
        deadReason: undefined,
        ...(release ? { leaseHolder: undefined, leaseUntil: undefined } : {}),
      }
      return { committed: true, row: { ...row } }
    },
    releaseLease: async ({ holderId: id, failure }) => {
      if (!row) return
      row = {
        ...row,
        ...(row.leaseHolder === id
          ? { leaseHolder: undefined, leaseUntil: undefined }
          : {}),
        ...(failure ? refreshFailurePatch(row, failure, clock) : {}),
      }
    },
    refresh: endpoint,
    ...overrides,
  })

  return {
    depsFor,
    refreshCalls,
    getRow: () => row,
    setRow: (next: MetricoolAuthRow | null) => {
      row = next
    },
    advance: (ms: number) => {
      clock += ms
    },
    now: () => clock,
  }
}

describe('pure decisions', () => {
  test('access token freshness honours the 5 minute margin', () => {
    expect(
      isAccessTokenFresh({ accessToken: 'a', expiresAt: 10 * 60_000 }, 0),
    ).toBe(true)
    expect(
      isAccessTokenFresh({ accessToken: 'a', expiresAt: 4 * 60_000 }, 0),
    ).toBe(false)
    expect(
      isAccessTokenFresh({ accessToken: '', expiresAt: 99 * HOUR }, 0),
    ).toBe(false)
  })

  test('lease is held by other only while unexpired and not ours', () => {
    expect(
      isLeaseHeldByOther({ leaseHolder: 'a', leaseUntil: 10 }, 'b', 5),
    ).toBe(true)
    expect(
      isLeaseHeldByOther({ leaseHolder: 'a', leaseUntil: 10 }, 'a', 5),
    ).toBe(false)
    expect(
      isLeaseHeldByOther({ leaseHolder: 'a', leaseUntil: 10 }, 'b', 10),
    ).toBe(false)
    expect(isLeaseHeldByOther({}, 'b', 5)).toBe(false)
  })

  test('CAS commits only on the expected version', () => {
    expect(canCommitRotation({ version: 3 }, 3)).toBe(true)
    expect(canCommitRotation({ version: 4 }, 3)).toBe(false)
  })

  test('alerts are throttled to one per hour', () => {
    expect(shouldAlert(null, 0)).toBe(true)
    expect(shouldAlert({ lastAlertAt: 0 }, ALERT_THROTTLE_MS - 1)).toBe(false)
    expect(shouldAlert({ lastAlertAt: 0 }, ALERT_THROTTLE_MS)).toBe(true)
  })
})

describe('ensureFreshMetricoolToken', () => {
  test('returns not_seeded when the row is empty', async () => {
    const world = makeWorld()
    world.setRow(null)
    expect(await ensureFreshMetricoolToken(world.depsFor('w1'))).toEqual({
      status: 'not_seeded',
    })
  })

  test('fresh token is returned without touching Metricool', async () => {
    const world = makeWorld()
    world.setRow({ ...world.getRow()!, expiresAt: world.now() + HOUR })
    const res = await ensureFreshMetricoolToken(world.depsFor('w1'))
    expect(res).toMatchObject({
      status: 'ok',
      refreshed: false,
      token: { accessToken: 'at-0' },
    })
    expect(world.refreshCalls).toEqual([])
  })

  test('expired token is refreshed once and the rotated chain is committed', async () => {
    const world = makeWorld()
    const res = await ensureFreshMetricoolToken(world.depsFor('w1'))
    expect(res).toMatchObject({
      status: 'ok',
      refreshed: true,
      token: { accessToken: 'at-1', version: 2 },
    })
    expect(world.getRow()).toMatchObject({
      refreshToken: 'rt-1',
      version: 2,
      leaseHolder: undefined,
    })
  })

  test('concurrent callers rotate the chain exactly once (no invalid_grant)', async () => {
    const world = makeWorld()
    const results = await Promise.all(
      ['w1', 'w2', 'w3', 'w4'].map((id) =>
        ensureFreshMetricoolToken(world.depsFor(id)),
      ),
    )
    expect(world.refreshCalls).toEqual(['rt-0'])
    for (const r of results) {
      expect(r).toMatchObject({ status: 'ok', token: { accessToken: 'at-1' } })
    }
    expect(world.getRow()!.refreshToken).toBe('rt-1')
  })

  test('waits for another holder instead of refreshing concurrently', async () => {
    const world = makeWorld()
    world.setRow({
      ...world.getRow()!,
      leaseHolder: 'other',
      leaseUntil: world.now() + REFRESH_LEASE_MS,
    })
    let polls = 0
    const deps = world.depsFor('w1', {
      sleep: async (ms) => {
        polls += 1
        world.advance(ms)
        if (polls === 3) {
          // the other holder finishes its rotation
          world.setRow({
            ...world.getRow()!,
            accessToken: 'at-other',
            refreshToken: 'rt-other',
            expiresAt: world.now() + HOUR,
            version: 2,
            leaseHolder: undefined,
            leaseUntil: undefined,
          })
        }
      },
    })
    const res = await ensureFreshMetricoolToken(deps)
    expect(res).toMatchObject({
      status: 'ok',
      refreshed: false,
      token: { accessToken: 'at-other' },
    })
    expect(world.refreshCalls).toEqual([])
  })

  test('takes over an expired lease from a crashed holder', async () => {
    const world = makeWorld()
    world.setRow({
      ...world.getRow()!,
      leaseHolder: 'crashed',
      leaseUntil: world.now() + 2000,
    })
    const res = await ensureFreshMetricoolToken(world.depsFor('w1'))
    expect(res).toMatchObject({
      status: 'ok',
      refreshed: true,
      token: { accessToken: 'at-1' },
    })
  })

  test('bounded wait: throws when the other holder never finishes', async () => {
    const world = makeWorld()
    world.setRow({
      ...world.getRow()!,
      leaseHolder: 'stuck',
      leaseUntil: Number.MAX_SAFE_INTEGER,
    })
    await expect(
      ensureFreshMetricoolToken(world.depsFor('w1'), {
        waitForOtherHolderMs: 5000,
      }),
    ).rejects.toThrow('Timed out waiting')
    expect(world.refreshCalls).toEqual([])
  })

  test('rejectedAccessToken forces one rotation when it is the stored token', async () => {
    const world = makeWorld()
    world.setRow({ ...world.getRow()!, expiresAt: world.now() + HOUR })
    const res = await ensureFreshMetricoolToken(world.depsFor('w1'), {
      rejectedAccessToken: 'at-0',
    })
    expect(res).toMatchObject({
      refreshed: true,
      token: { accessToken: 'at-1' },
    })
    expect(world.refreshCalls).toEqual(['rt-0'])
  })

  test('rejectedAccessToken that is already stale returns the stored token without rotating', async () => {
    const world = makeWorld()
    world.setRow({
      ...world.getRow()!,
      accessToken: 'at-new',
      expiresAt: world.now() + HOUR,
    })
    const res = await ensureFreshMetricoolToken(world.depsFor('w1'), {
      rejectedAccessToken: 'at-old',
    })
    expect(res).toMatchObject({
      refreshed: false,
      token: { accessToken: 'at-new' },
    })
    expect(world.refreshCalls).toEqual([])
  })

  test('force (keep-alive) rotates even a fresh token', async () => {
    const world = makeWorld()
    world.setRow({ ...world.getRow()!, expiresAt: world.now() + HOUR })
    const res = await ensureFreshMetricoolToken(world.depsFor('cron'), {
      force: true,
    })
    expect(res).toMatchObject({ refreshed: true, token: { version: 2 } })
  })

  test('refresh failure records the error, releases the lease and throws', async () => {
    const world = makeWorld()
    const deps = world.depsFor('w1', {
      refresh: async () => {
        throw new MetricoolRefreshError('invalid_grant', 400)
      },
    })
    await expect(ensureFreshMetricoolToken(deps)).rejects.toThrow(
      'invalid_grant',
    )
    expect(world.getRow()).toMatchObject({
      leaseHolder: undefined,
      lastError: 'invalid_grant',
      version: 1,
    })
  })

  test('stale CAS never overwrites a newer chain', async () => {
    const world = makeWorld()
    const deps = world.depsFor('w1', {
      refresh: async (input) => {
        // While we are at Metricool, an operator re-seeds via oauth-connect.
        world.setRow({
          ...world.getRow()!,
          accessToken: 'at-reseed',
          refreshToken: 'rt-reseed',
          expiresAt: world.now() + HOUR,
          version: 7,
        })
        return {
          accessToken: `x-${input.refreshToken}`,
          refreshToken: 'rt-stale',
          expiresAt: world.now() + HOUR,
        }
      },
    })
    const res = await ensureFreshMetricoolToken(deps)
    expect(world.getRow()).toMatchObject({
      refreshToken: 'rt-reseed',
      version: 7,
    })
    expect(res).toMatchObject({ token: { accessToken: 'at-reseed' } })
  })
})

describe('refreshAtMetricool', () => {
  const asFetch = (
    impl: (url: string, init?: RequestInit) => Promise<Response>,
  ): typeof fetch =>
    Object.assign(impl, { preconnect: () => undefined }) as typeof fetch

  test('posts a refresh_token grant and maps the rotated pair', async () => {
    let body = ''
    const fetchImpl = asFetch(async (_url, init) => {
      body = String(init?.body)
      return Response.json({
        access_token: 'A',
        refresh_token: 'R2',
        expires_in: 100,
      })
    })
    const res = await refreshAtMetricool(
      { refreshToken: 'R1', clientId: 'C', now: 0 },
      fetchImpl,
    )
    expect(res).toEqual({
      accessToken: 'A',
      refreshToken: 'R2',
      expiresAt: 100_000,
    })
    expect(new URLSearchParams(body).get('grant_type')).toBe('refresh_token')
    expect(new URLSearchParams(body).get('refresh_token')).toBe('R1')
  })

  test('HTTP error surfaces status', async () => {
    const fetchImpl = asFetch(
      async () => new Response('{"error":"invalid_grant"}', { status: 400 }),
    )
    await expect(
      refreshAtMetricool(
        { refreshToken: 'R1', clientId: 'C', now: 0 },
        fetchImpl,
      ),
    ).rejects.toThrow('HTTP 400')
  })
})

const failingRefresh =
  (status: number, body: string): EnsureFreshDeps['refresh'] =>
  async () => {
    throw new MetricoolRefreshError(
      `Metricool token refresh failed: HTTP ${status} — ${body}`,
      status,
      body,
    )
  }

describe('refresh failure classification', () => {
  test('invalid_grant / invalid_client on 400/401 is dead', () => {
    expect(classifyRefreshFailure(400, '{"error":"invalid_grant"}')).toBe(
      'dead',
    )
    expect(classifyRefreshFailure(401, '{"error":"invalid_client"}')).toBe(
      'dead',
    )
  })

  test('5xx, 429, other 400s and network failures are transient', () => {
    expect(classifyRefreshFailure(500, '{"error":"invalid_grant"}')).toBe(
      'transient',
    )
    expect(classifyRefreshFailure(503, 'upstream down')).toBe('transient')
    expect(classifyRefreshFailure(429, 'slow down')).toBe('transient')
    expect(classifyRefreshFailure(400, '{"error":"invalid_request"}')).toBe(
      'transient',
    )
    expect(classifyRefreshFailure(undefined, 'fetch failed')).toBe('transient')
  })

  test('refreshAtMetricool errors carry the body so they classify as dead', async () => {
    const fetchImpl = Object.assign(
      async () => new Response('{"error":"invalid_grant"}', { status: 400 }),
      { preconnect: () => undefined },
    ) as typeof fetch
    const world = makeWorld()
    const deps = world.depsFor('w1', {
      refresh: (input) =>
        refreshAtMetricool({ ...input, now: world.now() }, fetchImpl),
    })
    await expect(ensureFreshMetricoolToken(deps)).rejects.toMatchObject({
      kind: 'dead',
    })
    expect(world.getRow()!.deadAt).toBe(world.now())
  })

  test('a timeout from the token endpoint is transient', async () => {
    const world = makeWorld()
    const deps = world.depsFor('w1', {
      refresh: async () => {
        throw new DOMException('The operation timed out.', 'TimeoutError')
      },
    })
    await expect(ensureFreshMetricoolToken(deps)).rejects.toMatchObject({
      kind: 'transient',
      consecutiveFailures: 1,
    })
    expect(world.getRow()!.deadAt).toBeUndefined()
  })
})

describe('dead chain', () => {
  test('invalid_grant marks the row dead and later calls fail fast without Metricool', async () => {
    const world = makeWorld()
    const refreshCalls: string[] = []
    const deps = world.depsFor('w1', {
      refresh: async (input) => {
        refreshCalls.push(input.refreshToken)
        return failingRefresh(400, '{"error":"invalid_grant"}')(input)
      },
    })
    await expect(ensureFreshMetricoolToken(deps)).rejects.toThrow(
      'invalid_grant',
    )
    expect(world.getRow()).toMatchObject({
      deadReason: expect.stringContaining('invalid_grant'),
      consecutiveFailures: 1,
      leaseHolder: undefined,
    })
    expect(refreshCalls).toHaveLength(1)

    // Forced (keep-alive), rejected-token and plain callers all stop here.
    await expect(
      ensureFreshMetricoolToken(world.depsFor('cron'), { force: true }),
    ).rejects.toMatchObject({ kind: 'dead' })
    await expect(
      ensureFreshMetricoolToken(world.depsFor('w2'), {
        rejectedAccessToken: 'at-0',
      }),
    ).rejects.toThrow('re-auth required')
    await expect(
      ensureFreshMetricoolToken(world.depsFor('w3')),
    ).rejects.toBeInstanceOf(MetricoolAuthError)
    expect(refreshCalls).toHaveLength(1)
    expect(world.refreshCalls).toEqual([])
  })

  test('a failure on a superseded version does not mark the live chain dead', () => {
    expect(
      refreshFailurePatch(
        { version: 5 },
        { error: 'invalid_grant', kind: 'dead', expectedVersion: 4 },
        100,
      ),
    ).toEqual({})
  })

  test('seedToken replace (new chain, cleared dead state) makes refresh work again', async () => {
    const world = makeWorld()
    await expect(
      ensureFreshMetricoolToken(
        world.depsFor('w1', {
          refresh: failingRefresh(400, '{"error":"invalid_grant"}'),
        }),
      ),
    ).rejects.toMatchObject({ kind: 'dead' })
    const dead = world.getRow()!
    // What metricoolAuth:seedToken mode 'replace' writes.
    world.setRow({
      ...dead,
      accessToken: '',
      refreshToken: 'rt-0',
      expiresAt: 0,
      version: dead.version + 1,
      updatedAt: world.now(),
      lastError: undefined,
      lastErrorAt: undefined,
      lastAlertAt: undefined,
      deadAt: undefined,
      deadReason: undefined,
      consecutiveFailures: undefined,
    })
    const res = await ensureFreshMetricoolToken(world.depsFor('w2'))
    expect(res).toMatchObject({ status: 'ok', refreshed: true })
    expect(world.refreshCalls).toEqual(['rt-0'])
  })
})

describe('alerting', () => {
  test('dead alerts at once', async () => {
    const world = makeWorld()
    const error = await ensureFreshMetricoolToken(
      world.depsFor('w1', {
        refresh: failingRefresh(401, '{"error":"invalid_client"}'),
      }),
    ).catch((e: unknown) => e)
    expect(alertKindForFailure(error)).toBe('dead')
  })

  test('transient failures alert only from the third in a row, success resets', async () => {
    const world = makeWorld()
    const flaky = world.depsFor('w1', {
      refresh: failingRefresh(503, 'Service Unavailable'),
    })
    const kinds: (string | null)[] = []
    for (let i = 0; i < TRANSIENT_ALERT_THRESHOLD; i += 1) {
      const error = await ensureFreshMetricoolToken(flaky).catch(
        (e: unknown) => e,
      )
      kinds.push(alertKindForFailure(error))
    }
    expect(kinds).toEqual([null, null, 'transient'])
    expect(world.getRow()).toMatchObject({
      consecutiveFailures: TRANSIENT_ALERT_THRESHOLD,
    })
    expect(world.getRow()!.deadAt).toBeUndefined()

    await ensureFreshMetricoolToken(world.depsFor('w2'))
    expect(world.getRow()!.consecutiveFailures).toBeUndefined()
    const again = await ensureFreshMetricoolToken(flaky, { force: true }).catch(
      (e: unknown) => e,
    )
    expect(again).toMatchObject({ consecutiveFailures: 1 })
    expect(alertKindForFailure(again)).toBeNull()
  })

  test('lease-wait timeout never alerts', async () => {
    const world = makeWorld()
    world.setRow({
      ...world.getRow()!,
      leaseHolder: 'stuck',
      leaseUntil: Number.MAX_SAFE_INTEGER,
    })
    const error = await ensureFreshMetricoolToken(world.depsFor('w1'), {
      waitForOtherHolderMs: 5000,
    }).catch((e: unknown) => e)
    expect(error).toMatchObject({ kind: 'lease_timeout' })
    expect(alertKindForFailure(error)).toBeNull()
  })

  test('non-auth errors never alert', () => {
    expect(alertKindForFailure(new Error('convex down'))).toBeNull()
  })

  test('not_seeded alerts at most once a day', () => {
    expect(shouldAlertNotSeeded(null, 0)).toBe(true)
    expect(shouldAlertNotSeeded(0, NOT_SEEDED_ALERT_THROTTLE_MS - 1)).toBe(
      false,
    )
    expect(shouldAlertNotSeeded(0, NOT_SEEDED_ALERT_THROTTLE_MS)).toBe(true)
  })

  test('alert text names the environment and its exact fix command', () => {
    const cases = [
      ['https://adventurous-mastiff-582.convex.cloud', 'dev'],
      ['https://lovable-lark-258.convex.cloud', 'staging'],
      ['https://enduring-rat-447.convex.cloud', 'prod'],
    ] as const
    for (const [url, env] of cases) {
      const alert = buildMetricoolAlert({
        kind: 'dead',
        reason: 'invalid_grant',
        convexUrl: url,
      })
      const text = [alert.title, ...alert.fields.map((f) => f.value)].join('\n')
      expect(alert.title).toContain(env)
      expect(text).toContain(
        `infisical run --env=${env} -- bun run metricool:oauth-connect --env ${env}`,
      )
    }
  })

  test('unknown deployment is labelled, never guessed', () => {
    expect(
      metricoolDeploymentFromUrl('https://some-other-123.convex.cloud'),
    ).toEqual({ deployment: 'some-other-123', env: null })
    expect(metricoolDeploymentFromUrl(undefined)).toEqual({
      deployment: null,
      env: null,
    })
    expect(metricoolDeploymentFromUrl('not a url')).toEqual({
      deployment: null,
      env: null,
    })
    const alert = buildMetricoolAlert({
      kind: 'not_seeded',
      reason: 'empty',
      convexUrl: 'https://some-other-123.convex.cloud',
    })
    expect(alert.fields[0].value).toContain('unknown (some-other-123)')
    expect(alert.fields[2].value).toContain('--env <dev|staging|prod>')
  })
})

describe('summarizeMetricoolHealth', () => {
  const base: MetricoolAuthRow = {
    accessToken: 'secret-access',
    refreshToken: 'secret-refresh',
    clientId: 'c',
    expiresAt: 10 * HOUR,
    updatedAt: 0,
    version: 3,
  }

  test('not_seeded without a row', () => {
    expect(summarizeMetricoolHealth(null, 0)).toEqual({
      status: 'not_seeded',
      version: null,
      updatedAt: null,
      accessExpiresAt: null,
      lastError: null,
    })
  })

  test('ok within two keep-alive intervals, stale after', () => {
    expect(summarizeMetricoolHealth(base, STALE_AFTER_MS)).toEqual({
      status: 'ok',
      version: 3,
      updatedAt: 0,
      accessExpiresAt: 10 * HOUR,
      lastError: null,
    })
    expect(STALE_AFTER_MS).toBe(12 * HOUR)
    expect(summarizeMetricoolHealth(base, STALE_AFTER_MS + 1).status).toBe(
      'stale',
    )
  })

  test('dead wins and reports the dead reason; never exposes tokens', () => {
    const health = summarizeMetricoolHealth(
      { ...base, deadAt: 1, deadReason: 'invalid_grant', lastError: 'x' },
      1,
    )
    expect(health).toMatchObject({ status: 'dead', lastError: 'invalid_grant' })
    expect(JSON.stringify(health)).not.toContain('secret-')
  })

  test('only ok passes the flywheel preflight', () => {
    expect(alertKindForHealth('ok')).toBeNull()
    expect(alertKindForHealth('dead')).toBe('dead')
    expect(alertKindForHealth('stale')).toBe('stale')
    expect(alertKindForHealth('not_seeded')).toBe('not_seeded')
  })
})
