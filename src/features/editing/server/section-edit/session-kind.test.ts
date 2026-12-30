import { expect, test } from 'bun:test'

import { isHtmlSession } from './session-kind.ts'

test('uses artifact kind instead of a generated preview HTML shape', () => {
  expect(
    isHtmlSession({
      artifactKind: 'generated',
      latestPreview: {
        html: '<!doctype html><html><body>Rendered preview</body></html>',
      },
    }),
  ).toBe(false)
})

test('recognizes legacy HTML artifacts', () => {
  expect(
    isHtmlSession({
      artifactKind: 'html',
      latestPreview: {
        html: '<!doctype html><html><body>Legacy site</body></html>',
      },
    }),
  ).toBe(true)
})
