import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { moveSourcemaps } from './sourcemap-stash.mjs'

test('moves only .map files, keeps relative paths, and round-trips', () => {
  const root = mkdtempSync(join(tmpdir(), 'stash-'))
  const pub = join(root, 'public')
  const stash = join(root, 'sourcemaps')
  mkdirSync(join(pub, 'assets'), { recursive: true })
  writeFileSync(join(pub, 'assets/a.js'), 'x')
  writeFileSync(join(pub, 'assets/a.js.map'), '{}')

  expect(moveSourcemaps(pub, stash)).toBe(1)
  expect(existsSync(join(pub, 'assets/a.js'))).toBe(true)
  expect(existsSync(join(pub, 'assets/a.js.map'))).toBe(false)
  expect(existsSync(join(stash, 'assets/a.js.map'))).toBe(true)

  expect(moveSourcemaps(stash, pub)).toBe(1)
  expect(existsSync(join(pub, 'assets/a.js.map'))).toBe(true)
  expect(moveSourcemaps(join(root, 'missing'), stash)).toBe(0)
})
