import { describe, expect, test } from 'bun:test'

import type { Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { listPublicGallerySessions } from './session_gallery_helpers'

/**
 * Regression coverage for the public-gallery "not public" bug: a session the
 * public listing surfaced as a card, whose own preview then 404s with
 * "Preview not found or not public" because `/api/sessions/:id/preview-raw`
 * is served by an unauthenticated Convex HTTP client that can never prove
 * ownership (see session-preview-raw-response.ts). The fix is that
 * `listPublicGallerySessions` must never return a private session, even the
 * caller's own — PRODUCT-SPEC.md requires private sessions "hidden from
 * gallery" with no owner carve-out.
 *
 * This fake Convex ctx implements only the query-builder chain
 * (`query().withIndex().order().collect()/.first()`) and `get()` that the
 * gallery listing code path actually calls, generically resolving
 * `index.eq(field, value)` constraints against an in-memory table. It is
 * cast to `QueryCtx` at the call boundary — the real generated type is a deep
 * generic (`GenericQueryCtx<DataModel>`) that a hand-written fake cannot
 * satisfy structurally, and this repo has no Convex test harness to build
 * one for real. Every method the code under test calls is still fully typed
 * and behaviorally exercised; only the top-level identity to the generated
 * interface is cast, purely to hand a test double to a function typed for
 * production Convex ctx.
 */

type Row = Record<string, unknown> & { _id: string }

type IndexBuilder = { eq: (field: string, value: unknown) => IndexBuilder }

function collectConstraints(
  builderFn: ((index: IndexBuilder) => unknown) | undefined,
): Array<[string, unknown]> {
  const constraints: Array<[string, unknown]> = []
  if (builderFn === undefined) return constraints
  const builder: IndexBuilder = {
    eq(field, value) {
      constraints.push([field, value])
      return builder
    },
  }
  builderFn(builder)
  return constraints
}

function makeQueryChain(rows: Row[]) {
  return {
    order(direction: 'asc' | 'desc') {
      const sorted = [...rows].sort(
        (a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0),
      )
      return makeQueryChain(direction === 'desc' ? sorted.reverse() : sorted)
    },
    async collect() {
      return rows
    },
    async first() {
      return rows[0] ?? null
    },
  }
}

function createFakeCtx(
  tables: Record<string, Row[]>,
  identity: Record<string, unknown> | null,
): QueryCtx {
  const db = {
    query(table: string) {
      const rows = tables[table] ?? []
      return {
        withIndex(
          _indexName: string,
          builderFn?: (index: IndexBuilder) => unknown,
        ) {
          const constraints = collectConstraints(builderFn)
          const filtered = rows.filter((row) =>
            constraints.every(([field, value]) => row[field] === value),
          )
          return makeQueryChain(filtered)
        },
      }
    },
    async get(id: string) {
      for (const rows of Object.values(tables)) {
        const found = rows.find((row) => row._id === id)
        if (found !== undefined) return found
      }
      return null
    },
  }

  const fakeCtx = {
    db,
    auth: { getUserIdentity: async () => identity },
  }

  return fakeCtx as unknown as QueryCtx
}

const PUBLIC_SESSION_ID = 'session_public' as Id<'sessions'>
const PRIVATE_OWNED_SESSION_ID = 'session_private_owned' as Id<'sessions'>
const OWNER_USER_ID = 'user_1'

function baseSession(overrides: Partial<Row> & { _id: string }): Row {
  return {
    prompt: 'a test site for the gallery',
    status: 'preview_ready',
    createdAt: 1000,
    updatedAt: 1000,
    elapsed: 5000,
    ready: true,
    isPrivate: false,
    isArchived: false,
    ...overrides,
  }
}

function homeModuleFor(sessionId: string): Row {
  return {
    _id: `module_${sessionId}`,
    sessionId,
    moduleKey: 'home',
    source: '<!doctype html><html><body>Hello</body></html>',
  }
}

function buildTables(): Record<string, Row[]> {
  const sessions: Row[] = [
    baseSession({
      _id: PUBLIC_SESSION_ID,
      isPrivate: false,
      createdAt: 2000,
      updatedAt: 2000,
    }),
    baseSession({
      _id: PRIVATE_OWNED_SESSION_ID,
      isPrivate: true,
      userId: OWNER_USER_ID,
      createdAt: 3000,
      updatedAt: 3000,
    }),
  ]

  return {
    sessions,
    generatedModules: [
      homeModuleFor(PUBLIC_SESSION_ID),
      homeModuleFor(PRIVATE_OWNED_SESSION_ID),
    ],
    siteSpecs: [],
    previews: [],
    edits: [],
  }
}

describe('listPublicGallerySessions', () => {
  test("never returns the caller's own private session, even though its card preview can never authenticate ownership", async () => {
    const ctx = createFakeCtx(buildTables(), { subject: OWNER_USER_ID })

    const result = await listPublicGallerySessions(ctx, {})
    const ids = result.items.map((item) => item.sessionId)

    expect(ids).toContain(PUBLIC_SESSION_ID)
    expect(ids).not.toContain(PRIVATE_OWNED_SESSION_ID)
  })

  test('returns only the public session for an anonymous (unauthenticated) caller', async () => {
    const ctx = createFakeCtx(buildTables(), null)

    const result = await listPublicGallerySessions(ctx, {})
    const ids = result.items.map((item) => item.sessionId)

    expect(ids).toEqual([PUBLIC_SESSION_ID])
  })
})
