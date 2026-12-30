import { describe, expect, mock, test } from 'bun:test'
import { getFunctionName } from 'convex/server'

import { hashSource } from '../../../../../convex/lib/source_hash'
import type { SectionEditClient } from '../section-edit/types.ts'
import shop from './fixtures/shop-en.json'

// The isolate driver loads a native addon at import time; site edits never
// use it. The kill-switch read would hit Convex.
mock.module('@tanstack/ai-isolate-node', () => ({
  createNodeIsolateDriver: () => ({}),
}))
mock.module('@/lib/generation-enabled', () => ({
  isGenerationEnabledHttp: async () => true,
  generationDisabledResponse: () => new Response(null, { status: 503 }),
}))
const { createSectionEditResponse } = await import('../section-edit/handler.ts')

/**
 * The real HTTP handler for "Edit with AI" with nothing selected, on REAL
 * generator output (two page modules from staging). Before this change the
 * handler passed only the home module to a Svelte-route analyzer and every
 * such edit ended in 422 site_edit_unsupported.
 */

type Call = { name: string; args: Record<string, unknown> }

const makeClient = (pages: Array<{ moduleKey: string; source: string }>) => {
  const calls: Call[] = []
  const home = pages.find((page) => page.moduleKey === 'home')
  const client = {
    query: async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as never)
      calls.push({ name, args })
      if (name === 'sessions:getGenerationView') {
        return {
          artifactKind: 'html',
          homeModule: home ? { source: home.source } : null,
          latestPreview: { html: home?.source, version: 7 },
        }
      }
      if (name === 'sessions:getSitePages') return pages
      if (name === 'sessions:getRecentPromptEdits') return []
      throw new Error(`unexpected query ${name}`)
    },
    mutation: async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as never)
      calls.push({ name, args })
      if (name === 'sessions:applySitePageEdits') {
        return {
          previewVersion: 8,
          saved: true,
          changedModuleKeys: (args.pages as Array<{ moduleKey: string }>).map(
            (page) => page.moduleKey,
          ),
        }
      }
      return null
    },
  } as unknown as SectionEditClient
  return { client, calls }
}

const request = (body: Record<string, unknown>) =>
  new Request('http://local/api/sessions/s1/section-edit', {
    method: 'POST',
    headers: {
      authorization: 'Bearer token',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })

const siteContext = (activeRoute: string) => ({
  activeRoute,
  basePreviewVersion: 7,
  scope: 'site',
  viewportHtml: '',
  viewport: { width: 1280, height: 800 },
})

const run = (
  pages: Array<{ moduleKey: string; source: string }>,
  body: Record<string, unknown>,
  reply: (prompt: { system: string; user: string }) => string,
) => {
  const { client, calls } = makeClient(pages)
  const prompts: string[] = []
  const response = createSectionEditResponse('s1', request(body), {
    client,
    entitlementClient: async () => ({ allowed: true, code: 'ok' }),
    moderate: async () => undefined,
    generate: async (_model, system, user) => {
      prompts.push(user)
      return reply({ system, user })
    },
    generateWithTools: async () => ({}),
  })
  return { response, calls, prompts }
}

describe('site-scope AI edit through the HTTP handler', () => {
  test('edits the shop page module, sending only scoped units', async () => {
    const shopPage = shop.pages.find((page) => page.moduleKey === 'shop')
    const { response, calls, prompts } = run(
      shop.pages,
      {
        instruction: "On the shop page, change 'Shop Now' to 'Browse the shop'",
        siteContext: siteContext('/shop'),
      },
      () => {
        throw new Error('an explicit replacement needs no model call')
      },
    )
    const result = await response
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({
      mode: 'site-units',
      previewVersion: 8,
      pages: ['shop'],
    })
    expect(prompts).toEqual([])
    const save = calls.find(
      (call) => call.name === 'sessions:applySitePageEdits',
    )
    const [page] = (save?.args.pages ?? []) as Array<{
      moduleKey: string
      baseSourceHash: string
      source: string
    }>
    expect(page?.moduleKey).toBe('shop')
    expect(page?.baseSourceHash).toBe(hashSource(shopPage?.source ?? ''))
    expect(page?.source).toContain('Browse the shop')
    expect(save?.args.expectedPreviewVersion).toBe(7)
  })

  test('a model edit on a shared footer is saved on every page', async () => {
    const { response, calls, prompts } = run(
      shop.pages,
      {
        instruction: 'Update the footer copyright year to 2025',
        siteContext: siteContext('/'),
      },
      () =>
        JSON.stringify({
          edits: [{ unit: 'shared:footer', find: '© 2024', replace: '© 2025' }],
        }),
    )
    const result = await response
    expect(result.status).toBe(200)
    // Cheap context: skeleton + scoped units, never the whole site.
    const siteChars = shop.pages.reduce(
      (sum, page) => sum + page.source.length,
      0,
    )
    expect(prompts[0]?.length ?? 0).toBeLessThan(siteChars / 4)
    const save = calls.find(
      (call) => call.name === 'sessions:applySitePageEdits',
    )
    const pages = (save?.args.pages ?? []) as Array<{
      moduleKey: string
      source: string
    }>
    expect(pages.map((page) => page.moduleKey).sort()).toEqual(['home', 'shop'])
    for (const page of pages) expect(page.source).toContain('© 2025')
  })

  test('an impossible request is a 422 with the reason, and nothing is saved', async () => {
    const { response, calls } = run(
      shop.pages,
      { instruction: 'Add a new blog page', siteContext: siteContext('/') },
      () => '{"decline":"Adding pages is not supported yet."}',
    )
    const result = await response
    expect(result.status).toBe(422)
    expect(await result.json()).toEqual({
      code: 'site_edit_unsupported',
      error: 'Adding pages is not supported yet.',
    })
    expect(
      calls.some((call) => call.name === 'sessions:applySitePageEdits'),
    ).toBe(false)
  })

  test('a stale preview is rejected before any model call', async () => {
    const { response, prompts } = run(
      shop.pages,
      {
        instruction: 'Update the footer',
        siteContext: { ...siteContext('/'), basePreviewVersion: 6 },
      },
      () => '{}',
    )
    expect((await response).status).toBe(409)
    expect(prompts).toEqual([])
  })
})
