import { beforeAll, describe, expect, test } from 'bun:test'

import type { QueryCtx } from '../../_generated/server'
import { getAuthedFreeQuotaStatus } from '../../quotaStatus'
import {
  MAX_FREE_AUTH_PER_DAY,
  MAX_FREE_PER_MONTH,
} from '../billing/billing_constants'
import { loadGenerationAdmission } from './session_creation_helpers'

/**
 * Quota identity regression: carrier CGNAT shares one IPv4 across many mobile
 * subscribers (common in India). Signed-in free users must be bounded by
 * per-ACCOUNT limits only — never by sessions other people created from the
 * same IP — while anonymous callers stay bounded by the IP bucket. The quota
 * status the UI shows (`getAuthedFreeQuotaStatus`) and the admission gate
 * (`loadGenerationAdmission`) must agree.
 *
 * The fake ctx implements only the query-builder chain the code under test
 * calls (`query().withIndex(eq/gte).order().take()/first()/unique()`) against
 * in-memory tables, and is cast at the call boundary like
 * session_gallery_helpers.test.ts does.
 */

type Row = Record<string, unknown> & { _id: string }
type Constraint = ['eq' | 'gte', string, unknown]
type IndexBuilder = {
  eq: (field: string, value: unknown) => IndexBuilder
  gte: (field: string, value: unknown) => IndexBuilder
}

const SECRET = 'test-server-secret'
const NOW = Date.UTC(2026, 9, 19, 12, 0, 0)
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const CGNAT_IP = 'ip-hash-cgnat'

const collectConstraints = (
  builderFn: ((index: IndexBuilder) => unknown) | undefined,
): Constraint[] => {
  const constraints: Constraint[] = []
  if (builderFn === undefined) return constraints
  const builder: IndexBuilder = {
    eq: (field, value) => {
      constraints.push(['eq', field, value])
      return builder
    },
    gte: (field, value) => {
      constraints.push(['gte', field, value])
      return builder
    },
  }
  builderFn(builder)
  return constraints
}

const matches = (row: Row, constraints: Constraint[]) =>
  constraints.every(([op, field, value]) =>
    op === 'eq' ? row[field] === value : Number(row[field]) >= Number(value),
  )

const makeChain = (rows: Row[]) => ({
  order: (direction: 'asc' | 'desc') => {
    const sorted = [...rows].sort(
      (a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0),
    )
    return makeChain(direction === 'desc' ? sorted.reverse() : sorted)
  },
  take: async (n: number) => rows.slice(0, n),
  collect: async () => rows,
  first: async () => rows[0] ?? null,
  unique: async () => rows[0] ?? null,
})

const makeCtx = (tables: Record<string, Row[]>) =>
  ({
    db: {
      query: (table: string) => ({
        withIndex: (
          _name: string,
          builderFn?: (index: IndexBuilder) => unknown,
        ) => {
          const constraints = collectConstraints(builderFn)
          return makeChain(
            (tables[table] ?? []).filter((row) => matches(row, constraints)),
          )
        },
      }),
    },
  }) as unknown as QueryCtx

let nextId = 0
const session = (fields: {
  clientIpHash?: string
  userId?: string
  createdAt: number
}): Row => ({
  _id: `s${nextId++}`,
  status: 'completed',
  isDraft: false,
  ...fields,
})

/**
 * A busy CGNAT IP: 20 completed generations from strangers this month (both
 * anonymous and other signed-in accounts), 4 of them today — well past the old
 * per-IP monthly cap of 15 and the anonymous caps.
 */
const cgnatStrangerSessions = (): Row[] => [
  ...Array.from({ length: 10 }, (_, i) =>
    session({ clientIpHash: CGNAT_IP, createdAt: NOW - (2 + i) * DAY }),
  ),
  ...Array.from({ length: 6 }, (_, i) =>
    session({
      clientIpHash: CGNAT_IP,
      userId: `stranger-${i}`,
      createdAt: NOW - (3 + i) * DAY,
    }),
  ),
  ...Array.from({ length: 4 }, (_, i) =>
    session({ clientIpHash: CGNAT_IP, createdAt: NOW - (1 + i) * HOUR }),
  ),
]

const admit = (ctx: QueryCtx, userId: string | undefined) =>
  loadGenerationAdmission(ctx, {
    userId,
    clientIpHash: CGNAT_IP,
    serverSecret: SECRET,
    now: NOW,
    disableLimits: false,
  })

const errorCode = async (promise: Promise<unknown>) => {
  try {
    await promise
    return 'ADMITTED'
  } catch (error) {
    return (error as { data?: { code?: string } }).data?.code ?? String(error)
  }
}

beforeAll(() => {
  process.env.SHARE_BONUS_MUTATION_SECRET = SECRET
})

describe('quota identity on a shared (CGNAT) IP', () => {
  test('signed-in newcomer on an IP with >=15 sessions this month is admitted', async () => {
    const ctx = makeCtx({ sessions: cgnatStrangerSessions() })

    const admission = await admit(ctx, 'newcomer')

    expect(admission.quotaLimit).toBe(MAX_FREE_PER_MONTH)
    expect(admission.quotaCount).toBe(0)
  })

  test('anonymous caller on the same IP is still blocked by the IP bucket', async () => {
    const ctx = makeCtx({ sessions: cgnatStrangerSessions() })

    expect(await errorCode(admit(ctx, undefined))).toBe('QUOTA_EXCEEDED')
  })

  test('anonymous caller is blocked by the per-IP daily cap before the monthly one', async () => {
    const ctx = makeCtx({
      sessions: [
        session({ clientIpHash: CGNAT_IP, createdAt: NOW - HOUR }),
        session({ clientIpHash: CGNAT_IP, createdAt: NOW - 2 * HOUR }),
      ],
    })

    expect(await errorCode(admit(ctx, undefined))).toBe(
      'ANON_DAILY_LIMIT_REACHED',
    )
  })

  test('signed-in user is still bounded by their own daily cap', async () => {
    const own = Array.from({ length: MAX_FREE_AUTH_PER_DAY }, (_, i) =>
      session({
        clientIpHash: `ip-${i}`,
        userId: 'heavy',
        createdAt: NOW - (1 + i) * HOUR,
      }),
    )
    const ctx = makeCtx({ sessions: [...cgnatStrangerSessions(), ...own] })

    expect(await errorCode(admit(ctx, 'heavy'))).toBe(
      'AUTH_DAILY_LIMIT_REACHED',
    )
  })

  test('signed-in user is still bounded by their own monthly cap', async () => {
    const own = Array.from({ length: MAX_FREE_PER_MONTH }, (_, i) =>
      session({ userId: 'monthly', createdAt: NOW - (2 + i) * DAY }),
    )
    const ctx = makeCtx({ sessions: own })

    expect(await errorCode(admit(ctx, 'monthly'))).toBe('QUOTA_EXCEEDED')
  })
})

describe('quota status agrees with admission for signed-in free users', () => {
  const fixtures: Array<{ name: string; userId: string; sessions: Row[] }> = [
    {
      name: 'newcomer on busy CGNAT IP',
      userId: 'newcomer',
      sessions: cgnatStrangerSessions(),
    },
    {
      name: 'daily cap reached',
      userId: 'daily',
      sessions: [
        ...cgnatStrangerSessions(),
        ...Array.from({ length: MAX_FREE_AUTH_PER_DAY }, (_, i) =>
          session({ userId: 'daily', createdAt: NOW - (1 + i) * HOUR }),
        ),
      ],
    },
    {
      name: 'monthly cap reached',
      userId: 'monthly',
      sessions: Array.from({ length: MAX_FREE_PER_MONTH }, (_, i) =>
        session({ userId: 'monthly', createdAt: NOW - (2 + i) * DAY }),
      ),
    },
    {
      name: 'some usage today',
      userId: 'partial',
      sessions: [
        ...cgnatStrangerSessions(),
        session({
          clientIpHash: CGNAT_IP,
          userId: 'partial',
          createdAt: NOW - HOUR,
        }),
      ],
    },
  ]

  for (const fixture of fixtures) {
    test(fixture.name, async () => {
      const ctx = makeCtx({ sessions: fixture.sessions })
      const status = await getAuthedFreeQuotaStatus(ctx, fixture.userId, NOW)
      const outcome = await errorCode(admit(ctx, fixture.userId))

      expect(status.isAnonymous).toBe(false)
      expect(outcome === 'ADMITTED').toBe(status.remaining > 0)
    })
  }

  test('newcomer on busy CGNAT IP sees full daily allowance', async () => {
    const ctx = makeCtx({ sessions: cgnatStrangerSessions() })
    const status = await getAuthedFreeQuotaStatus(ctx, 'newcomer', NOW)

    expect(status.remaining).toBe(MAX_FREE_AUTH_PER_DAY)
    expect(status.period).toBe('today')
  })

  test('monthly-bound user is told the limit is for this month', async () => {
    const ctx = makeCtx({
      sessions: Array.from({ length: MAX_FREE_PER_MONTH }, (_, i) =>
        session({ userId: 'monthly', createdAt: NOW - (2 + i) * DAY }),
      ),
    })
    const status = await getAuthedFreeQuotaStatus(ctx, 'monthly', NOW)

    expect(status.remaining).toBe(0)
    expect(status.period).toBe('this month')
  })
})
