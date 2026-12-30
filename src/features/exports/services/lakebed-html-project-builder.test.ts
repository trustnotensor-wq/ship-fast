import { describe, expect, test } from 'bun:test'

import { buildLakebedProjectFilesFromHtml } from './lakebed-html-project-builder'

const page = (title: string) =>
  `<!DOCTYPE html><html><head><title>${title}</title></head><body><a href="/">Home</a><a href="/about">About</a><h1>${title}</h1><script>const products = [];</script></body></html>`

const HOME = page('Home page')
const ABOUT = page('About page')
const WEB = page('Web services </script> page')

/** Evaluate the generated client/document.ts and return its page selector. */
const loadStoredDocumentFor = (documentModule: string) =>
  new Function(
    `${documentModule.replace(/^export /gm, '')}\nreturn storedDocumentFor;`,
  )() as (pathname: string) => string

describe('Lakebed project of a multi-page site', () => {
  test('carries every page and selects the stored document by pathname', async () => {
    const { files } = await buildLakebedProjectFilesFromHtml({
      html: HOME,
      pages: [
        { route: '/about', html: ABOUT },
        { route: '/services/web', html: WEB },
      ],
      sessionId: 'session-1',
    })

    const storedDocumentFor = loadStoredDocumentFor(
      files['client/document.ts'] ?? '',
    )
    expect(storedDocumentFor('/')).toBe(HOME)
    expect(storedDocumentFor('/about')).toBe(ABOUT)
    expect(storedDocumentFor('/about/')).toBe(ABOUT)
    expect(storedDocumentFor('/services/web')).toBe(WEB)
    // Unknown routes (and prototype keys) render home.
    expect(storedDocumentFor('/missing')).toBe(HOME)
    expect(storedDocumentFor('/constructor')).toBe(HOME)
    expect(storedDocumentFor('')).toBe(HOME)

    // Page HTML cannot close the module's string early.
    expect(files['client/document.ts']).not.toContain('</script>')
    // The shell writes the page for the current location; the dev surface
    // stays the home document.
    expect(files['client/index.tsx']).toContain(
      'document.write(storedDocumentFor(window.location.pathname))',
    )
    expect(files['index.html']).toBe(HOME)
  })

  test('the binding bridge shell selects by pathname too', async () => {
    const { files } = await buildLakebedProjectFilesFromHtml({
      html: HOME,
      pages: [{ route: '/about', html: ABOUT }],
      siteSpecJson: JSON.stringify({
        lakebed: {
          tables: [{ name: 'notes', fields: { text: { type: 'string' } } }],
          queries: [{ name: 'listNotes', table: 'notes' }],
          mutations: [],
        },
      }),
    })
    expect(files['client/bindings.ts']).toBeDefined()
    expect(files['client/index.tsx']).toContain(
      'document.write(storedDocumentFor(window.location.pathname))',
    )
  })

  test('a single-page site stores just home', async () => {
    const { files } = await buildLakebedProjectFilesFromHtml({ html: HOME })
    const storedDocumentFor = loadStoredDocumentFor(
      files['client/document.ts'] ?? '',
    )
    expect(storedDocumentFor('/')).toBe(HOME)
    expect(storedDocumentFor('/about')).toBe(HOME)
  })

  test('rejects unsafe page routes and empty pages', async () => {
    await expect(
      buildLakebedProjectFilesFromHtml({
        html: HOME,
        pages: [{ route: '/../admin', html: ABOUT }],
      }),
    ).rejects.toThrow(/Unsafe page route/)
    await expect(
      buildLakebedProjectFilesFromHtml({
        html: HOME,
        pages: [{ route: '/about', html: '  ' }],
      }),
    ).rejects.toThrow(/\/about has no rendered HTML/)
  })
})
