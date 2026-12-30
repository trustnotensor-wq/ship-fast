import { describe, expect, test } from 'bun:test'

import { polish } from './polish'
import { repairPageFaults, repairSpilledClass } from './page-repairs'

const page = (body: string) => `<html><head></head><body>${body}</body></html>`

describe('repairSpilledClass', () => {
  test('a class list that closed too early goes back into its attribute (staging logistics logo)', () => {
    const html = repairSpilledClass(
      page(
        '<div class="grid h-8 w-8 grid-cols-2 gap-[1px] p"> border border-border bg-surface"&gt;\n<div class="bg-accent"></div></div>',
      ),
    )
    expect(html).toContain(
      '<div class="grid h-8 w-8 grid-cols-2 gap-[1px] p border border-border bg-surface">\n<div class="bg-accent"></div>',
    )
    expect(html).not.toContain('bg-surface"&gt;')
  })

  test('an unescaped `">` close and variant/arbitrary tokens are rejoined too', () => {
    const html = repairSpilledClass(
      page(
        '<h1 class="text-4xl font-bold">md:text-6xl tracking-[-0.02em] text-white/90">Pune Logistics Hub</h1>',
      ),
    )
    expect(html).toContain(
      '<h1 class="text-4xl font-bold md:text-6xl tracking-[-0.02em] text-white/90">Pune Logistics Hub</h1>',
    )
  })

  test('prose and quoted text after a class attribute are left alone', () => {
    const body =
      '<p class="lead">Hello world"></p><blockquote class="q">"well-known"></blockquote><code class="x">foo-bar"></code><p class="a">Fast, friendly-service and more">.</p><p class="b">Fast friendly-service and more">.</p>'
    expect(repairSpilledClass(page(body))).toBe(page(body))
  })

  test('scripts and styles are never touched', () => {
    const body =
      '<script>el.innerHTML=`<div class="a">b-c">`</script><style>.a::after{content:\'<i class="x">y-z">\'}</style>'
    expect(repairSpilledClass(page(body))).toBe(page(body))
  })

  test('a well-formed page is unchanged', () => {
    const body =
      '<header class="fixed top-0 border-b"><div class="flex gap-3"><span class="mono">AERONEST</span><span id="clock">21:06:53</span></div></header>'
    expect(repairSpilledClass(page(body))).toBe(page(body))
  })
})

describe('spilled class list on every generated page', () => {
  const broken = page(
    '<div class="grid gap-[1px] p"> border border-border bg-surface"&gt;<i></i></div>',
  )

  test('subpages (repairPageFaults) repair it', () => {
    expect(repairPageFaults(broken)).toContain(
      '<div class="grid gap-[1px] p border border-border bg-surface"><i></i></div>',
    )
  })

  test('the homepage (polish) repairs it', () => {
    const html = polish(broken, '')
    expect(html).toContain('p border border-border bg-surface"><i></i>')
    expect(html).not.toContain('bg-surface"&gt;')
  })
})

describe('spilled link target on every generated page', () => {
  // the spill repairs need the `href="#"` that repairDeadControls removes, so they must run first
  test('a subpage (repairPageFaults) restores a tel: target instead of printing it', () => {
    const html = repairPageFaults(
      page(
        '<footer><a href="#">tel:+15551234789"&gt;+1 555 123 4789</a><a href="#">Privacy</a></footer>',
      ),
    )
    expect(html).toContain('<a href="tel:+15551234789">+1 555 123 4789</a>')
    expect(html).not.toContain('tel:+15551234789"&gt;')
    expect(html).toContain('<a>Privacy</a>')
  })

  test('a subpage restores a section anchor whose href closed too early', () => {
    const html = repairPageFaults(
      page(
        '<section id="foodbank"></section><a href="#">foodbank">Food bank hours</a>',
      ),
    )
    expect(html).toContain('<a href="#foodbank">Food bank hours</a>')
    expect(html).not.toContain('foodbank"&gt;')
  })
})
