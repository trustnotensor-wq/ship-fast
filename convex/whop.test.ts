import { describe, expect, test } from 'bun:test'
import type {
  DefaultFunctionArgs,
  FunctionVisibility,
  RegisteredMutation,
} from 'convex/server'

import type { MutationCtx } from './_generated/server'
import { claimWhopAffiliateAttribution } from './whop'

type Row = Record<string, unknown>

type TestHandler<Args extends DefaultFunctionArgs> = {
  _handler: (ctx: MutationCtx, args: Args) => unknown
}

const invokeTestHandler = <Args extends DefaultFunctionArgs>(
  fn: RegisteredMutation<FunctionVisibility, Args, unknown>,
  ctx: MutationCtx,
  args: Args,
): unknown => (fn as unknown as TestHandler<Args>)._handler(ctx, args)

/** In-memory ctx: just the tables and index lookups the mutation touches. */
function memoryContext(
  userId: string | null,
  seed: Record<string, Row[]> = {},
) {
  const tables: Record<string, Row[]> = {
    acquisitionAttributions: [],
    referrals: [],
    ...seed,
  }
  const db = {
    query: (table: string) => ({
      withIndex: (
        _index: string,
        build: (index: {
          eq: (field: string, value: unknown) => unknown
        }) => unknown,
      ) => {
        const filters: Array<[string, unknown]> = []
        const index = {
          eq: (field: string, value: unknown) => {
            filters.push([field, value])
            return index
          },
        }
        build(index)
        return {
          unique: async () =>
            (tables[table] ?? []).find((row) =>
              filters.every(([field, value]) => row[field] === value),
            ) ?? null,
        }
      },
    }),
    insert: async (table: string, row: Row) => {
      ;(tables[table] ??= []).push(row)
      return `${table}:${(tables[table] ?? []).length}`
    },
  }
  const ctx = {
    db,
    auth: {
      getUserIdentity: async () =>
        userId === null ? null : { tokenIdentifier: userId },
    },
  }
  return { ctx: ctx as unknown as MutationCtx, tables }
}

const USER_ID = 'https://clerk.example|user_123'

describe('claimWhopAffiliateAttribution', () => {
  test('first touch: records the Whop affiliate code for an unattributed user', async () => {
    const { ctx, tables } = memoryContext(USER_ID)
    const result = await invokeTestHandler(claimWhopAffiliateAttribution, ctx, {
      code: ' creator_one ',
    })
    expect(result).toEqual({ claimed: true, reason: 'claimed' })
    expect(tables.acquisitionAttributions).toEqual([
      expect.objectContaining({
        userId: USER_ID,
        source: 'whop_affiliate',
        sourceKey: 'creator_one',
      }),
    ])
  })

  test('never overwrites an existing attribution (any source)', async () => {
    const existing = {
      userId: USER_ID,
      source: 'native_referral',
      sourceKey: 'REF123',
      claimedAt: 1,
    }
    const { ctx, tables } = memoryContext(USER_ID, {
      acquisitionAttributions: [existing],
    })
    const result = await invokeTestHandler(claimWhopAffiliateAttribution, ctx, {
      code: 'creator_two',
    })
    expect(result).toEqual({ claimed: false, reason: 'already_attributed' })
    expect(tables.acquisitionAttributions).toEqual([existing])
  })

  test('keeps the first Whop affiliate when a second code arrives', async () => {
    const { ctx, tables } = memoryContext(USER_ID)
    await invokeTestHandler(claimWhopAffiliateAttribution, ctx, {
      code: 'creator_one',
    })
    const second = await invokeTestHandler(claimWhopAffiliateAttribution, ctx, {
      code: 'creator_two',
    })
    expect(second).toEqual({ claimed: false, reason: 'already_attributed' })
    expect(tables.acquisitionAttributions).toHaveLength(1)
    expect(tables.acquisitionAttributions?.[0]?.sourceKey).toBe('creator_one')
  })

  test('rejects an invalid code without writing', async () => {
    const { ctx, tables } = memoryContext(USER_ID)
    const result = await invokeTestHandler(claimWhopAffiliateAttribution, ctx, {
      code: '../bad code',
    })
    expect(result).toEqual({ claimed: false, reason: 'invalid_code' })
    expect(tables.acquisitionAttributions).toEqual([])
  })
})
