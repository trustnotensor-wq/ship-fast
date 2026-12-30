import { expect, test } from 'bun:test'
import { parseHTML } from 'linkedom'

import { injectImageFallbackRuntime } from './image-fallback-runtime'

// Execute the injected runtime against a linkedom document. `complete` and
// `naturalWidth` are layout properties linkedom lacks; the tests exercise
// the source-attribute path, which needs neither.
const run = (body: string) => {
  const html = injectImageFallbackRuntime(
    `<!doctype html><html><head></head><body>${body}</body></html>`,
  ).html
  const { document } = parseHTML(html)
  const source = document.querySelector('#sf-image-fallback')?.textContent ?? ''
  const noop = () => undefined
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function('document', 'addEventListener', 'MutationObserver', source)(
    Object.assign(document, { readyState: 'complete' }),
    noop,
    class {
      observe = noop
    },
  )
  return document
}

test('a card image with no usable source is removed with its frame — no letter tile', () => {
  const document = run(
    `<article class="card"><div class="aspect-square"><img src="none" alt="आलू कचौरी"></div><h3>आलू कचौरी</h3><p>₹40</p></article>`,
  )
  const frame = document.querySelector('.aspect-square')
  expect(frame?.getAttribute('style')).toMatch(/display:\s*none/)
  // the card itself and its copy stay
  expect(document.querySelector('.card')?.getAttribute('style')).toBeNull()
  expect(document.querySelector('h3')?.textContent).toBe('आलू कचौरी')
  // never a data: tile with initials
  expect(document.querySelector('img')?.getAttribute('src')).toBeNull()
  expect(document.body.innerHTML).not.toContain('data:image/svg+xml')
})

test('an image sitting directly beside copy hides only itself', () => {
  const document = run(
    `<div class="card"><img src="\${item.img}" alt="x"><h3>Momo</h3></div>`,
  )
  expect(document.querySelector('img')?.getAttribute('style')).toMatch(
    /display:\s*none/,
  )
  expect(document.querySelector('.card')?.getAttribute('style')).toBeNull()
})

test('a supplied image is left alone', () => {
  const document = run(
    `<div><img src="https://images.pexels.com/photos/1/p.jpeg" alt="momo"></div>`,
  )
  expect(document.querySelector('img')?.getAttribute('src')).toBe(
    'https://images.pexels.com/photos/1/p.jpeg',
  )
  expect(document.querySelector('div')?.getAttribute('style')).toBeNull()
})
