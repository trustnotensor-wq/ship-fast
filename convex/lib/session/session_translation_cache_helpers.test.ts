import { describe, expect, test } from 'bun:test'

import {
  applyCachedTranslationsToHtmlSource,
  applyCachedTranslationsToSource,
  decodeHtmlEntities,
  extractHtmlSourceStrings,
  loadCachedTranslationsForSource,
} from './session_translation_cache_helpers'

const page = (body: string, lang = 'en') =>
  `<!DOCTYPE html>\n<html lang="${lang}" data-sg-motion="standard"><head><title>Chiya &amp; Momo</title></head><body>${body}</body></html>`

const translateAll = (source: string, dictionary: Record<string, string>) =>
  extractHtmlSourceStrings(source).map((sourceText) => ({
    sourceText,
    translation: dictionary[sourceText] ?? sourceText,
  }))

describe('HTML entity handling', () => {
  test('extraction hands translators decoded text', () => {
    const strings = extractHtmlSourceStrings(
      page('<span class="logo">CHIYA &amp; MOMO</span><p>We&rsquo;re open</p>'),
    )
    expect(strings).toContain('CHIYA & MOMO')
    expect(strings).toContain('We’re open')
    expect(strings.some((value) => value.includes('&amp;'))).toBe(false)
  })

  test('entity text is re-inserted translated and escaped', () => {
    const source = page('<span class="logo">CHIYA &amp; MOMO</span>')
    const output = applyCachedTranslationsToHtmlSource(source, [
      { sourceText: 'CHIYA & MOMO', translation: 'चिया <र> मोमो' },
    ])
    expect(output).toContain('<span class="logo">चिया &lt;र&gt; मोमो</span>')
  })

  test('decodes numeric references and leaves unknown names alone', () => {
    expect(decodeHtmlEntities('&#169; 2026 &#x2014; &bogus;')).toBe(
      '© 2026 — &bogus;',
    )
  })
})

describe('applyCachedTranslationsToHtmlSource', () => {
  test('translates multi-line text nodes the extractor collapsed', () => {
    const source = page(
      '<p class="lead">\n  Handpicked goods from\n  the heart of Kathmandu.\n</p>',
    )
    const [sourceText] = extractHtmlSourceStrings(source).filter((value) =>
      value.startsWith('Handpicked'),
    )
    expect(sourceText).toBe('Handpicked goods from the heart of Kathmandu.')
    const output = applyCachedTranslationsToHtmlSource(source, [
      { sourceText, translation: 'काठमाडौँका सामानहरू।' },
    ])
    expect(output).toContain('<p class="lead">\n  काठमाडौँका सामानहरू।\n</p>')
  })

  test('inserts translations literally (no $& replacement patterns)', () => {
    const output = applyCachedTranslationsToHtmlSource(page('<b>Price</b>'), [
      { sourceText: 'Price', translation: 'मूल्य $& $$' },
    ])
    expect(output).toContain('<b>मूल्य $&amp; $$</b>')
  })

  test('sets <html lang> to the target locale and keeps markup structure', () => {
    const source = page(
      '<h1 class="font-display text-5xl"><span class="block">Artisan</span></h1><input placeholder="Search items...">',
    )
    const output = applyCachedTranslationsToHtmlSource(
      source,
      translateAll(source, {
        Artisan: 'கைவினைஞர்',
        'Search items...': 'தேடு...',
        'Chiya & Momo': 'சியா & மோமோ',
      }),
      'ta',
    )
    expect(output).toContain('<html lang="ta" data-sg-motion="standard">')
    expect(output).toContain(
      '<h1 class="font-display text-5xl"><span class="block">கைவினைஞர்</span></h1>',
    )
    expect(output).toContain('placeholder="தேடு..."')
    expect(output).toContain('<title>சியா &amp; மோமோ</title>')
    const tags = (html: string) =>
      html
        .match(/<[a-z][^>]*>/gi)
        ?.map((tag) => tag.replace(/(placeholder|lang)="[^"]*"/g, '')) ?? []
    expect(tags(output)).toEqual(tags(source))
  })

  test('adds lang when the html tag has none', () => {
    const output = applyCachedTranslationsToHtmlSource(
      '<html><body><p>Menu</p></body></html>',
      [{ sourceText: 'Menu', translation: 'মেনু' }],
      'bn',
    )
    expect(output).toBe('<html lang="bn"><body><p>মেনু</p></body></html>')
  })
})

describe('published / exported HTML documents', () => {
  test('applyCachedTranslationsToSource translates HTML text nodes, not only quoted strings', () => {
    const source = page(
      '<h2 class="text-sand">Local Treasures</h2><a href="#shop">Shop</a>',
    )
    const output = applyCachedTranslationsToSource(source, [
      { sourceText: 'Local Treasures', translation: 'स्थानीय खजाने' },
      { sourceText: 'Shop', translation: 'दुकान' },
    ])
    expect(output).toContain('<h2 class="text-sand">स्थानीय खजाने</h2>')
    expect(output).toContain('<a href="#shop">दुकान</a>')
  })

  test('loadCachedTranslationsForSource looks up HTML text-node strings', async () => {
    const source = page('<h2>Local Treasures</h2>')
    const looked: string[] = []
    const ctx = {
      db: {
        query: () => ({
          withIndex: (_name: string, build: (q: unknown) => unknown) => {
            let key = ''
            const q = {
              eq: (_field: string, value: string) => {
                key = value
                return q
              },
            }
            build(q)
            looked.push(key)
            return {
              unique: async () =>
                key === 'hi\nLocal Treasures'
                  ? {
                      sourceText: 'Local Treasures',
                      translation: 'स्थानीय खजाने',
                    }
                  : null,
            }
          },
        }),
      },
    }
    const translations = await loadCachedTranslationsForSource(
      ctx as never,
      'hi',
      source,
    )
    expect(looked).toContain('hi\nLocal Treasures')
    expect(translations).toEqual([
      { sourceText: 'Local Treasures', translation: 'स्थानीय खजाने' },
    ])
  })
})
