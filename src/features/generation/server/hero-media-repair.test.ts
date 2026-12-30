import { describe, expect, test } from 'bun:test'

import { repairHeroMedia } from './html-validation'

const page = (hero: string) =>
  `<html><head><title>Momo House</title></head><body>${hero}</body></html>`

describe('repairHeroMedia without Tailwind', () => {
  test('the injected layer is positioned by inline styles, not only utilities', () => {
    const { html, injected } = repairHeroMedia(
      page(
        '<section class="hero"><h1>Momo House</h1><p>Steamed daily</p></section>',
      ),
      ['https://images.pexels.com/photos/1/a.jpeg'],
    )
    expect(injected).toBe(true)
    expect(html).toContain(
      'style="position:absolute;inset:0;z-index:-1;overflow:hidden"',
    )
    expect(html).toContain('object-fit:cover')
    expect(html).toMatch(
      /<section class="hero relative isolate" style="position:relative;isolation:isolate">/,
    )
  })

  test('merges into an existing inline style', () => {
    const { html } = repairHeroMedia(
      page(
        '<header style="color:red"><h1>Momo House</h1><p>Steamed daily</p></header>',
      ),
      ['https://images.pexels.com/photos/1/a.jpeg'],
    )
    expect(html).toContain(
      'style="color:red;position:relative;isolation:isolate"',
    )
  })

  test('leaves a hero that already shows its own media alone', () => {
    const hero =
      '<section class="hero"><video src="https://videos.pexels.com/v.mp4"></video><h1>Juno Motion</h1><p>Frames</p></section>'
    const { html, injected } = repairHeroMedia(page(hero), [
      'https://images.pexels.com/photos/1/a.jpeg',
    ])
    expect(injected).toBe(false)
    expect(html).toBe(page(hero))
  })
})
