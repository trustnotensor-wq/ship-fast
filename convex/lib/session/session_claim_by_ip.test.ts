import { beforeAll, describe, expect, test } from 'bun:test'

import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { MAX_FREE_AUTH_PER_DAY } from '../billing/billing_constants'
import {
  claimAnonymousSessionsByIp,
  hashOwnerSecret,
} from './session_access_helpers'
import { loadGenerationAdmission } from './session_creation_helpers'

/**
 * Sign-in claim regression: carrier CGNAT shares one IPv4 across many mobile
 * subscribers (common in India). Claiming every unowned anonymous session on
 * the caller's IP handed strangers' sites to the newcomer — a privacy leak in
 * /my-sites and, because those sessions then counted in the newcomer's
 * per-account daily bucket, a blocked first generation. A claim must require
 * BOTH the server-derived IP hash AND the browser's anonymous client id.
 *
 * The fake ctx implements only what the code under test calls
 * (`query().withIndex(eq/gte).order().take()/first()/unique()/collect()`,
 * `insert`, `patch`, `auth.getUserIdentity`) against in-memory tables, cast at
 * the call boundary like session_quota_identity.test.ts does.
 */

type Row = Record<string, unknown> & { _id: string }
type Constraint = ['eq' | 'gte', string, unknown]
type IndexBuilder = {
  eq: (field: string, value: unknown) => IndexBuilder
  gte: (field: string, value: unknown) => IndexBuilder
}

const SECRET = 'test-server-secret'
const HOUR = 60 * 60 * 1000
const CGNAT_IP = 'ip-hash-cgnat'
const OTHER_IP = 'ip-hash-other-network'
const NEWCOMER = 'newcomer'
const OWN_CLIENT_ID = 'anon_own_browser'
const STRANGER_CLIENT_ID = 'anon_stranger_browser'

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

let nextId = 0

const makeCtx = (tables: Record<string, Row[]>, userId?: string) => {
  const db = {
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
    insert: async (table: string, fields: Record<string, unknown>) => {
      const row = { _id: `r${nextId++}`, ...fields }
      tables[table] = [...(tables[table] ?? []), row]
      return row._id
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      for (const rows of Object.values(tables)) {
        const row = rows.find((candidate) => candidate._id === id)
        if (row) Object.assign(row, fields)
      }
    },
  }
  return {
    db,
    auth: {
      getUserIdentity: async () =>
        userId === undefined ? null : { tokenIdentifier: userId },
    },
  } as unknown as MutationCtx
}

const session = (fields: {
  clientIpHash?: string
  anonymousClientIdHash?: string
  userId?: string
  createdAt: number
}): Row => ({
  _id: `s${nextId++}`,
  status: 'completed',
  isDraft: false,
  anonOwnerSecretHash: 'owner-secret-hash',
  ...fields,
})

const ownedBy = (tables: Record<string, Row[]>, userId: string) =>
  (tables.sessions ?? []).filter((row) => row.userId === userId)

let ownClientIdHash = ''
let strangerClientIdHash = ''

beforeAll(async () => {
  process.env.SHARE_BONUS_MUTATION_SECRET = SECRET
  ownClientIdHash = await hashOwnerSecret(OWN_CLIENT_ID)
  strangerClientIdHash = await hashOwnerSecret(STRANGER_CLIENT_ID)
})

/**
 * A busy CGNAT IP today: MAX_FREE_AUTH_PER_DAY anonymous generations by
 * strangers — some with their own browser client id, some from before client
 * ids existed (no hash at all).
 */
const strangerSessionsToday = (now: number): Row[] =>
  Array.from({ length: MAX_FREE_AUTH_PER_DAY }, (_, i) =>
    session({
      clientIpHash: CGNAT_IP,
      anonymousClientIdHash: i % 2 === 0 ? strangerClientIdHash : undefined,
      createdAt: now - (1 + i) * HOUR,
    }),
  )

const claim = (ctx: MutationCtx, anonymousClientId?: string) =>
  claimAnonymousSessionsByIp(ctx, {
    clientIpHash: CGNAT_IP,
    anonymousClientId,
    secret: SECRET,
  })

describe('claimAnonymousSessionsByIp on a shared (CGNAT) IP', () => {
  test("strangers' anonymous sessions on the same IP are NOT claimed", async () => {
    const now = Date.now()
    const tables = { sessions: strangerSessionsToday(now) }
    const ctx = makeCtx(tables, NEWCOMER)

    const result = await claim(ctx, OWN_CLIENT_ID)

    expect(result.claimed).toBe(0)
    expect(ownedBy(tables, NEWCOMER)).toHaveLength(0)
    expect(tables.sessions.every((row) => row.userId === undefined)).toBe(true)
  })

  test('own guest sessions (same IP + same client id) are claimed', async () => {
    const now = Date.now()
    const own = [
      session({
        clientIpHash: CGNAT_IP,
        anonymousClientIdHash: ownClientIdHash,
        createdAt: now - HOUR,
      }),
      session({
        clientIpHash: CGNAT_IP,
        anonymousClientIdHash: ownClientIdHash,
        createdAt: now - 2 * HOUR,
      }),
    ]
    const tables = { sessions: [...strangerSessionsToday(now), ...own] }
    const ctx = makeCtx(tables, NEWCOMER)

    const result = await claim(ctx, OWN_CLIENT_ID)

    expect(result.claimed).toBe(2)
    expect(ownedBy(tables, NEWCOMER).map((row) => row._id)).toEqual(
      own.map((row) => row._id),
    )
    expect(own.every((row) => row.anonOwnerSecretHash === undefined)).toBe(true)
  })

  test("a known client id cannot pull that browser's sessions from another network", async () => {
    const now = Date.now()
    const elsewhere = session({
      clientIpHash: OTHER_IP,
      anonymousClientIdHash: strangerClientIdHash,
      createdAt: now - HOUR,
    })
    const tables = { sessions: [elsewhere] }
    const ctx = makeCtx(tables, NEWCOMER)

    const result = await claim(ctx, STRANGER_CLIENT_ID)

    expect(result.claimed).toBe(0)
    expect(elsewhere.userId).toBeUndefined()
  })

  test('without a client id nothing is claimed but signup is still recorded', async () => {
    const now = Date.now()
    const tables: Record<string, Row[]> = {
      sessions: strangerSessionsToday(now),
    }
    const ctx = makeCtx(tables, NEWCOMER)

    const result = await claim(ctx, undefined)

    expect(result).toEqual({ claimed: 0, isNewUser: true })
    expect(ownedBy(tables, NEWCOMER)).toHaveLength(0)
    expect(tables.userRegistrationNotifications).toHaveLength(1)
  })

  test('already-owned and deleted sessions are skipped', async () => {
    const now = Date.now()
    const ownedElsewhere = session({
      clientIpHash: CGNAT_IP,
      anonymousClientIdHash: ownClientIdHash,
      userId: 'someone-else',
      createdAt: now - HOUR,
    })
    const deleted = {
      ...session({
        clientIpHash: CGNAT_IP,
        anonymousClientIdHash: ownClientIdHash,
        createdAt: now - HOUR,
      }),
      deletedAt: now,
    }
    const tables = { sessions: [ownedElsewhere, deleted] }
    const ctx = makeCtx(tables, NEWCOMER)

    const result = await claim(ctx, OWN_CLIENT_ID)

    expect(result.claimed).toBe(0)
    expect(ownedElsewhere.userId).toBe('someone-else')
    expect(deleted.userId).toBeUndefined()
  })

  test('newcomer on a busy IP is admitted after signing in', async () => {
    const now = Date.now()
    const tables = { sessions: strangerSessionsToday(now) }
    const ctx = makeCtx(tables, NEWCOMER)

    await claim(ctx, OWN_CLIENT_ID)
    const admission = await loadGenerationAdmission(
      ctx as unknown as QueryCtx,
      {
        userId: NEWCOMER,
        clientIpHash: CGNAT_IP,
        serverSecret: SECRET,
        now,
        disableLimits: false,
      },
    )

    expect(admission.quotaCount).toBe(0)
  })
})
