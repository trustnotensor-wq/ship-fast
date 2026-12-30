import { describe, expect, test } from 'bun:test'

import { applyUnitEdits, onlyRangesChanged, type UnitEdit } from './apply.ts'
import { packContext } from './pack.ts'
import { parseExplicitReplacement, resolveRecipe } from './recipes.ts'
import { parseSiteEditResponse, runSiteEdit } from './run-site-edit.ts'
import { scopeTask } from './scope.ts'
import { buildSiteGraph } from './units.ts'

const doc = (title: string, body: string, style = ':root{--accent:#E3680F}') =>
  `<!DOCTYPE html>\n<html lang="en"><head><title>${title}</title><style>${style}</style></head><body>${body}</body></html>`

const nav = (active: string) =>
  `<nav><a href="/" class="${active === 'home' ? 'on' : ''}">Home</a><a href="/menu" class="${active === 'menu' ? 'on' : ''}">Menu</a></nav>`
const FOOTER =
  '<footer><p>© 2024 Chiya &amp; Momo</p><p>Call <a href="tel:+919876543210">+91 98765 43210</a></p></footer>'

const SITE = [
  {
    moduleKey: 'home',
    source: doc(
      'Chiya & Momo',
      `${nav('home')}<main><section id="hero"><h1 class="hero">Artisan Souvenirs</h1><p>Since 1976</p></section><section id="menu"><h2>Menu</h2><ul><li>Masala chai ₹20</li><li>Momo ₹80</li></ul><a href="#hero">Top</a></section></main>${FOOTER}`,
    ),
  },
  {
    moduleKey: 'menu',
    source: doc(
      'Menu',
      `${nav('menu')}<header><h1>Our Menu</h1></header><section id="dishes"><h2>Dishes</h2><p>Steamed momo ₹80</p></section>${FOOTER}`,
      ':root{--accent:#E3680F} .menu{gap:2rem}',
    ),
  },
]

const allUnits = (graph = buildSiteGraph(SITE)) =>
  new Set(graph.units.map((unit) => unit.id))

const pageAfter = (result: ReturnType<typeof applyUnitEdits>, key: string) =>
  result.ok
    ? result.pages.find((page) => page.moduleKey === key)?.after
    : undefined

describe('unit graph', () => {
  test('ids carry no offsets; chrome is one shared unit', () => {
    const ids = [...allUnits()]
    expect(ids).toContain('shared:nav')
    expect(ids).toContain('shared:footer')
    expect(ids).toContain('page:home/section#hero')
    expect(ids).toContain('page:menu/section#dishes')
    // The two pages carry different head styles: page units, not shared.
    expect(ids).toContain('page:home/head-style')
    expect(ids).toContain('page:menu/head-style')
  })
})

describe('applyUnitEdits', () => {
  test('changes only the target unit; every other byte is identical', () => {
    const edits: UnitEdit[] = [
      {
        unit: 'page:home/section#hero',
        find: 'Artisan Souvenirs',
        replace: 'Chiya &amp; Momo',
      },
    ]
    const result = applyUnitEdits(SITE, edits, allUnits())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pages.map((page) => page.moduleKey)).toEqual(['home'])
    const [home] = result.pages
    const graph = buildSiteGraph(SITE)
    const hero = graph.byId.get('page:home/section#hero')?.copies[0]
    expect(home?.after.slice(0, hero?.start)).toBe(
      home?.before.slice(0, hero?.start),
    )
    expect(home?.after.endsWith(home.before.slice(hero?.end))).toBe(true)
    expect(home?.after).toContain('<h1 class="hero">Chiya &amp; Momo</h1>')
  })

  test('a shared unit edit lands on every page, despite per-page variants', () => {
    const result = applyUnitEdits(
      SITE,
      [{ unit: 'shared:footer', find: '© 2024', replace: '© 2025' }],
      allUnits(),
    )
    expect(result.ok).toBe(true)
    expect(pageAfter(result, 'home')).toContain('© 2025 Chiya')
    expect(pageAfter(result, 'menu')).toContain('© 2025 Chiya')
  })

  test('a find missing from one variant fails with the variant to address', () => {
    const result = applyUnitEdits(
      SITE,
      [
        {
          unit: 'shared:nav',
          find: 'href="/" class="on"',
          replace: 'href="/" class="on bold"',
        },
      ],
      allUnits(),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toContain('shared:nav@<pages>')
    const scoped = applyUnitEdits(
      SITE,
      [
        {
          unit: 'shared:nav@home',
          find: 'href="/" class="on"',
          replace: 'href="/" class="on bold"',
        },
      ],
      allUnits(),
    )
    expect(scoped.ok).toBe(true)
    if (!scoped.ok) return
    expect(scoped.pages.map((page) => page.moduleKey)).toEqual(['home'])
  })

  test('refuses units outside the enforcement manifest', () => {
    const result = applyUnitEdits(
      SITE,
      [{ unit: 'page:menu/section#dishes', find: '₹80', replace: '₹90' }],
      new Set(['page:home/section#hero']),
    )
    expect(result).toEqual({
      ok: false,
      errors: [expect.stringContaining("not in this edit's scope")],
      failedEdits: [0],
    })
  })

  test('unresolved or ambiguous finds are reported, never guessed', () => {
    const missing = applyUnitEdits(
      SITE,
      [{ unit: 'page:home/section#menu', find: 'Green tea', replace: 'x' }],
      allUnits(),
    )
    expect(missing.ok).toBe(false)
    const ambiguous = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#menu',
          find: '<li>',
          replace: '<li class="x">',
        },
      ],
      allUnits(),
    )
    expect(ambiguous.ok).toBe(false)
    if (ambiguous.ok) return
    expect(ambiguous.errors[0]).toContain('occurs 2 times')
  })

  test('matches a find across formatting differences between copies', () => {
    const site = [
      {
        moduleKey: 'home',
        source: doc('A', `<footer><p>Open  daily: 7 - 7</p></footer>`),
      },
      {
        moduleKey: 'menu',
        source: doc('B', `<footer>\n  <p>Open daily: 7 - 7</p>\n</footer>`),
      },
    ]
    const result = applyUnitEdits(
      site,
      [
        {
          unit: 'shared:footer',
          find: '<p>Open daily: 7 - 7</p>',
          replace: '<p>Open daily: 6 - 10</p>',
        },
      ],
      allUnits(buildSiteGraph(site)),
    )
    expect(result.ok).toBe(true)
    expect(pageAfter(result, 'home')).toContain('6 - 10')
    expect(pageAfter(result, 'menu')).toContain('6 - 10')
  })

  test('rejects broken HTML, multi-root rewrites and broken scripts', () => {
    const graph = buildSiteGraph(SITE)
    const unclosed = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#hero',
          find: '<p>Since 1976</p>',
          replace: '<p><span>Since 1976</p>',
        },
      ],
      allUnits(graph),
    )
    expect(unclosed.ok).toBe(false)
    const twoRoots = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#hero',
          html: '<section id="hero"></section><section></section>',
        },
      ],
      allUnits(graph),
    )
    expect(twoRoots.ok).toBe(false)
    const withScript = [
      {
        moduleKey: 'home',
        source: doc(
          'A',
          '<section><h1>A</h1></section><script>const prices = [20, 80]</script>',
        ),
      },
    ]
    const brokenScript = applyUnitEdits(
      withScript,
      [{ unit: 'page:home/script', find: '[20, 80]', replace: '[20, 80' }],
      allUnits(buildSiteGraph(withScript)),
    )
    expect(brokenScript.ok).toBe(false)
  })

  test('keeps navigation intact: no links to missing pages, no orphaned anchors', () => {
    const deadPage = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#hero',
          find: '<p>Since 1976</p>',
          replace: '<p><a href="/shop">Shop</a></p>',
        },
      ],
      allUnits(),
    )
    expect(deadPage.ok).toBe(false)
    if (deadPage.ok) return
    expect(deadPage.errors[0]).toContain('shop')
    const orphanedAnchor = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#hero',
          html: '<section id="top"><h1>Hi</h1></section>',
        },
      ],
      allUnits(),
    )
    expect(orphanedAnchor.ok).toBe(false)
    if (orphanedAnchor.ok) return
    expect(orphanedAnchor.errors[0]).toContain('#hero')
  })

  test('inserts a new section next to a unit', () => {
    const result = applyUnitEdits(
      SITE,
      [
        {
          unit: 'page:home/section#menu',
          insertAfter: '<section id="reviews"><h2>Reviews</h2></section>',
        },
      ],
      allUnits(),
    )
    expect(result.ok).toBe(true)
    const after = pageAfter(result, 'home') ?? ''
    expect(after.indexOf('id="reviews"')).toBeGreaterThan(
      after.indexOf('id="menu"'),
    )
    expect(
      buildSiteGraph([{ moduleKey: 'home', source: after }]).byId.has(
        'page:home/section#reviews',
      ),
    ).toBe(true)
  })

  test('onlyRangesChanged detects bytes changed outside the ranges', () => {
    expect(
      onlyRangesChanged('aXXbYYc', 'aZZZbYYc', [{ start: 1, end: 3 }]),
    ).toBe(true)
    expect(
      onlyRangesChanged('aXXbYYc', 'aZZZbYYd', [{ start: 1, end: 3 }]),
    ).toBe(false)
  })
})

describe('scopeTask', () => {
  const graph = buildSiteGraph(SITE)
  const p0 = (instruction: string, activeRoute = '/') =>
    scopeTask(graph, { instruction, activeRoute })
      .targets.filter((target) => target.tier === 'P0')
      .map((target) => target.unitId)

  test('puts the unit the request is about in P0, with evidence', () => {
    expect(p0('Change the hero headline to Chiya & Momo')).toContain(
      'page:home/section#hero',
    )
    expect(p0('update the phone number in the footer')).toContain(
      'shared:footer',
    )
    const scope = scopeTask(graph, {
      instruction: 'change "Artisan Souvenirs"',
    })
    expect(scope.targets[0]?.unitId).toBe('page:home/section#hero')
    expect(scope.targets[0]?.reasons.join(' ')).toContain(
      'contains "artisan souvenirs"',
    )
  })

  test('"menu section" is a section; "menu page" is a page', () => {
    expect(p0('add a reviews section after the menu section')).toContain(
      'page:home/section#menu',
    )
    const inHindi = p0('मेनू पेज पर Dishes हेडिंग बदलो')
    expect(inHindi).toContain('page:menu/section#dishes')
    expect(inHindi.some((id) => id.startsWith('page:home/'))).toBe(false)
    const onMenuPage = p0('on the menu page change the heading', '/menu')
    expect(
      onMenuPage.every(
        (id) => id.startsWith('page:menu/') || id.startsWith('shared:'),
      ),
    ).toBe(true)
  })

  test('site-wide requests target every content and theme unit', () => {
    const scope = scopeTask(graph, {
      instruction: 'Restyle the whole site in dark green',
    })
    expect(scope.wholeSite).toBe(true)
    const ids = new Set(scope.targets.map((target) => target.unitId))
    expect(ids.has('page:home/head-style')).toBe(true)
    expect(ids.has('page:menu/head-style')).toBe(true)
    expect(ids.has('shared:footer')).toBe(true)
  })

  test('the pack holds the skeleton plus only scoped sources', () => {
    const scope = scopeTask(graph, { instruction: 'Change the hero headline' })
    const [pack] = packContext(graph, scope)
    expect(pack?.skeleton).toContain('page:menu/section#dishes')
    expect(pack?.units.map((item) => item.unit.id)).toContain(
      'page:home/section#hero',
    )
    expect(
      pack?.units.some((item) => item.unit.id === 'page:menu/section#dishes'),
    ).toBe(false)
  })
})

describe('deterministic recipes', () => {
  test('parses explicit replacements in English, Hindi and Hinglish', () => {
    expect(parseExplicitReplacement("change 'Artisan' to 'Chiya'")).toEqual({
      from: 'Artisan',
      to: 'Chiya',
    })
    expect(parseExplicitReplacement('कीमत ₹80 से ₹95 कर दो')).toEqual({
      from: '₹80',
      to: '₹95',
    })
    expect(parseExplicitReplacement('price 40 se 50 kar do')).toEqual({
      from: '40',
      to: '50',
    })
    expect(
      parseExplicitReplacement('change the time from 07:00 AM to 06:30 AM'),
    ).toEqual({ from: '07:00 AM', to: '06:30 AM' })
    expect(parseExplicitReplacement('मिल्क चिया रु ३५ से रु ४० कर दो')).toEqual({
      from: 'रु ३५',
      to: 'रु ४०',
    })
    expect(parseExplicitReplacement('make the hero bigger')).toBeUndefined()
  })

  test('a phone change rewrites every form of the number on every page', async () => {
    const outcome = await runSiteEdit({
      modules: SITE,
      instruction: 'Change the footer phone number to +91 99999 11111',
      model: async () => {
        throw new Error('a recipe must not call the model')
      },
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.recipe).toBe('phone-number')
    for (const page of outcome.pages) {
      expect(page.after).toContain('+91 99999 11111')
      expect(page.after).toContain('tel:+919999911111')
      expect(page.after).not.toContain('98765')
    }
  })

  test('ambiguous explicit text goes to the model instead', () => {
    const graph = buildSiteGraph(SITE)
    const scope = scopeTask(graph, { instruction: "change '₹80' to '₹90'" })
    // ₹80 is on two pages: not resolvable deterministically.
    expect(resolveRecipe(graph, scope, "change '₹80' to '₹90'")).toBeUndefined()
  })
})

describe('runSiteEdit with a model', () => {
  test('fetches requested units, then applies; rejections go back once', async () => {
    const replies = [
      '{"needUnits":["page:menu/section#dishes"]}',
      '```json\n{"edits":[{"unit":"page:menu/section#dishes","find":"Steamed momo ₹80","replace":"Steamed momo ₹95"}],"decline":null}\n```',
    ]
    const prompts: string[] = []
    const outcome = await runSiteEdit({
      modules: SITE,
      instruction: 'make momo cost 95 on the dishes list',
      activeRoute: '/',
      model: async ({ user }) => {
        prompts.push(user)
        return replies.shift() ?? '{}'
      },
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.modelCalls).toBe(2)
    expect(prompts[1]).toContain('=== UNIT page:menu/section#dishes')
    if (!outcome.ok) return
    expect(outcome.pages.map((page) => page.moduleKey)).toEqual(['menu'])
  })

  test('a declined page lifecycle request is a clear 422 message', async () => {
    const outcome = await runSiteEdit({
      modules: SITE,
      instruction: 'add a new page called gallery',
      model: async () => '{"decline":"Adding pages is not supported yet."}',
    })
    expect(outcome).toMatchObject({
      ok: false,
      reason: 'declined',
      message: 'Adding pages is not supported yet.',
    })
  })

  test('the model gets its rejection and can fix it', async () => {
    const replies = [
      '{"edits":[{"unit":"page:home/section#hero","find":"Artisan Souvenir!","replace":"X"}]}',
      '{"edits":[{"unit":"page:home/section#hero","find":"Artisan Souvenirs","replace":"Chiya"}]}',
    ]
    const prompts: string[] = []
    const outcome = await runSiteEdit({
      modules: SITE,
      instruction: 'rename the hero headline to Chiya',
      model: async ({ user }) => {
        prompts.push(user)
        return replies.shift() ?? '{}'
      },
    })
    expect(outcome.ok).toBe(true)
    expect(prompts[1]).toContain('not found in the unit')
    // The retry is shown the exact bytes nearest to the failed find.
    expect(prompts[1]).toContain(
      'The unit\'s actual text there is: "Artisan Souvenirs</h1>',
    )
  })

  test('a site-wide edit keeps the unit edits that verify; targeted edits do not', async () => {
    const reply = JSON.stringify({
      edits: [
        { unit: 'page:home/head-style', find: '#E3680F', replace: '#0F766E' },
        { unit: 'page:menu/head-style', find: '#NOPE', replace: '#0F766E' },
      ],
    })
    const outcome = await runSiteEdit({
      modules: SITE,
      instruction: 'Restyle the whole site in teal',
      model: async ({ user }) =>
        user.includes('=== UNIT page:home/head-style')
          ? reply
          : '{"decline":"nothing to change here"}',
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.pages.map((page) => page.moduleKey)).toEqual(['home'])
    expect(outcome.pages[0]?.after).toContain('#0F766E')
  })

  test('parses tolerant JSON and reports shape errors', () => {
    expect(parseSiteEditResponse('Sure! {"edits":[]}').ok).toBe(true)
    expect(parseSiteEditResponse('{"edits":[{"unit":1}]}').ok).toBe(false)
    expect(parseSiteEditResponse('no json').ok).toBe(false)
  })
})
