import { describe, expect, test } from 'bun:test'

import { RUNTIME, RUNTIME_CSS } from '@/features/generation/sitegen/runtime'
import { NARROW_VIEWPORT_RUNTIME } from '@/shared/narrow-viewport-runtime'
import {
  isRuntimeElement,
  RUNTIME_SCRIPT_FINGERPRINTS,
} from '@ship-fast/engine/site-model.js'
import { applyUnitEdits } from './apply.ts'
import { runSiteEdit } from './run-site-edit.ts'
import { buildSiteGraph } from './units.ts'
import dhaba from './fixtures/dhaba-hi.json'
import shop from './fixtures/shop-en.json'

/**
 * The generator and the editor share one site-model contract
 * (packages/ship-fast-engine/src/site-model.ts). These fixtures are REAL
 * generator output copied from staging `generatedModules` (one row per page,
 * each a complete HTML document, runtime injected). If the generator's output
 * format changes, this test is where editing breaks — loudly, in CI — instead
 * of every site edit silently returning 422 in production.
 */

const FIXTURES = [
  { name: 'shop-en (2 pages, English)', site: shop },
  { name: 'dhaba-hi (3 pages, Hindi)', site: dhaba },
]

describe.each(FIXTURES)('real generator output: $name', ({ site }) => {
  const graph = buildSiteGraph(site.pages)

  test('every page is a module and every unit is an exact source range', () => {
    expect(graph.pages.map((page) => page.route).sort()).toEqual(
      site.pages
        .map((page) => (page.moduleKey === 'home' ? '/' : `/${page.moduleKey}`))
        .sort(),
    )
    for (const unit of graph.units) {
      for (const copy of unit.copies) {
        const source =
          site.pages.find((page) => page.moduleKey === copy.moduleKey)
            ?.source ?? ''
        expect(source.slice(copy.start, copy.end)).toBe(copy.source)
      }
    }
  })

  test('each page has a hero, and chrome is shared across pages', () => {
    for (const page of graph.pages) {
      expect(
        graph.units.some(
          (unit) => unit.moduleKey === page.moduleKey && unit.role === 'hero',
        ),
      ).toBe(true)
    }
    const shared = graph.units.filter((unit) => unit.kind === 'shared')
    expect(shared.length).toBeGreaterThan(0)
    for (const unit of shared)
      expect(unit.copies.length).toBe(graph.pages.length)
  })

  test('no injected runtime is ever an editable unit', () => {
    for (const unit of graph.units) {
      for (const copy of unit.copies) {
        expect(isRuntimeElement(copy.source.slice(0, 300), copy.source)).toBe(
          false,
        )
      }
    }
  })

  test('a hero edit applies through the engine, touching only that unit', async () => {
    const hero = graph.units.find(
      (unit) => unit.moduleKey === 'home' && unit.role === 'hero',
    )
    const heroSource = hero?.copies[0]?.source ?? ''
    const heading = heroSource.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[0] ?? ''
    expect(heading).not.toBe('')
    const outcome = await runSiteEdit({
      modules: site.pages,
      instruction: 'Change the big hero headline to Fresh Every Morning',
      activeRoute: '/',
      model: async () =>
        JSON.stringify({
          edits: [
            {
              unit: hero?.id,
              find: heading,
              replace: heading.replace(
                />[\s\S]*<\/h1>$/,
                '>Fresh Every Morning</h1>',
              ),
            },
          ],
        }),
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.pages.map((page) => page.moduleKey)).toEqual(['home'])
    const [home] = outcome.pages
    const start = hero?.copies[0]?.start ?? 0
    const end = hero?.copies[0]?.end ?? 0
    expect(home?.after.slice(0, start)).toBe(home?.before.slice(0, start))
    expect(home?.after.endsWith(home.before.slice(end))).toBe(true)
    expect(home?.after).toContain('Fresh Every Morning')
  })

  test('a shared footer edit reaches every page', () => {
    const footer = graph.byId.get('shared:footer')
    const text = footer?.copies[0]?.source.match(/©\s?[\d२०४]+/)?.[0]
    expect(text).toBeDefined()
    const result = applyUnitEdits(
      site.pages,
      [{ unit: 'shared:footer', find: text ?? '', replace: '© 2031' }],
      new Set(['shared:footer']),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pages.length).toBe(site.pages.length)
    for (const page of result.pages) expect(page.after).toContain('© 2031')
  })
})

describe('generator runtime stays outside the editable site', () => {
  test.each([
    ['sitegen RUNTIME', RUNTIME],
    ['sitegen RUNTIME_CSS', RUNTIME_CSS],
    ['narrow viewport runtime', NARROW_VIEWPORT_RUNTIME],
  ])('every element of %s is recognised as runtime', (_name, snippet) => {
    const elements = [
      ...snippet.matchAll(/(<(script|style)\b[^>]*>)([\s\S]*?)<\/\2>/g),
    ]
    expect(elements.length).toBeGreaterThan(0)
    for (const [, openTag = '', , content = ''] of elements) {
      expect(isRuntimeElement(openTag, content)).toBe(true)
    }
  })

  test('fingerprints are still present in the runtime sources', () => {
    const sources = [RUNTIME, NARROW_VIEWPORT_RUNTIME].join('\n')
    expect(
      RUNTIME_SCRIPT_FINGERPRINTS.some((fingerprint) =>
        sources.includes(fingerprint),
      ),
    ).toBe(true)
  })
})
