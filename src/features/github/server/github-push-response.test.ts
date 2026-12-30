import { describe, expect, test } from 'bun:test'

import { validateExportFiles } from './github-push-response'

const page = (title: string) =>
  `<!DOCTYPE html><html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`

describe('validateExportFiles for GitHub push', () => {
  test('accepts a multi-page static site', () => {
    expect(
      validateExportFiles('html', {
        'index.html': page('Home'),
        'about/index.html': page('About'),
        'services/web/index.html': page('Web'),
        'sitemap.xml': '<urlset />',
      }),
    ).toBeNull()
  })

  test('rejects a site where any page is not a rendered document', () => {
    expect(
      validateExportFiles('html', {
        'index.html': page('Home'),
        'about/index.html': '   ',
      }),
    ).toBe('Export artifact is missing rendered HTML.')
    expect(
      validateExportFiles('html', {
        'index.html': page('Home'),
        'about/index.html':
          '<!DOCTYPE html><html><body><div class="renderer-error">Failed to render: boom</div></body></html>',
      }),
    ).toBe('Export artifact is not a rendered static site.')
  })

  test('rejects path traversal and absolute paths for every target', () => {
    for (const path of [
      '../escape/index.html',
      '/etc/index.html',
      'a/../../b',
    ]) {
      for (const target of ['html', 'next', 'lakebed'] as const) {
        expect(
          validateExportFiles(target, {
            'index.html': page('Home'),
            'package.json': '{}',
            'app/layout.tsx': '',
            'client/index.tsx': '',
            'server/index.ts': '',
            [path]: page('Evil'),
          }),
        ).toBe('Export artifact contains an unsafe file path.')
      }
    }
  })

  test('still requires index.html for static sites', () => {
    expect(
      validateExportFiles('html', { 'about/index.html': page('About') }),
    ).toBe('Export artifact is missing index.html.')
  })
})
