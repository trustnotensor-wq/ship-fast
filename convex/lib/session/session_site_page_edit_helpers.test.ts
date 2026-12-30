import { describe, expect, mock, test } from 'bun:test'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { hashSource } from '../source_hash'

// Ownership and Pro entitlement have their own tests; here they always pass.
mock.module('./session_access_helpers', () => ({
  assertCanMutateSession: async () => undefined,
}))
mock.module('./session_section_edit_helpers', () => ({
  assertAiEditEntitlement: async () => undefined,
}))
const { applySitePageEditsToArtifacts } =
  await import('./session_site_page_edit_helpers')
const { restoreOwnedPreviewVersion } =
  await import('./session_preview_history_helpers')

/**
 * Site edits write several page modules as ONE preview version, refuse to
 * write over a page that changed since it was read, and stay undoable:
 * restore and failed-edit rollback put subpages back too (home is restored
 * from the preview snapshot as before).
 *
 * The fake ctx implements only what this code calls, against in-memory
 * tables, cast at the call boundary like the other session helper tests.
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
const HOME_V1 = '<!DOCTYPE html><html><body><h1>Home v1</h1></body></html>'
const MENU_V1 = '<!DOCTYPE html><html><body><h1>Menu v1</h1></body></html>'

const setup = () => {
  const db = makeDb({
    sessions: [{ _id: SESSION, previewVersion: 3, userId: 'user-1' }],
    previews: [
      {
        _id: 'p3',
        sessionId: SESSION,
        version: 3,
        html: HOME_V1,
        source: 'generation',
        createdAt: 1,
      },
    ],
    generatedModules: [
      {
        _id: 'm-home',
        sessionId: SESSION,
        moduleKey: 'home',
        source: HOME_V1,
        status: 'succeeded',
      },
      {
        _id: 'm-menu',
        sessionId: SESSION,
        moduleKey: 'menu',
        source: MENU_V1,
        status: 'succeeded',
      },
    ],
  })
  const ctx = { db } as unknown as MutationCtx
  const module = (key: string) =>
    db.tables.generatedModules?.find((row) => row.moduleKey === key)?.source
  return { db, ctx, module }
}

const edit = (
  pages: Array<{ moduleKey: string; before: string; after: string }>,
  expectedPreviewVersion = 3,
) => ({
  sessionId: SESSION,
  expectedPreviewVersion,
  instruction: 'rename both headings',
  pages: pages.map((page) => ({
    moduleKey: page.moduleKey,
    baseSourceHash: hashSource(page.before),
    source: page.after,
  })),
})

describe('applySitePageEditsToArtifacts', () => {
  test('writes every changed page as one preview version with one edit row', async () => {
    const { ctx, db, module } = setup()
    const homeV2 = HOME_V1.replace('v1', 'v2')
    const menuV2 = MENU_V1.replace('v1', 'v2')
    const result = await applySitePageEditsToArtifacts(
      ctx,
      edit([
        { moduleKey: 'home', before: HOME_V1, after: homeV2 },
        { moduleKey: 'menu', before: MENU_V1, after: menuV2 },
      ]),
      100,
    )
    expect(result).toMatchObject({
      previewVersion: 4,
      saved: true,
      changedModuleKeys: ['home', 'menu'],
    })
    expect(module('home')).toBe(homeV2)
    expect(module('menu')).toBe(menuV2)
    const preview = db.tables.previews?.find((row) => row.version === 4) as
      | Doc<'previews'>
      | undefined
    expect(preview?.html).toBe(homeV2)
    expect(db.tables.previewIndex?.length).toBe(1)
    expect(db.tables.edits?.length).toBe(1)
    // Subpage history: baseline at the base version + the new version.
    expect(
      db.tables.generatedModuleRevisions?.map((row) => [
        row.moduleKey,
        row.previewVersion,
        row.source,
      ]),
    ).toEqual([
      ['menu', 3, MENU_V1],
      ['menu', 4, menuV2],
    ])
  })

  test('refuses a page that changed since it was read, writing nothing', async () => {
    const { ctx, db, module } = setup()
    await expect(
      applySitePageEditsToArtifacts(
        ctx,
        edit([
          { moduleKey: 'home', before: HOME_V1, after: 'x' },
          { moduleKey: 'menu', before: 'stale read', after: 'y' },
        ]),
      ),
    ).rejects.toThrow('changed before this site edit')
    expect(module('home')).toBe(HOME_V1)
    expect(db.tables.previews?.length).toBe(1)
  })

  test('refuses a stale preview version and unknown pages', async () => {
    const { ctx } = setup()
    await expect(
      applySitePageEditsToArtifacts(
        ctx,
        edit([{ moduleKey: 'menu', before: MENU_V1, after: 'y' }], 2),
      ),
    ).rejects.toThrow('Preview changed')
    await expect(
      applySitePageEditsToArtifacts(
        ctx,
        edit([{ moduleKey: 'shop', before: '', after: 'y' }]),
      ),
    ).rejects.toThrow('cannot create pages')
  })
})

describe('undo restores subpages', () => {
  test('rolling back a failed site edit restores the subpage and drops its revisions', async () => {
    const { ctx, db, module } = setup()
    const menuV2 = MENU_V1.replace('v1', 'v2')
    await applySitePageEditsToArtifacts(
      ctx,
      edit([{ moduleKey: 'menu', before: MENU_V1, after: menuV2 }]),
    )
    expect(module('menu')).toBe(menuV2)
    await restoreOwnedPreviewVersion(ctx, {
      sessionId: SESSION,
      version: 3,
      expectedCurrentVersion: 4,
    })
    expect(module('menu')).toBe(MENU_V1)
    expect(
      db.tables.generatedModuleRevisions?.map((row) => row.previewVersion),
    ).toEqual([3])
  })

  test('history restore puts subpages back and records the restored state', async () => {
    const { ctx, db, module } = setup()
    const menuV2 = MENU_V1.replace('v1', 'v2')
    const menuV3 = MENU_V1.replace('v1', 'v3')
    await applySitePageEditsToArtifacts(
      ctx,
      edit([{ moduleKey: 'menu', before: MENU_V1, after: menuV2 }]),
    )
    const sessionRow = db.tables.sessions?.[0]
    if (sessionRow) sessionRow.previewVersion = 4
    await applySitePageEditsToArtifacts(
      ctx,
      edit([{ moduleKey: 'menu', before: menuV2, after: menuV3 }], 4),
    )
    if (sessionRow) sessionRow.previewVersion = 5
    const restored = await restoreOwnedPreviewVersion(ctx, {
      sessionId: SESSION,
      version: 4,
    })
    expect(restored.previewVersion).toBe(6)
    expect(module('menu')).toBe(menuV2)
    // Restoring "6" later must find menu v2 at 6, not v3 from version 5.
    const atSix = db.tables.generatedModuleRevisions?.find(
      (row) => row.previewVersion === 6,
    )
    expect(atSix?.source).toBe(menuV2)
    // Versions before the first site edit restore the generated page.
    await restoreOwnedPreviewVersion(ctx, { sessionId: SESSION, version: 3 })
    expect(module('menu')).toBe(MENU_V1)
  })
})
