import { describe, expect, test } from 'bun:test'

import {
  needsShapedScriptTypography,
  repairDocumentHead,
} from './html-validation.ts'

const page = (lang: string) =>
  `<!DOCTYPE html><html lang="${lang}"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title></head><body><nav class="tracking-widest">मेनू</nav></body></html>`

describe('script typography repair', () => {
  test('resolves the page script from CLDR data, not a language list', () => {
    for (const lang of ['hi', 'ne', 'mr', 'ta', 'bn', 'ar', 'zh'])
      expect(needsShapedScriptTypography(lang), lang).toBe(true)
    for (const lang of ['en', 'fr', 'hi-Latn', 'hinglish', ''])
      expect(needsShapedScriptTypography(lang), lang).toBe(false)
  })

  test('neutralizes letter-spacing on non-Latin pages, from the document lang', () => {
    // Subpages call without `lang`; the document's own lang decides.
    const { html, repairs } = repairDocumentHead(page('ne'))
    expect(repairs).toContain('injected_script_typography')
    expect(html).toContain(':where(body) *{letter-spacing:normal!important}')
  })

  test('leaves Latin pages untouched and is idempotent', () => {
    expect(repairDocumentHead(page('en')).repairs).not.toContain(
      'injected_script_typography',
    )
    const once = repairDocumentHead(page('hi')).html
    const twice = repairDocumentHead(once)
    expect(twice.repairs).not.toContain('injected_script_typography')
    expect(twice.html).toBe(once)
  })
})
