import { beforeEach, describe, expect, it, mock } from 'bun:test'
import * as engine from '@ship-fast/engine'

const generateText = mock()
await mock.module('@ship-fast/engine', () => ({
  ...engine,
  generateText: (...args: unknown[]) => generateText(...args),
}))

const { generateSubpagesInParallel, hasRenderableBody } =
  await import('./subpage-orchestration')

const doc = (body: string, head = '') =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>About</title>${head}</head><body>${body}</body></html>`
const fullPage = doc(
  '<header><nav><a href="/">Home</a></nav></header><main><h1>About us</h1><p>We have baked bread in Kathmandu since 1998 for families across the valley.</p></main>',
)
// A truncated answer: the head only, as staging persisted it for /shop.
const headOnly = doc(
  '',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><style>body{margin:0}</style>',
)

describe('hasRenderableBody', () => {
  it('rejects a head-only document', () => {
    expect(hasRenderableBody(headOnly)).toBe(false)
  })

  it('accepts a page with visible content', () => {
    expect(hasRenderableBody(fullPage)).toBe(true)
  })

  it('accepts a client-rendered mount with a substantial authored script', () => {
    const vue = doc(
      `<div id="app"></div><script type="module">${'const t = `<section>Pricing</section>`;'.repeat(40)}</script>`,
    )
    expect(hasRenderableBody(vue)).toBe(true)
  })
})

describe('generateSubpagesInParallel', () => {
  beforeEach(() => generateText.mockReset())

  it('retries a page whose first answer has no body', async () => {
    generateText.mockResolvedValueOnce(headOnly).mockResolvedValueOnce(fullPage)
    const pages = await generateSubpagesInParallel({
      homepageSource: fullPage,
      pages: ['/about'],
      prompt: 'bakery with about page',
    })
    expect(generateText).toHaveBeenCalledTimes(2)
    expect(pages.map((page) => page.path)).toEqual(['/about'])
    expect(pages[0].html).toContain('About us')
  })

  it('drops a page after the bounded attempts fail', async () => {
    generateText.mockResolvedValue(headOnly)
    const pages = await generateSubpagesInParallel({
      homepageSource: fullPage,
      pages: ['/about'],
    })
    expect(generateText).toHaveBeenCalledTimes(2)
    expect(pages).toEqual([])
  })

  it('tells the model which internal pages exist', async () => {
    generateText.mockResolvedValue(fullPage)
    await generateSubpagesInParallel({
      homepageSource: fullPage,
      pages: ['/about', '/contact'],
    })
    const userMessage = String(generateText.mock.calls[0][2])
    expect(userMessage).toContain('["/","/about","/contact"]')
  })
})
