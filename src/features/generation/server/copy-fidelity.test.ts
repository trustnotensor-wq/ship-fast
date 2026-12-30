import { describe, expect, test } from 'bun:test'

import type { BriefAnchor } from './brief-anchor'
import {
  inspectCopy,
  regenerationNotes,
  repairCurrency,
  visibleCopy,
} from './copy-fidelity'
import { resolveOutputLocale } from './locale-contract'

const india: BriefAnchor = {
  subject: 'poha shop',
  offerings: [],
  placeAsWritten: [],
  place: 'Indore',
  countryCode: 'IN',
  currencyCode: 'INR',
  photoQuery: 'poha',
}
const hindi = resolveOutputLocale('hi', india)
const page = (body: string, script = '') =>
  `<!doctype html><html lang="hi"><head><title>इंदौर पोहा</title></head><body>${body}${script ? `<script>${script}</script>` : ''}</body></html>`

describe('inspectCopy', () => {
  test('mixed-script words are found in markup and in JS-rendered data', () => {
    const issues = inspectCopy(
      page(
        '<h1>पohaहा जलेबी</h1>',
        `const items=[{name:"ताँbe का गिलास",price:"₹40"}];document.body.insertAdjacentHTML('beforeend',items.map(i=>\`<p>\${i.name}</p>\`).join(''))`,
      ),
      hindi,
    )
    expect(issues.mixedScriptWords).toEqual(['पohaहा', 'ताँbe'])
    expect(regenerationNotes(issues, hindi)).toHaveLength(1)
  })

  test('escape sequences in template literals are not mistaken for Latin letters', () => {
    const issues = inspectCopy(
      page('<h1>पोहा</h1>', 'const t=`\\nठिकाना\\nफोन`;'),
      hindi,
    )
    expect(issues.mixedScriptWords).toEqual([])
  })

  test('an English page for a Hindi brief fails the script share', () => {
    const issues = inspectCopy(
      page(
        '<h1>Street Tea Kahwa</h1><p>The authentic taste of Lucknow chai, served in clay cups.</p>',
      ),
      hindi,
    )
    expect(issues.scriptShare).toBeLessThan(0.6)
    expect(regenerationNotes(issues, hindi).join()).toContain('Hindi')
  })

  test('a clean Hindi page passes', () => {
    const issues = inspectCopy(
      page(
        '<nav><a href="#menu">मेनू</a></nav><h1>इंदौर का पोहा</h1><p>गरम पोहा और कुरकुरी जलेबी, ₹40 से।</p><a href="https://wa.me/1">WhatsApp पर ऑर्डर करें</a>',
        'tailwind.config={theme:{extend:{fontFamily:{sans:["Noto Sans Devanagari","sans-serif"]}}}};const c="flex items-center gap-2";',
      ),
      hindi,
    )
    expect(regenerationNotes(issues, hindi)).toEqual([])
  })

  test('template syntax visible in static markup is a leak', () => {
    const issues = inspectCopy(
      page('<h3>${item.t}</h3><p>{{price}}</p>'),
      hindi,
    )
    expect(issues.templateLeaks).toEqual(['${item.t}', '{{price}}'])
  })

  test('code strings (classes, selectors, scroll positions) are not copy', () => {
    const copy = visibleCopy(
      page(
        '<p>नमस्ते</p>',
        'const a="top bottom", b="flex items-center", c="[data-x] > p", d="Add to cart";',
      ),
    )
    expect(copy).toContain('Add to cart')
    expect(copy).not.toContain('top bottom')
    expect(copy).not.toContain('flex items-center')
  })
})

describe('repairCurrency', () => {
  test('rewrites foreign markers in text and script strings, leaves code alone', () => {
    const { html, replaced } = repairCurrency(
      page(
        '<p>चाय $20</p><p>कुल: 45 USD</p><p>₹30 पहले से सही</p>',
        `const p=[{n:"समोसा",price:"$15"}];const cur='$';const t=\`$\${p[0].price}\`;const f=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});const s=\`\${a}\`;`,
      ),
      hindi,
    )
    expect(html).toContain('<p>चाय ₹20</p>')
    expect(html).toContain('<p>कुल: 45 ₹</p>')
    expect(html).toContain('₹30 पहले से सही')
    expect(html).toContain('price:"₹15"')
    expect(html).toContain('const cur="₹"')
    expect(html).toContain('`₹${p[0].price}`')
    // an ISO code literal becomes the right ISO code, never a symbol
    expect(html).toContain('currency:"INR"')
    // interpolation syntax untouched
    expect(html).toContain('`${a}`')
    expect(replaced).toBeGreaterThanOrEqual(6)
  })

  test('the brief currency is never touched', () => {
    const nepal = resolveOutputLocale('ne', {
      ...india,
      countryCode: 'NP',
      currencyCode: 'NPR',
    })
    const source = page('<p>रू २५० · NPR 300</p>')
    expect(repairCurrency(source, nepal)).toEqual({ html: source, replaced: 0 })
  })

  test('no currency resolved → no-op', () => {
    const source = page('<p>$20</p>')
    expect(
      repairCurrency(source, resolveOutputLocale('hi', null)).replaced,
    ).toBe(0)
  })
})

describe('placeholders and place spelling', () => {
  test('masked phone numbers are placeholders; sizes are not', () => {
    const issues = inspectCopy(
      page('<p>फोन: +९७७-०१-XXXXXXX</p><p>044-2722xxxx</p><p>XXL साइज़</p>'),
      hindi,
    )
    expect(issues.placeholderValues).toEqual(['९७७-०१-XXXXXXX', '044-2722xxxx'])
    expect(regenerationNotes(issues, hindi).join()).toContain('placeholder')
  })

  test('a masked format hint in an input placeholder is not a value', () => {
    const issues = inspectCopy(
      page(
        '<input type="tel" placeholder="+977 98XXXXXXXX"><p>फोन: +977 9841 234567</p>',
      ),
      hindi,
    )
    expect(issues.placeholderValues).toEqual([])
  })

  test('JSX-style and .map() leaks are template leaks', () => {
    const issues = inspectCopy(
      page('<div>{[ {n: "রসগোল্লা"} ].map(item => ( <p>{item.n}</p> ))}</div>'),
      hindi,
    )
    expect(issues.templateLeaks).toContain('{item.n}')
    expect(issues.templateLeaks.some((leak) => leak.startsWith('.map('))).toBe(
      true,
    )
  })

  test('a re-spelled brief place name is reported; word order is free', () => {
    expect(
      inspectCopy(page('<h1>मुंबाई वड़ा पाव</h1>'), hindi, ['मुंबई'])
        .missingPlaceNames,
    ).toEqual(['मुंबई'])
    expect(
      inspectCopy(page('<h1>मुंबई वड़ा पाव</h1>'), hindi, ['मुंबई'])
        .missingPlaceNames,
    ).toEqual([])
    expect(
      inspectCopy(page('<h1>Lakeside, Pokhara</h1>'), hindi, [
        'pokhara lakeside',
      ]).missingPlaceNames,
    ).toEqual([])
    expect(
      inspectCopy(page('<h1>Jai Pur Pottery</h1>'), hindi, ['jaipur'])
        .missingPlaceNames,
    ).toEqual(['jaipur'])
  })
})
