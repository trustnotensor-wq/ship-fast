import { describe, expect, test } from 'bun:test'

import {
  isExportBuildInputPayload,
  stableExportInputFromBuildInput,
  type ExportBuildInputPayload,
} from './export-build-input'

const doc = (body: string) =>
  `<!DOCTYPE html><html><head><title>Acme</title></head><body><img data-slot="logo-image" src="/old-logo.png" alt="Acme"><p>Welcome</p>${body}</body></html>`

const buildInput = (pages?: ExportBuildInputPayload['pages']) => ({
  sessionId: 'session-1',
  target: 'html' as const,
  source: doc('<h1>Home</h1>'),
  ...(pages === undefined ? {} : { pages }),
  edits: [{ editType: 'text', beforeText: 'Welcome', afterText: 'Hello' }],
  translations: [{ sourceText: 'Our story', translation: 'Notre histoire' }],
  selectedBrandLogo: { name: 'Acme', logo: 'https://cdn.example/logo.png' },
})

describe('stableExportInputFromBuildInput', () => {
  test('prepares every page; edits stay on home', () => {
    const payload = buildInput([
      { route: '/about', source: doc('<h1>Our story</h1>') },
    ])
    expect(isExportBuildInputPayload(payload)).toBe(true)

    const { artifact } = stableExportInputFromBuildInput(payload, 'html')
    expect(artifact.html).toContain('<p>Hello</p>')
    expect(artifact.html).toContain('https://cdn.example/logo.png')

    expect(artifact.pages).toHaveLength(1)
    const about = artifact.pages?.[0]
    expect(about?.route).toBe('/about')
    // Home-only edits are not applied to other pages ...
    expect(about?.html).toContain('<p>Welcome</p>')
    // ... while translations and the selected logo are site-wide.
    expect(about?.html).toContain('Notre histoire')
    expect(about?.html).toContain('https://cdn.example/logo.png')
  })

  test('a single-page input yields no pages', () => {
    const { artifact } = stableExportInputFromBuildInput(buildInput(), 'html')
    expect(artifact.pages).toBeUndefined()
  })

  test('rejects malformed pages in the payload', () => {
    expect(
      isExportBuildInputPayload({ ...buildInput(), pages: [{ route: '/x' }] }),
    ).toBe(false)
    expect(isExportBuildInputPayload({ ...buildInput(), pages: 'x' })).toBe(
      false,
    )
  })
})
