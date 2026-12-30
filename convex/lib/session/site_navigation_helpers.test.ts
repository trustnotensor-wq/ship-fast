import { describe, expect, test } from 'bun:test'
import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import {
  compilePageSource,
  PENDING_SITE_ROUTES_TTL_MS,
  settleSiteNavigation,
} from './site_navigation_helpers'

/**
 * Every Convex write of a page source goes through the navigation
 * chokepoint, and generation settles every stored page against the pages
 * that actually persisted. In-memory tables, same fake ctx as the other
 * session helper tests.
 */

type Row = Record<string, unknown> & { _id: string }
type Constraint = ['eq' | 'lte', string, unknown]

const SORT_FIELD: Record<string, string> = {
  by_sessionId_version: 'version',
  by_sessionId_moduleKey_previewVersion: 'previewVersion',
  by_sessionId_previewVersion: 'previewVersion',
  by_sessionId_createdAt: 'createdAt',
  by_sessionId_moduleKey: 'moduleKey',
}

const makeDb = (tables: Record<string, Row[]>) => {
  let nextId = 0
  const find = (id: string) =>
    Object.values(tables)
      .flat()
      .find((row) => row._id === id) ?? null
  return {
    tables,
    get: async (id: string) => find(id),
    query: (table: string) => ({
      withIndex: (name: string, build?: (index: unknown) => unknown) => {
        const constraints: Constraint[] = []
        const builder = {
          eq: (field: string, value: unknown) => {
            constraints.push(['eq', field, value])
            return builder
          },
          lte: (field: string, value: unknown) => {
            constraints.push(['lte', field, value])
            return builder
          },
        }
        build?.(builder)
        const field = SORT_FIELD[name] ?? '_id'
        const rows = (tables[table] ?? [])
          .filter((row) =>
            constraints.every(([op, key, value]) =>
              op === 'eq'
                ? row[key] === value
                : Number(row[key]) <= Number(value),
            ),
          )
          .sort((a, b) => (Number(a[field]) || 0) - (Number(b[field]) || 0))
        const chain = (list: Row[]) => ({
          order: (direction: 'asc' | 'desc') =>
            chain(direction === 'desc' ? [...list].reverse() : list),
          first: async () => list[0] ?? null,
          collect: async () => list,
          take: async (count: number) => list.slice(0, count),
        })
        return chain(rows)
      },
    }),
    insert: async (table: string, fields: Record<string, unknown>) => {
      const row = { _id: `${table}:${nextId++}`, ...fields }
      tables[table] = [...(tables[table] ?? []), row]
      return row._id
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      const row = find(id)
      if (row) Object.assign(row, fields)
    },
    delete: async (id: string) => {
      for (const [table, rows] of Object.entries(tables)) {
        tables[table] = rows.filter((row) => row._id !== id)
      }
    },
  }
}

const SESSION = 'session:1' as Id<'sessions'>
const page = (body: string) =>
  `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`
const NOW = 1_000_000

const setup = (
  session: Record<string, unknown> = {},
  modules: Array<[string, string, string?]> = [
    [
      'home',
      page(
        '<nav><a href="/">Home</a><a href="/menu">Menu</a></nav><section id="story"></section>',
      ),
    ],
    ['menu', page('<nav><a href="/">Home</a><a href="/menu">Menu</a></nav>')],
  ],
) => {
  const db = makeDb({
    sessions: [{ _id: SESSION, previewVersion: 1, ...session }],
    previews: [
      {
        _id: 'p1',
        sessionId: SESSION,
        version: 1,
        generatedSource: modules[0]?.[1],
        source: 'generation',
        createdAt: 1,
      },
    ],
    generatedModules: modules.map(([moduleKey, source, status], index) => ({
      _id: `m${index}`,
      sessionId: SESSION,
      moduleKey,
      source,
      status: status ?? 'succeeded',
    })),
  })
  return { db, ctx: { db } as unknown as MutationCtx }
}
const moduleSource = (db: ReturnType<typeof makeDb>, key: string) =>
  db.tables.generatedModules?.find((row) => row.moduleKey === key)?.source

describe('compilePageSource', () => {
  test('canonicalizes page links and prunes links that were already dead', async () => {
    const { ctx } = setup()
    const before = page('<nav><a href="/gone">Gone</a></nav>')
    const after = page(
      '<nav><a href="/gone">Gone</a><a href="/Menu.html">Menu</a></nav>',
    )
    expect(
      await compilePageSource(ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        before,
        after,
        now: NOW,
        rejectIntroducedDeadLinks: true,
      }),
    ).toBe(page('<nav><a href="/menu">Menu</a></nav>'))
  })

  test("refuses a person's edit that adds a link to a page that does not exist", async () => {
    const { ctx } = setup()
    const attempt = compilePageSource(ctx, {
      sessionId: SESSION,
      moduleKey: 'home',
      before: page('<p>x</p>'),
      after: page('<p><a href="/careers">Careers</a></p>'),
      now: NOW,
      rejectIntroducedDeadLinks: true,
    })
    await expect(attempt).rejects.toBeInstanceOf(ConvexError)
    await expect(attempt).rejects.toMatchObject({
      data: { code: 'DEAD_PAGE_LINK', links: ['/careers'] },
    })
  })

  test('system writes prune instead of refusing', async () => {
    const { ctx } = setup()
    expect(
      await compilePageSource(ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        after: page('<nav><a href="/careers">Careers</a></nav>'),
        now: NOW,
      }),
    ).toBe(page('<nav></nav>'))
  })

  test('routes still being generated count as pages until they expire', async () => {
    const after = page('<nav><a href="/contact">Contact</a></nav>')
    const fresh = setup({
      pendingSiteRoutes: ['/contact'],
      pendingSiteRoutesAt: NOW - 1000,
    })
    expect(
      await compilePageSource(fresh.ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        after,
        now: NOW,
      }),
    ).toBe(after)
    const stale = setup({
      pendingSiteRoutes: ['/contact'],
      pendingSiteRoutesAt: NOW - PENDING_SITE_ROUTES_TTL_MS - 1,
    })
    expect(
      await compilePageSource(stale.ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        after,
        now: NOW,
      }),
    ).toBe(page('<nav></nav>'))
  })

  test('website clones and non-HTML sources are never touched', async () => {
    const after = page('<nav><a href="/pricing">Pricing</a></nav>')
    const clone = setup({ cloneMode: true })
    expect(
      await compilePageSource(clone.ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        after,
        now: NOW,
      }),
    ).toBe(after)
    const tsx = 'export default () => <a href={"/pricing"}>Pricing</a>'
    expect(
      await compilePageSource(setup().ctx, {
        sessionId: SESSION,
        moduleKey: 'home',
        after: tsx,
        now: NOW,
      }),
    ).toBe(tsx)
  })

  test('a subpage links back to homepage sections it copied', async () => {
    const { ctx } = setup()
    expect(
      await compilePageSource(ctx, {
        sessionId: SESSION,
        moduleKey: 'menu',
        after: page('<nav><a href="#story">Story</a></nav>'),
        now: NOW,
      }),
    ).toBe(page('<nav><a href="/#story">Story</a></nav>'))
  })
})

describe('settleSiteNavigation', () => {
  test('recompiles every stored page against the pages that persisted', async () => {
    const home = page(
      '<nav><a href="/">Home</a><a href="/menu">Menu</a><a href="/contact">Contact</a></nav>',
    )
    const { db, ctx } = setup(
      { pendingSiteRoutes: ['/menu', '/contact'], pendingSiteRoutesAt: NOW },
      [
        ['home', home],
        [
          'menu',
          page('<nav><a href="/">Home</a><a href="/contact">Contact</a></nav>'),
        ],
        ['contact', 'failed', 'failed'],
      ],
    )
    const settled = await settleSiteNavigation(ctx, SESSION, NOW)
    expect(settled).toEqual({
      changed: ['home', 'menu'],
      routes: ['/', '/menu'],
    })
    const settledHome = page(
      '<nav><a href="/">Home</a><a href="/menu">Menu</a></nav>',
    )
    expect(moduleSource(db, 'home')).toBe(settledHome)
    expect(moduleSource(db, 'menu')).toBe(
      page('<nav><a href="/">Home</a></nav>'),
    )
    expect(db.tables.previews?.[0]?.generatedSource).toBe(settledHome)
    expect(db.tables.sessions?.[0]?.pendingSiteRoutes).toBeUndefined()
  })

  test('leaves website clones alone', async () => {
    const { db, ctx } = setup({ cloneMode: true }, [
      ['home', page('<nav><a href="/pricing">Pricing</a></nav>')],
    ])
    expect(await settleSiteNavigation(ctx, SESSION, NOW)).toEqual({
      changed: [],
      routes: [],
    })
    expect(moduleSource(db, 'home')).toBe(
      page('<nav><a href="/pricing">Pricing</a></nav>'),
    )
  })
})
