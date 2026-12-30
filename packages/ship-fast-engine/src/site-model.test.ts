import { describe, expect, test } from 'bun:test'

import { parseHtmlOutline } from './html-outline.ts'
import {
  buildSiteBlocks,
  buildSitePages,
  collectPageLinks,
  isRuntimeElement,
  moduleKeyToRoute,
  pageModuleKeyFromHref,
  resolvePageModuleKey,
  routeToModuleKey,
  splitPageBlocks,
} from './site-model.ts'

const page = (body: string, head = '<title>Chiya</title>') =>
  `<!DOCTYPE html>\n<html><head>${head}</head><body>${body}</body></html>`

const NAV = '<nav><a href="/">Home</a><a href="/menu">Menu</a></nav>'
const FOOTER =
  '<footer><p>© 2024 Chiya &amp; Momo · +91 98765 43210</p></footer>'

describe('route <-> module key contract', () => {
  test('home is "/" and every other page is its path without slashes', () => {
    expect(routeToModuleKey('/')).toBe('home')
    expect(routeToModuleKey('')).toBe('home')
    expect(routeToModuleKey('/menu')).toBe('menu')
    expect(routeToModuleKey('menu/')).toBe('menu')
    expect(routeToModuleKey('/blog/slow-morning')).toBe('blog/slow-morning')
    expect(moduleKeyToRoute('home')).toBe('/')
    expect(moduleKeyToRoute('menu')).toBe('/menu')
    for (const route of ['/', '/menu', '/blog/x']) {
      expect(moduleKeyToRoute(routeToModuleKey(route))).toBe(route)
    }
  })

  test('page links resolve like preview navigation', () => {
    expect(pageModuleKeyFromHref('/menu')).toBe('menu')
    expect(pageModuleKeyFromHref('index.html#menu')).toBe('home')
    expect(pageModuleKeyFromHref('/')).toBe('home')
    expect(pageModuleKeyFromHref('#story')).toBeUndefined()
    expect(pageModuleKeyFromHref('https://wa.me/91')).toBeUndefined()
    expect(pageModuleKeyFromHref('mailto:a@b.c')).toBeUndefined()
    expect(pageModuleKeyFromHref('/logo.png')).toBeUndefined()
    expect(resolvePageModuleKey('menu.html', new Set(['home', 'menu']))).toBe(
      'menu',
    )
    expect(resolvePageModuleKey('shop', new Set(['home']))).toBeUndefined()
    expect(collectPageLinks(page(NAV))).toEqual(['home', 'menu'])
  })
})

describe('html outline', () => {
  test('reports exact source ranges, skipping comments and raw text', () => {
    const source =
      '<div id="a"><!-- <section> --><script>if (a < b) "</div>"</script><p>x<br>y</p></div><span>z</span>'
    const [div, span] = parseHtmlOutline(source).children
    expect(source.slice(div?.start, div?.end)).toBe(
      '<div id="a"><!-- <section> --><script>if (a < b) "</div>"</script><p>x<br>y</p></div>',
    )
    expect(div?.id).toBe('a')
    expect(source.slice(span?.start, span?.end)).toBe('<span>z</span>')
  })
})

describe('page blocks', () => {
  test('splits a plain HTML page into exact, offset-free-keyed blocks', () => {
    const source = page(
      `${NAV}<main><section id="hero"><h1>Artisan Souvenirs</h1></section><section><h2>Menu</h2><p>Chiya Rs 50</p></section></main>${FOOTER}`,
    )
    const blocks = splitPageBlocks({ moduleKey: 'home', source })
    expect(blocks.map((block) => block.localKey)).toEqual([
      'head:title',
      'body:nav',
      'body:section#hero',
      'body:section',
      'body:footer',
    ])
    for (const block of blocks) {
      expect(
        source.slice(block.start, block.end).startsWith(`<${block.tag}`),
      ).toBe(true)
    }
  })

  test('never turns injected platform runtime into a block', () => {
    const source = page(
      '<section><h1>Hi</h1></section><script data-ship-fast-interaction-runtime="">x()</script><script>(function(){stackUnreadableRows()})()</script><aside data-stock-media-attribution="">Photo</aside>',
      '<title>T</title><style id="sg-base">a{}</style><script>const sgInit=1</script><style>:root{--accent:#E3680F}</style>',
    )
    const tags = splitPageBlocks({ moduleKey: 'home', source }).map(
      (block) => `${block.region}:${block.tag}`,
    )
    expect(tags).toEqual(['head:title', 'head:style', 'body:section'])
    expect(isRuntimeElement('<script>', 'window.SG=SG;sgInit=true')).toBe(true)
  })

  test('detects chrome repeated across pages, and the hero that holds the h1', () => {
    const home = page(
      `${NAV}<header><h1>Lassi</h1><img src="a.jpg"></header><section id="menu"><h2>Menu</h2></section>${FOOTER}`,
    )
    const menu = page(
      `<nav><a href="/" class="x">Home</a><a href="/menu" class="active">Menu</a></nav><header><h1>Paratha</h1></header><section><h2>All dishes</h2></section>${FOOTER.replace('2024', '2024 ')}`,
    )
    const blocks = buildSiteBlocks(
      buildSitePages([
        { moduleKey: 'menu', source: menu },
        { moduleKey: 'home', source: home },
      ]),
    )
    const roles = blocks.map(
      (block) =>
        `${block.moduleKey}:${block.tag}:${block.shared ?? (block.isFirstContent ? 'hero' : '-')}`,
    )
    expect(roles).toEqual([
      'home:title:-',
      'home:nav:nav',
      'home:header:hero',
      'home:section:-',
      'home:footer:footer',
      'menu:title:-',
      'menu:nav:nav',
      'menu:header:hero',
      'menu:section:-',
      'menu:footer:footer',
    ])
  })

  test('a legacy single-template module degrades to one page, never throws', () => {
    const legacy =
      '<script>let currentPage = "/"</script><header><nav><a href="#/">Home</a></nav></header>{#if currentPage === "/"}<section><h1>Old</h1></section>{:else if currentPage === "/menu"}<section><h2>Menu</h2></section>{/if}'
    const blocks = buildSiteBlocks([{ moduleKey: 'home', source: legacy }])
    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      expect(legacy.slice(block.start, block.end).length).toBe(
        block.end - block.start,
      )
    }
  })
})
