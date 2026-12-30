import { describe, expect, test } from 'bun:test'

import { repairDroppedMarkupCharacters } from './html-validation'

describe('repairDroppedMarkupCharacters', () => {
  test('restores a close tag whose `</` was dropped onto the text', () => {
    const { html, repaired } = repairDroppedMarkupCharacters(
      '<ul><li>1/2 medium onion, sliced onionli>\n<li>2 eggs</li></ul>',
    )
    expect(html).toBe(
      '<ul><li>1/2 medium onion, sliced onion</li>\n<li>2 eggs</li></ul>',
    )
    expect(repaired).toBe(1)
  })

  test('restores `</svg>` written as a bare nested <svg>', () => {
    const { html } = repairDroppedMarkupCharacters(
      '<svg viewBox="0 0 24 24"><polyline points="18 15 12 9" />\n<svg>\n<span>+12%</span>',
    )
    expect(html).toBe(
      '<svg viewBox="0 0 24 24"><polyline points="18 15 12 9" />\n</svg>\n<span>+12%</span>',
    )
  })

  test('restores a `>` dropped between the attributes and the text', () => {
    const { html } = repairDroppedMarkupCharacters(
      '<div class="preloader__text" Cool-chain cargo</div>\n</div>',
    )
    expect(html).toBe(
      '<div class="preloader__text">Cool-chain cargo</div>\n</div>',
    )
  })

  test('leaves valid markup and prose untouched', () => {
    const valid =
      '<li>Ask for help</li><p>3 > 2 and so on</p><svg><svg viewBox="0 0 1 1"><rect /></svg></svg><a href="#">Read the data</a>'
    expect(repairDroppedMarkupCharacters(valid)).toEqual({
      html: valid,
      repaired: 0,
    })
  })
})
