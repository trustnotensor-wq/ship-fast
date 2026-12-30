import { describe, expect, test } from 'bun:test'

import { normalizeGeneratedVideoMedia } from './generation-media'
import { assemble } from '../sitegen/runtime'

const retrieved = [
  { url: 'https://videos.pexels.com/video-files/123/clip.mp4' },
]
const page = (body: string) =>
  `<!doctype html><html><head></head><body>${body}</body></html>`

describe('normalizeGeneratedVideoMedia — script literals', () => {
  test('keeps non-video URLs: CDN modules, import maps, links', () => {
    const html = page(
      `<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"}}</script>` +
        `<script type="module">import * as m from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm';window.L=m</script>` +
        `<script>const wa = "https://wa.me/9779800000000";</script>`,
    )
    const out = normalizeGeneratedVideoMedia(html, retrieved).html
    expect(out).toContain(
      '"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"',
    )
    expect(out).toContain(
      "from 'https://cdn.jsdelivr.net/npm/lenis@1.1.14/+esm'",
    )
    expect(out).toContain('"https://wa.me/9779800000000"')
    expect(out).not.toContain('none')
  })

  test('neutralises an unapproved stock clip', () => {
    const out = normalizeGeneratedVideoMedia(
      page(
        `<script>const v = "https://videos.pexels.com/video-files/999/other.mp4";</script>`,
      ),
      retrieved,
    )
    expect(out.html).toContain('const v = "none"')
    expect(out.repairs).toContain('dropped_unverified_stock_video')
  })

  test('keeps a retrieved clip', () => {
    const out = normalizeGeneratedVideoMedia(
      page(
        `<script>const v = "https://videos.pexels.com/video-files/123/clip.mp4";</script>`,
      ),
      retrieved,
    ).html
    expect(out).toContain(
      '"https://videos.pexels.com/video-files/123/clip.mp4"',
    )
  })

  test('the runtime survives: import map and Lenis loader keep their URLs', () => {
    const out = normalizeGeneratedVideoMedia(
      assemble(page('<p>x</p>')),
      [],
    ).html
    expect(out).not.toMatch(/"(?:three|gsap|lenis)":"none"/)
    expect(out).toContain('lenis@1.1.14/+esm')
  })
})
