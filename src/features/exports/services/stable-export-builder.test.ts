import { describe, expect, test } from 'bun:test'
import { Buffer } from 'node:buffer'

import type { StableExportInput } from './stable-artifact-contract'
import {
  buildDownloadFromStableArtifact,
  buildExportFromStableArtifact,
} from './stable-export-builder'

const page = (title: string, links: string) =>
  `<!DOCTYPE html><html><head><title>${title}</title></head><body><nav>${links}</nav><h1>${title}</h1></body></html>`

const NAV =
  '<a href="/">Home</a><a href="/about">About</a><a href="/contact">Contact</a>'
const HOME = page('Acme Home', NAV)
const ABOUT = page('About Acme', NAV)
const CONTACT = page('Contact Acme', NAV)

const input = (
  target: StableExportInput['target'],
  pages: StableExportInput['artifact']['pages'],
): StableExportInput => ({
  artifact: {
    html: HOME,
    ...(pages === undefined ? {} : { pages }),
    siteSpecJson: JSON.stringify({ projectName: 'Acme' }),
  },
  sessionId: 'session-1',
  target,
})

const THREE_PAGES = [
  { route: '/contact', html: CONTACT },
  { route: '/about', html: ABOUT },
]

/** Read a stored (uncompressed) zip as path -> text. */
const readZip = (body: string | Uint8Array): Record<string, string> => {
  const bytes = Buffer.from(body)
  const entries: Record<string, string> = {}
  let offset = 0
  while (bytes.readUInt32LE(offset) === 0x04034b50) {
    const size = bytes.readUInt32LE(offset + 18)
    const nameLength = bytes.readUInt16LE(offset + 26)
    const extraLength = bytes.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const dataStart = nameStart + nameLength + extraLength
    const name = bytes.subarray(nameStart, nameStart + nameLength).toString()
    entries[name] = bytes.subarray(dataStart, dataStart + size).toString()
    offset = dataStart + size
  }
  return entries
}

const build = async (exportInput: StableExportInput) => {
  const artifact = await buildExportFromStableArtifact(exportInput)
  const download = await buildDownloadFromStableArtifact(
    exportInput,
    artifact.files,
    artifact.download,
  )
  return { files: artifact.files, download }
}

describe('static HTML export of a multi-page site', () => {
  test('ships every page as <route>/index.html in a zip download', async () => {
    const { files, download } = await build(input('html', THREE_PAGES))

    expect(download.contentType).toBe('application/zip')
    expect(download.filename).toBe('acme-html.zip')
    const zipped = readZip(download.body)
    expect(Object.keys(zipped).sort()).toEqual([
      'README.md',
      'about/index.html',
      'contact/index.html',
      'index.html',
      'llms.txt',
      'robots.txt',
      'sitemap.xml',
    ])
    expect(download.fileCount).toBe(7)
    expect(zipped).toEqual(files)
    expect(zipped['index.html']).toContain('<h1>Acme Home</h1>')
    expect(zipped['about/index.html']).toContain('<h1>About Acme</h1>')
    expect(zipped['contact/index.html']).toContain('<h1>Contact Acme</h1>')
    for (const path of ['index.html', 'about/index.html', 'contact/index.html'])
      expect(zipped[path]).toContain('href="/llms.txt"')
    // In-site links keep their root-absolute routes, which the directory
    // layout serves.
    expect(zipped['about/index.html']).toContain('href="/contact"')
  })

  test('sitemap and llms.txt list every real route', async () => {
    const { files } = await build(input('html', THREE_PAGES))
    const locs = [...(files['sitemap.xml'] ?? '').matchAll(/<loc>([^<]+)</g)]
      .map((match) => match[1])
      .sort()
    expect(locs).toEqual([
      'https://example.com/',
      'https://example.com/about',
      'https://example.com/contact',
    ])
    expect(files['llms.txt']).toContain('- Page: https://example.com/about')
    expect(files['llms.txt']).toContain('- Page: https://example.com/contact')
  })

  test('a single-page site still downloads as one HTML file', async () => {
    for (const pages of [undefined, []]) {
      const { files, download } = await build(input('html', pages))
      expect(download.contentType).toBe('text/html; charset=utf-8')
      expect(download.filename).toBe('acme.html')
      expect(download.fileCount).toBe(1)
      expect(download.body).toBe(files['index.html'] ?? '')
      expect(Object.keys(files).sort()).toEqual([
        'README.md',
        'index.html',
        'llms.txt',
        'robots.txt',
        'sitemap.xml',
      ])
      expect(files['sitemap.xml']).toContain('<loc>https://example.com/</loc>')
      expect(files['sitemap.xml']?.match(/<loc>/g)?.length).toBe(1)
    }
  })

  test('rejects page routes that are not plain slug paths', async () => {
    for (const route of [
      '/../escape',
      '/a/../../b',
      'about',
      '/',
      '/about/',
      '/C:/x',
      '/[slug]',
      '/(group)',
      '/sitemap.xml',
      '/with space',
    ]) {
      await expect(
        buildExportFromStableArtifact(input('html', [{ route, html: ABOUT }])),
      ).rejects.toThrow(/Unsafe page route|Duplicate page route/)
    }
  })

  test('rejects two pages with the same route', async () => {
    await expect(
      buildExportFromStableArtifact(
        input('html', [
          { route: '/about', html: ABOUT },
          { route: '/about', html: CONTACT },
        ]),
      ),
    ).rejects.toThrow(/Duplicate page route/)
  })
})

describe('framework exports of a multi-page site', () => {
  test('Next writes one app route per page, each embedding its page', async () => {
    const { files } = await build(
      input('next', [...THREE_PAGES, { route: '/services/web', html: ABOUT }]),
    )
    expect(Object.keys(files).sort()).toEqual([
      'README.md',
      'app/about/page.tsx',
      'app/artifact-frame.tsx',
      'app/contact/page.tsx',
      'app/layout.tsx',
      'app/page.tsx',
      'app/services/web/page.tsx',
      'package.json',
    ])
    expect(files['app/page.tsx']).toContain('from "./artifact-frame"')
    expect(files['app/page.tsx']).toContain('Acme Home')
    expect(files['app/about/page.tsx']).toContain('from "../artifact-frame"')
    expect(files['app/about/page.tsx']).toContain('About Acme')
    expect(files['app/about/page.tsx']).not.toContain('Acme Home')
    expect(files['app/services/web/page.tsx']).toContain(
      'from "../../artifact-frame"',
    )
    // The frame shell routes in-site link clicks to the known routes.
    expect(files['app/artifact-frame.tsx']).toContain(
      JSON.stringify(['/', '/about', '/contact', '/services/web']),
    )
    expect(files['app/artifact-frame.tsx']).toContain('router.push')
    // Every embedded page carries the navigation bridge.
    expect(files['app/contact/page.tsx']).toContain(
      'data-ship-fast-frame-navigation',
    )
  })

  test('React keeps a route table over every page and switches by pathname', async () => {
    const { files, download } = await build(input('react', THREE_PAGES))
    const pagesModule = files['src/pages.ts'] ?? ''
    for (const [route, title] of [
      ['/', 'Acme Home'],
      ['/about', 'About Acme'],
      ['/contact', 'Contact Acme'],
    ]) {
      expect(pagesModule).toContain(`${JSON.stringify(route)}: `)
      expect(pagesModule).toContain(title)
    }
    expect(files['src/page.tsx']).toContain('window.location.pathname')
    expect(files['src/page.tsx']).toContain('popstate')
    expect(files['src/page.tsx']).toContain('window.history.pushState')
    expect(download.contentType).toBe('application/zip')
    expect(Object.keys(readZip(download.body)).sort()).toEqual(
      Object.keys(files).sort(),
    )
  })

  test('the frame bridge turns in-site link clicks into navigate messages', async () => {
    const { files } = await build(input('react', THREE_PAGES))
    const pagesModule = files['src/pages.ts'] ?? ''
    const table = new Function(
      `${pagesModule.replace(/^export const ARTIFACT_PAGES: Record<string, string> =/m, 'return')}`,
    )() as Record<string, string>
    const bridge =
      table['/about']?.match(
        /<script data-ship-fast-frame-navigation>([\s\S]*?)<\/script>/,
      )?.[1] ?? ''
    expect(bridge).not.toBe('')

    const run = (href: string) => {
      let onClick: ((event: unknown) => void) | undefined
      const posted: unknown[] = []
      let prevented = false
      const fakeDocument = {
        addEventListener: (_: string, handler: (event: unknown) => void) => {
          onClick = handler
        },
        getElementById: () => null,
      }
      const fakeParent = {
        postMessage: (message: unknown) => posted.push(message),
      }
      new Function('document', 'parent', 'window', bridge)(
        fakeDocument,
        fakeParent,
        { scrollTo: () => undefined },
      )
      const link = {
        target: '',
        getAttribute: () => href,
        hasAttribute: () => false,
      }
      onClick?.({
        defaultPrevented: false,
        button: 0,
        target: { closest: () => link },
        preventDefault: () => {
          prevented = true
        },
      })
      return { posted, prevented }
    }

    expect(run('/contact')).toEqual({
      posted: [{ type: 'ship-fast:navigate', route: '/contact', hash: '' }],
      prevented: true,
    })
    expect(run('/#team').posted).toEqual([
      { type: 'ship-fast:navigate', route: '/', hash: '#team' },
    ])
    // Same page: scroll in the frame, no navigation.
    expect(run('/about')).toEqual({ posted: [], prevented: true })
    expect(run('#team')).toEqual({ posted: [], prevented: true })
    // Not a page of this site / external: left to the browser.
    expect(run('/pricing')).toEqual({ posted: [], prevented: false })
    expect(run('https://example.org/')).toEqual({
      posted: [],
      prevented: false,
    })
  })
})
