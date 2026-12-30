import { describe, expect, test } from 'bun:test'

import type { Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { prepareExportArtifactBuild } from './export_session_actions'

/**
 * Export inputs carry every page of a multi-page site: home keeps its own
 * source resolution, every other succeeded `generatedModules` row ships as a
 * page with its canonical route, and translations cover every page.
 *
 * The fake ctx implements only what this code calls, against in-memory
 * tables, cast at the call boundary like the other session helper tests.
 */

type Row = Record<string, unknown> & { _id: string }

const SORT_FIELD: Record<string, string> = {
  by_sessionId_version: 'version',
  by_sessionId_createdAt: 'createdAt',
  by_sessionId_moduleKey: 'moduleKey',
}

const makeDb = (tables: Record<string, Row[]>) => ({
  get: async (id: string) =>
    Object.values(tables)
      .flat()
      .find((row) => row._id === id) ?? null,
  query: (table: string) => ({
    withIndex: (name: string, build?: (index: unknown) => unknown) => {
      const constraints: Array<[string, unknown]> = []
      const builder = {
        eq: (field: string, value: unknown) => {
          constraints.push([field, value])
          return builder
        },
      }
      build?.(builder)
      const field = SORT_FIELD[name]
      const rows = (tables[table] ?? [])
        .filter((row) =>
          constraints.every(([key, value]) => row[key] === value),
        )
        .sort((a, b) =>
          field === undefined
            ? 0
            : String(a[field]).localeCompare(String(b[field]), 'en', {
                numeric: true,
              }),
        )
      const chain = (list: Row[]) => ({
        order: (direction: 'asc' | 'desc') =>
          chain(direction === 'desc' ? [...list].reverse() : list),
        filter: (
          predicate: (query: {
            eq: (left: unknown, right: unknown) => unknown
            field: (name: string) => unknown
          }) => unknown,
        ) =>
          chain(
            list.filter((row) =>
              predicate({
                eq: (left, right) => left === right,
                field: (fieldName) => row[fieldName],
              }),
            ),
          ),
        first: async () => list[0] ?? null,
        unique: async () => list[0] ?? null,
        collect: async () => list,
      })
      return chain(rows)
    },
  }),
})

const SESSION = 'session:1' as Id<'sessions'>
const doc = (title: string, body: string) =>
  `<!DOCTYPE html><html><head><title>${title}</title></head><body><a href="/">Home</a><a href="/about">About us</a>${body}</body></html>`
const HOME = doc('Home', '<h1>Welcome home</h1>')
const ABOUT = doc('About', '<h1>Our story</h1>')
const WEB = doc('Web', '<h1>Web design</h1>')

const setup = (
  overrides: {
    preferredLanguage?: string
    rows?: Row[]
    homeOnly?: boolean
  } = {},
) => {
  const tables: Record<string, Row[]> = {
    sessions: [
      {
        _id: SESSION,
        status: 'preview_ready',
        prompt: 'An agency site',
        preferredLanguage: overrides.preferredLanguage ?? 'en',
        isPrivate: false,
      },
    ],
    previews: [
      { _id: 'p2', sessionId: SESSION, version: 2, html: HOME, createdAt: 1 },
    ],
    generatedModules: [
      {
        _id: 'm-home',
        sessionId: SESSION,
        moduleKey: 'home',
        source: HOME,
        status: 'succeeded',
      },
      {
        _id: 'm-web',
        sessionId: SESSION,
        moduleKey: 'services/web',
        source: WEB,
        status: 'succeeded',
      },
      {
        _id: 'm-about',
        sessionId: SESSION,
        moduleKey: 'about',
        source: ABOUT,
        status: 'succeeded',
      },
      {
        _id: 'm-pricing',
        sessionId: SESSION,
        moduleKey: 'pricing',
        source: '',
        status: 'running',
      },
      {
        _id: 'm-broken',
        sessionId: SESSION,
        moduleKey: 'broken',
        source: 'not a document',
        status: 'succeeded',
      },
    ],
    siteSpecs: [],
    generationEvents: [],
    edits: [],
    sessionTranslationOverrides: [],
    translationCache: overrides.rows ?? [],
  }
  if (overrides.homeOnly === true) {
    tables.generatedModules = (tables.generatedModules ?? []).filter(
      (row) => row.moduleKey === 'home',
    )
  }
  return { ctx: { db: makeDb(tables) } as unknown as QueryCtx }
}

describe('prepareExportArtifactBuild', () => {
  test('returns home plus every succeeded subpage with its route', async () => {
    const { ctx } = setup()
    const prepared = await prepareExportArtifactBuild(ctx, {
      sessionId: SESSION,
      target: 'html',
      previewVersion: 2,
    })
    expect(prepared?.source).toBe(HOME)
    expect(prepared?.html).toBe(HOME)
    // Not-yet-succeeded and non-document modules cannot ship as pages.
    expect(prepared?.pages).toEqual([
      { route: '/about', source: ABOUT },
      { route: '/services/web', source: WEB },
    ])
    expect(prepared?.translations).toEqual([])
  })

  test('translations cover every page, not just home', async () => {
    const { ctx } = setup({
      preferredLanguage: 'fr',
      rows: [
        ['Welcome home', 'Bienvenue'],
        ['Our story', 'Notre histoire'],
        ['Web design', 'Conception web'],
        ['About us', 'À propos'],
      ].map(([sourceText, translation], index) => ({
        _id: `t${index}`,
        cacheKey: `fr\n${sourceText}`,
        sourceText,
        translation,
      })),
    })
    const prepared = await prepareExportArtifactBuild(ctx, {
      sessionId: SESSION,
      target: 'html',
      previewVersion: 2,
    })
    const bySource = Object.fromEntries(
      (prepared?.translations ?? []).map((entry) => [
        entry.sourceText,
        entry.translation,
      ]),
    )
    expect(bySource).toMatchObject({
      'Welcome home': 'Bienvenue',
      'Our story': 'Notre histoire',
      'Web design': 'Conception web',
      'About us': 'À propos',
    })
    // Shared chrome appears once.
    expect(
      prepared?.translations.filter((entry) => entry.sourceText === 'About us'),
    ).toHaveLength(1)
  })

  test('a single-page site has no subpages', async () => {
    const { ctx } = setup({ homeOnly: true })
    const prepared = await prepareExportArtifactBuild(ctx, {
      sessionId: SESSION,
      target: 'html',
      previewVersion: 2,
    })
    expect(prepared?.source).toBe(HOME)
    expect(prepared?.pages).toEqual([])
  })
})
