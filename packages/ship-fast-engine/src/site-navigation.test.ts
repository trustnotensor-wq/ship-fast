import { describe, expect, test } from 'bun:test'

import {
  collectFragmentIds,
  compileEditedPage,
  compileSiteNavigation,
  planSiteRoutes,
  resolvePageLink,
} from './site-navigation.ts'

const page = (body: string) =>
  `<!DOCTYPE html>\n<html lang="en"><head><title>t</title></head><body>${body}</body></html>`
const home = (html: string, routes: string[]) =>
  compileSiteNavigation(html, { routes, currentRoute: '/' })

describe('resolvePageLink', () => {
  test('every spelling of a page resolves to its canonical route', () => {
    for (const href of [
      '/about',
      'about',
      './about/',
      '/About.html',
      '/about.htm',
      '/about/index.html',
      'https://generated-site.invalid/about',
    ])
      expect(resolvePageLink(href)?.route).toBe('/about')
    for (const href of ['/', '/index.html', 'index', './'])
      expect(resolvePageLink(href)?.route).toBe('/')
    expect(resolvePageLink('/about#team')).toEqual({
      route: '/about',
      suffix: '#team',
    })
  })

  test('anchors, external URLs, schemes and assets are not page links', () => {
    for (const href of [
      '#menu',
      '?q=1',
      'https://example.com/about',
      '//cdn.example.com/x',
      'mailto:a@b.c',
      'tel:+1',
      'javascript:void(0)',
      '/logo.png',
      '/styles.css',
    ])
      expect(resolvePageLink(href)).toBeUndefined()
  })
})

describe('planSiteRoutes', () => {
  test('the homepage links decide the pages, shared nav first, capped', () => {
    const html = page(
      '<p><a href="/signup">Sign up</a></p><header><nav><a href="/">Home</a><a href="/About.html">About</a><a href="/menu">Menu</a></nav></header><footer><a href="/contact">Contact</a><a href="/blog/post-1">Deep</a></footer>',
    )
    expect(planSiteRoutes(html, [], 5)).toEqual([
      '/about',
      '/menu',
      '/contact',
      '/blog/post-1',
      '/signup',
    ])
    expect(planSiteRoutes(html, [], 2)).toEqual(['/about', '/menu'])
  })

  test('a planned page is a page only when the homepage links it', () => {
    const html = page('<nav><a href="/about">About</a></nav>')
    expect(planSiteRoutes(html, ['/about', '/pricing'], 5)).toEqual(['/about'])
  })

  test('a #slug nav link with no section on the page is the planned page', () => {
    const anchorsOnly = page(
      '<nav><a href="#menu">Menu</a><a href="#story">Story</a></nav><section id="story"></section>',
    )
    expect(planSiteRoutes(anchorsOnly, ['/menu', '/story'], 5)).toEqual([
      '/menu',
    ])
    expect(planSiteRoutes(anchorsOnly, [], 5)).toEqual([])
  })

  test('data-nav names a page unless a section on the page has that id', () => {
    const html = page(
      '<nav><button data-nav="pricing">Pricing</button><button data-nav="faq">FAQ</button></nav><section data-page="faq"></section>',
    )
    expect(planSiteRoutes(html, [], 5)).toEqual(['/pricing'])
  })

  test('ignores templates and downloads', () => {
    const html = page(
      '<template><a href="/ghost">g</a></template><a download href="/report">r</a>',
    )
    expect(planSiteRoutes(html, [], 5)).toEqual([])
  })
})

describe('compileSiteNavigation', () => {
  test('returns the input untouched when every page link is canonical', () => {
    const html = page(
      '<nav><a href="/">Home</a><a href="/about">About</a><a href="#menu">Menu</a></nav><section id="menu"></section><a href="https://example.com/x">x</a><a href="/logo.png">logo</a>',
    )
    expect(home(html, ['/', '/about'])).toEqual({
      html,
      rewritten: [],
      pruned: [],
    })
  })

  test('rewrites every page link to its canonical route and nothing else', () => {
    const result = home(
      page(
        '<nav><a class="x" href="/About.html">About</a> <a href=\'./contact/\'>Contact</a> <a href=menu.htm>Menu</a></nav>',
      ),
      ['/about', '/contact', '/menu'],
    )
    expect(result.html).toBe(
      page(
        '<nav><a class="x" href="/about">About</a> <a href="/contact">Contact</a> <a href="/menu">Menu</a></nav>',
      ),
    )
    expect(result.pruned).toEqual([])
  })

  test('drops shared-navigation links to pages that were never generated', () => {
    const result = home(
      page(
        '<header><nav><ul><li><a href="/about">About</a></li><li class="i"> <a href="/team">Team</a> </li></ul></nav></header><footer><a href="/privacy">Privacy</a></footer>',
      ),
      ['/', '/about'],
    )
    expect(result.pruned).toEqual(['/team', '/privacy'])
    expect(result.html).toBe(
      page(
        '<header><nav><ul><li><a href="/about">About</a></li></ul></nav></header><footer></footer>',
      ),
    )
  })

  test('keeps inline link labels as text when the destination is missing', () => {
    const result = home(
      page(
        '<p>Read <a class="link" href="/blog/post-1" data-x="1">our <b>post</b></a>.</p>',
      ),
      ['/', '/blog'],
    )
    expect(result.pruned).toEqual(['/blog/post-1'])
    expect(result.html).toBe(
      page('<p>Read <span class="link">our <b>post</b></span>.</p>'),
    )
  })

  test('ignores anchors inside templates and download links', () => {
    const html = page(
      '<template><a href="/ghost">g</a></template><a download href="/report">r</a>',
    )
    expect(home(html, ['/'])).toEqual({ html, rewritten: [], pruned: [] })
  })

  test('a #slug link with no target on the page goes to the page of that slug', () => {
    const result = home(
      page(
        '<nav><a href="#menu">Menu</a><a href="#story">Story</a></nav><div id="story"></div>',
      ),
      ['/menu'],
    )
    expect(result.html).toBe(
      page(
        '<nav><a href="/menu">Menu</a><a href="#story">Story</a></nav><div id="story"></div>',
      ),
    )
  })

  test('a subpage copying the homepage section nav links back to the homepage sections', () => {
    const homeHtml = page(
      '<section id="story"></section><section id="menu"></section>',
    )
    const sub = page(
      '<nav><a href="#story">Story</a><a href="#menu">Menu</a><a href="#top">Top</a></nav><div id="top"></div>',
    )
    const result = compileSiteNavigation(sub, {
      routes: ['/', '/menu'],
      currentRoute: '/menu',
      homeFragmentIds: collectFragmentIds(homeHtml),
    })
    expect(result.html).toBe(
      page(
        '<nav><a href="/#story">Story</a><a href="/#menu">Menu</a><a href="#top">Top</a></nav><div id="top"></div>',
      ),
    )
  })

  test('data-nav targets become canonical routes; one to nowhere loses the attribute', () => {
    const result = home(
      page(
        '<nav><button class="b" data-nav="about">About</button><button data-nav="/Team">Team</button><button data-nav="faq">FAQ</button></nav><section id="faq"></section>',
      ),
      ['/about'],
    )
    expect(result.html).toBe(
      page(
        '<nav><button class="b" data-nav="/about">About</button><button>Team</button><button data-nav="faq">FAQ</button></nav><section id="faq"></section>',
      ),
    )
    expect(result.pruned).toEqual(['data-nav /Team'])
  })

  test('SF_PLANNED_ROUTES is set to exactly the routes that exist', () => {
    const html = page(
      '<script>  var SF_PLANNED_ROUTES=["/about","/pricing"];\n</script>',
    )
    expect(home(html, ['/about', '/contact']).html).toBe(
      page(
        '<script>  var SF_PLANNED_ROUTES=["/","/about","/contact"];\n</script>',
      ),
    )
  })

  test('is idempotent', () => {
    const once = home(
      page(
        '<nav><a href="/About.html">A</a><a href="/x">X</a></nav><p><a href="/y">y</a></p>',
      ),
      ['/about'],
    ).html
    expect(home(once, ['/about'])).toEqual({
      html: once,
      rewritten: [],
      pruned: [],
    })
  })

  test('keeps query and fragment on a canonicalized link', () => {
    expect(
      home(page('<a href="/About.html?x=1#team">A</a>'), ['/about']).html,
    ).toBe(page('<a href="/about?x=1#team">A</a>'))
  })
})

describe('compileEditedPage', () => {
  test('reports only the dead links the edit introduces', () => {
    const before = page('<nav><a href="/old-dead">Old</a></nav>')
    const after = page(
      '<nav><a href="/old-dead">Old</a><a href="/careers">Careers</a><a href="/About.html">About</a></nav>',
    )
    const result = compileEditedPage(before, after, {
      routes: ['/about'],
      currentRoute: '/',
    })
    expect(result.introducedDeadLinks).toEqual(['/careers'])
    expect(result.html).toBe(page('<nav><a href="/about">About</a></nav>'))
  })
})
