import { describe, expect, test } from 'bun:test'

import { polish, repairCalls } from './polish'

describe('polish stock video', () => {
  test('a stock clip plays as an ambient loop without player controls', () => {
    const html = polish(
      '<html><head></head><body><video controls muted poster="p.jpg"><source src="https://videos.pexels.com/x.mp4"></video><video src="https://videos.pexels.com/y.mp4" controls="controls"></video></body></html>',
      '',
    )
    for (const tag of html.match(/<video\b[^>]*>/g) ?? []) {
      expect(tag).not.toMatch(/\scontrols/)
      expect(tag).toMatch(/\sautoplay/)
      expect(tag).toMatch(/\smuted/)
      expect(tag).toMatch(/\sloop/)
      expect(tag).toMatch(/\splaysinline/)
    }
  })

  test('a non-stock video keeps its controls', () => {
    const html = polish(
      '<html><head></head><body><video controls><source src="https://commondatastorage.googleapis.com/z.mp4"></video></body></html>',
      '',
    )
    expect(html).toContain('<video controls>')
  })
})

describe('polish unquoted ids', () => {
  test('a markup id passed bare to a getElementById wrapper is quoted', () => {
    const html = polish(
      `<html><head></head><body><section id="listings"></section><div id="company-grid"></div><script>const $=id=>document.getElementById(id);const list=$(listings);const grid=$(company-grid);</script></body></html>`,
      '',
    )
    expect(html).toContain(`$('listings')`)
    expect(html).toContain(`$('company-grid')`)
  })

  test('a variable that shares an id name stays a variable', () => {
    const src = `<html><head></head><body><div id="panel"></div><script>const $=id=>document.getElementById(id);const panel='panel';$(panel)</script></body></html>`
    expect(polish(src, '')).toContain('$(panel)')
  })
})

describe('polish stat currency', () => {
  test('a stat group with a currency before a percentage loses the sign', () => {
    const html = polish(
      '<html><head></head><body><div class="stat">₹ 94.6%</div><div class="stat">₹ 1,800+</div><p class="price">₹ 499</p></body></html>',
      '',
    )
    expect(html).toContain('<div class="stat">94.6%</div>')
    expect(html).toContain('<div class="stat">1,800+</div>')
    expect(html).toContain('<p class="price">₹ 499</p>')
  })
})

describe('polish example domains', () => {
  test("a brand's example subdomain becomes its own domain", () => {
    const html = polish(
      '<html><head></head><body><a href="mailto:hello@rakuan.example.com">hello@rakuan.example.com</a><input placeholder="you@example.com"></body></html>',
      '',
    )
    expect(html).toContain('mailto:hello@rakuan.com">hello@rakuan.com</a>')
    expect(html).toContain('placeholder="you@example.com"')
  })
})

describe('repairCalls page-load listener nested in its own start-up', () => {
  const run = (js: string) => {
    const out = repairCalls(
      `<body><ul id="l"></ul><script>${js}</script></body>`,
    )
    return out.slice(out.indexOf('<script>') + 8, out.lastIndexOf('</script>'))
  }
  test('a DOMContentLoaded listener calling init leaves init', () => {
    const js = run(
      "const init = () => {\nrender();\ndocument?.addEventListener('DOMContentLoaded', () => {\ninit();\n});}",
    )
    expect(js).toMatch(
      /render\(\);\s*\}\s*document\?\.addEventListener\('DOMContentLoaded'/,
    )
  })
  test('a listener naming a start-up declared inside render leaves with it', () => {
    const js = run(
      "const render = () => {\nl.innerHTML = '';\nconst init = () => {\ntry{render();}catch(e){console.error(e)}\n};\ndocument?.addEventListener('DOMContentLoaded', init);}",
    )
    expect(js).toMatch(
      /l\.innerHTML = '';\s*\}\s*const init = \(\) => \{[\s\S]*document\?\.addEventListener\('DOMContentLoaded', init\);\s*$/,
    )
  })
  test('a click handler calling render back stays inside render', () => {
    const src =
      "const render = () => {\nl.innerHTML = '';\nl.addEventListener('click', () => {\nrender();\n});\n};\nrender();"
    expect(run(src)).toContain(
      "addEventListener('click', () => {\nrender();\n});\n};\nrender();",
    )
  })
})

describe('polish document-killing slips', () => {
  test('a title closed with a second <title> closes', () => {
    const html = polish(
      '<html><head><title>茶の間 京都<title>\n<meta name="x"></head><body><h1>hi</h1></body></html>',
      '',
    )
    expect(html).toContain('<title>茶の間 京都</title>')
    expect(html).not.toMatch(/<title>\s*<meta/)
  })
  test('an @apply class cut off mid-token loses its trailing separator', () => {
    const html = polish(
      '<html><head><style type="text/tailwindcss">.f{@apply px-4 py-2. text-sm focus:ring-2;}</style></head><body></body></html>',
      '',
    )
    expect(html).toContain('@apply px-4 py-2 text-sm focus:ring-2;')
  })
})

describe('polish tag missing its <', () => {
  test('a template line opening on a bare tag name gets its <', () => {
    const html = polish(
      '<html><head></head><body><script>let html=``;html+=`\nfigure class="card p-4">\n<figcaption>Hi</figcaption></figure>`;</script><p>A class="x"> is prose</p></body></html>',
      '',
    )
    expect(html).toContain('html+=`\n<figure class="card p-4">')
    expect(html).toContain('<p>A class="x"> is prose</p>')
  })
})

describe('polish @apply palette shade', () => {
  test("a shade written onto the page's own palette name takes the hyphen", () => {
    const html = polish(
      "<html><head><script>tailwind.config = { theme: { extend: { colors: { atmo: { 900: '#0a0f14', 700: '#1b2632' } } } } }</script><style type=\"text/tailwindcss\">.tag{@apply px-2 bg-atmo700 text-atmo900/50 bg-red500;}</style></head><body></body></html>",
      '',
    )
    expect(html).toContain(
      '@apply px-2 bg-atmo-700 text-atmo-900/50 bg-red500;',
    )
  })
})

describe('polish word splitter', () => {
  test('a script splitting innerText splits textContent', () => {
    const html = polish(
      "<html><head></head><body><h1 data-text>Clean water</h1><script>const w = el.innerText.split(' '); const v = el.innerText.trim().split(' '); const t = el.innerText;</script></body></html>",
      '',
    )
    expect(html).toContain("el.textContent.split(' ')")
    expect(html).toContain("el.textContent.trim().split(' ')")
    expect(html).toContain('const t = el.innerText;')
  })
})

describe('polish ids and links', () => {
  test('a section sharing an id with its empty grid gives the id to the grid', () => {
    const html = polish(
      '<html><head></head><body><section id="product-grid" class="container"><h2>Archive</h2><div class="product-grid" id="product-grid"></div></section><div id="solo"></div></body></html>',
      '',
    )
    expect(html).toContain('<section class="container">')
    expect(html).toContain('<div class="product-grid" id="product-grid"></div>')
    expect(html).toContain('<div id="solo"></div>')
  })

  test('a link that closed its href early points at the section it named', () => {
    const html = polish(
      '<html><head></head><body><a href="#">foodbank">Food bank hours</a></body></html>',
      '',
    )
    expect(html).toContain('<a href="#foodbank">Food bank hours</a>')
  })

  test('a script comparing against a void tag name keeps its <', () => {
    const html = polish(
      '<html><head></head><body><script>while(index<source.length&&/\\s/.test(source[index]))index++;\nwhile(index<source.length){}</script></body></html>',
      '',
    )
    expect(html).toContain('while(index<source.length){}')
    expect(html).not.toContain('index><source')
  })
})

describe('polish svg elements', () => {
  test('a script creating an svg tag creates it in the SVG namespace', () => {
    const html = polish(
      '<html><head></head><body><div id="c"></div><script>const s = document.createElement(\'svg\'); const p = document.createElement("path"); const d = document.createElement(\'div\');</script></body></html>',
      '',
    )
    expect(html).toContain(
      "document.createElementNS('http://www.w3.org/2000/svg','svg')",
    )
    expect(html).toContain(
      'document.createElementNS(\'http://www.w3.org/2000/svg\',"path")',
    )
    expect(html).toContain("document.createElement('div')")
  })
})

describe('polish phone numbers', () => {
  test('the number in a tel: link stays on one line', () => {
    const html = polish(
      '<html><head></head><body><a href="tel:+33142776622" class="btn">Appointment: +33 1 42 77 66 22</a><a href="tel:+15550100">Call us</a><p>+33 1 42 77 66 22</p></body></html>',
      '',
    )
    expect(html).toContain(
      'Appointment: <span style="white-space:nowrap">+33 1 42 77 66 22</span></a>',
    )
    expect(html).toContain('<a href="tel:+15550100">Call us</a>')
    expect(html).toContain('<p>+33 1 42 77 66 22</p>')
  })
})

describe('polish state literals', () => {
  test('an empty key repeating the shorthand before it goes', () => {
    const html = polish(
      '<html><head></head><body><script>const S={jobs,jobs:[],filterRole:"all"}; const T={a:[],b}; const U={items,items:SEED};</script></body></html>',
      '',
    )
    expect(html).toContain('const S={jobs,filterRole:"all"}')
    expect(html).toContain('const T={a:[],b}')
    expect(html).toContain('const U={items,items:SEED}')
  })
})

describe('polish split placeholders', () => {
  test('a $ split from its {expr} inside a script joins it', () => {
    const html = polish(
      '<html><head></head><body><p>$ {not code}</p><script>const t = `<span class="tag">$ {p.id.slice(1)}</span> ${p.name}`;</script></body></html>',
      '',
    )
    expect(html).toContain(
      '<span class="tag">${p.id.slice(1)}</span> ${p.name}',
    )
    expect(html).toContain('<p>$ {not code}</p>')
  })
})

describe('polish unused seed', () => {
  test('state items left empty beside a SEED nothing reads start from it', () => {
    const html = polish(
      "<html><head></head><body><script>const SEED = [{ id: 1 }];\nconst State = { cart: {}, items: [], q: '' };\nn.textContent = SEED.length;</script></body></html>",
      '',
    )
    expect(html).toContain("const State = { cart: {}, items: SEED, q: '' }")
  })
  test('a SEED the script already hands on leaves state alone', () => {
    const html = polish(
      '<html><head></head><body><script>const SEED = [{ id: 1 }];\nconst State = { items: [] };\nconst load = () => { State.items = SEED; };</script></body></html>',
      '',
    )
    expect(html).toContain('const State = { items: [] }')
  })
})

describe('polish timer feeds', () => {
  test('a row-adding function started only by setInterval runs first', () => {
    const html = polish(
      '<html><head></head><body><div id="log"></div><script>function logActivity() {\n const r = document.createElement(\'div\');\n log.prepend(r);\n}\ntry{setInterval(logActivity, 3500);}catch(e){}\nconst tick = () => { clock.textContent = 1 };\nsetInterval(tick, 1000);</script></body></html>',
      '',
    )
    expect(html).toContain(
      'try{try{for(let i=0;i<4;i++)logActivity()}catch(e){}setInterval(logActivity, 3500);}',
    )
    expect(html).toContain('\nsetInterval(tick, 1000);')
  })
})

describe('polish cursor triggers', () => {
  test('a rule selecting only the cursor-label trigger keeps no box size', () => {
    const html = polish(
      '<html><head><style>[data-cursor-label="View"] { width: 68px; height: 68px; color: red; }\n[data-cursor] { width: 20px; }\n.btn[data-cursor-label] { width: 50px; }</style></head><body></body></html>',
      '',
    )
    expect(html).toContain('[data-cursor-label="View"] { color: red; }')
    expect(html).toContain('[data-cursor] { width: 20px; }')
    expect(html).toContain('.btn[data-cursor-label] { width: 50px; }')
  })
})

describe('polish unclosed template class', () => {
  test('a badge class running into its closing tag closes, labelled by the value it tests', () => {
    const html = polish(
      "<html><head></head><body><script>const r = i => `<td><span class=\"px-2 rounded\n${i.status === 'Active' ? 'bg-green' : ''}\n${i.status === 'Low' ? 'bg-amber' : ''}\n</span></td><td>${i.n}</td>`;</script></body></html>",
      '',
    )
    expect(html).toContain(
      "<span class=\"px-2 rounded ${i.status === 'Active' ? 'bg-green' : ''} ${i.status === 'Low' ? 'bg-amber' : ''}\">${i.status}</span></td><td>${i.n}</td>",
    )
  })
})

describe('repairCalls undeclared id helper', () => {
  const run = (body: string, js: string) => {
    const out = repairCalls(`<body>${body}<script>${js}</script></body>`)
    const src = out.slice(
      out.indexOf('<script>') + 8,
      out.lastIndexOf('</script>'),
    )
    const seen: string[] = []
    new Function('document', src)({
      getElementById: (i: string) => (seen.push(i), { textContent: '' }),
    })
    return seen
  }
  test('a helper called only with ids in the markup looks them up', () => {
    expect(
      run(
        '<div id="kpi"></div><div id="bars"></div>',
        "el('kpi').textContent = '1';\nel('bars').textContent = '2';",
      ),
    ).toEqual(['kpi', 'bars'])
  })
  test('a helper called with strings the markup lacks stays undeclared', () => {
    expect(() =>
      run('<div id="kpi"></div>', "fmt('$0.00');\nfmt('0%');"),
    ).toThrow()
  })
})

describe('repairCalls runtime marker keys', () => {
  test('a dataset key the page never writes reads its data-sg- twin', () => {
    const out = repairCalls(
      '<body><p data-sg-count="24500" data-sg-fmt="f">$24,500</p><script>const el = document.body;\nconst t = parseFloat(el.dataset.count), f = el.dataset.fmt;</script></body>',
    )
    expect(out).toContain(
      'parseFloat(el.dataset.sgCount), f = el.dataset.sgFmt',
    )
  })
  test('a key the page writes itself is left alone', () => {
    const out = repairCalls(
      '<body><p data-count="3" data-sg-count="3">3</p><script>const el = document.body;\nconst t = el.dataset.count;</script></body>',
    )
    expect(out).toContain('el.dataset.count;')
  })
})

describe('polish link target spilled into its text', () => {
  test('a dead link whose text opens on tel: and "> goes there', () => {
    const html = polish(
      '<html><head></head><body><a href="#">tel:+15551234789"&gt;+1 555 123 4789</a><a href="#">Mon–Sat</a></body></html>',
      '',
    )
    expect(html).toContain('<a href="tel:+15551234789">')
    expect(html).not.toContain('tel:+15551234789"&gt;')
    // a dead link with no spilled target gets none; it reads as text (PRODUCT-SPEC "Placeholder links read as text")
    expect(html).toContain('<a>Mon–Sat</a>')
  })
})

describe('repairCalls state built from part of its seed', () => {
  const run = (js: string) => {
    const out = repairCalls(`<body><script>${js}</script></body>`)
    return new Function(
      out.slice(out.indexOf('<script>') + 8, out.lastIndexOf('</script>')) +
        '\nreturn out',
    )()
  }
  test('a key only the seed has is taken from the seed', () => {
    expect(
      run(
        "const SEED = { revenue: [1, 2], kpi: [{ label: 'Orders' }] };\nconst state = { revenue: SEED.revenue };\nconst out = state.kpi.map((k) => k.label);",
      ),
    ).toEqual(['Orders'])
  })
  test('a key the state writes itself is left to it', () => {
    expect(
      run(
        'const SEED = { revenue: [1], kpi: [1] };\nconst state = { revenue: SEED.revenue };\nstate.kpi = [];\nconst out = state.kpi.length;',
      ),
    ).toBe(0)
  })
})

describe('polish keyframes ending on an unset token', () => {
  test('a var() the page never defines leaves its keyframe', () => {
    const html = polish(
      '<html><head><style>@keyframes grow { from { height: 0; opacity: 0; } to { height: var(--h); opacity: 1; } }</style></head><body><div class="bar"></div></body></html>',
      '',
    )
    expect(html).toContain('to {  opacity: 1; }')
  })
  test('a token the page sets stays', () => {
    const html = polish(
      '<html><head><style>@keyframes grow { to { height: var(--h); } }</style></head><body><div style="--h: 40%"></div></body></html>',
      '',
    )
    expect(html).toContain('height: var(--h);')
  })
})

describe('polish path data dropped into an svg', () => {
  test('an svg holding only a path-data name draws that path', () => {
    const html = polish(
      "<html><head></head><body><script>const icon = cat === 'Engineering' ? 'M12 2L2 7l10 5 10-5-10-5z' : 'M9 11l3 3L22 4';\ncard.innerHTML = `<svg viewBox=\"0 0 24 24\">${icon}</svg>`;</script></body></html>",
      '',
    )
    expect(html).toContain('<svg viewBox="0 0 24 24"><path d="${icon}"/></svg>')
  })
  test('an svg holding a markup name is left alone', () => {
    const html = polish(
      '<html><head></head><body><script>const icon = \'<path d="M12 2L2 7l10 5"/>\';\ncard.innerHTML = `<svg viewBox="0 0 24 24">${icon}</svg>`;</script></body></html>',
      '',
    )
    expect(html).toContain('<svg viewBox="0 0 24 24">${icon}</svg>')
  })
})

describe('polish touching word spans', () => {
  test('one-word spans with nothing between them get spaces', () => {
    const html = polish(
      '<html><head></head><body><p><span>“</span><span>Ten</span><span>songs</span><span>about</span><span>grey</span><span>skies.</span><span>”</span></p></body></html>',
      '',
    )
    expect(html).toContain(
      '<span>“</span><span>Ten</span> <span>songs</span> <span>about</span> <span>grey</span> <span>skies.</span><span>”</span>',
    )
  })
  test('letter splits and code pieces stay as written', () => {
    const letters =
      '<span>H</span><span>e</span><span>l</span><span>l</span><span>o</span>'
    const code =
      '<span>scene</span><span>.add(</span><span>osc(440)</span><span>)</span>'
    const html = polish(
      `<html><head></head><body><h1>${letters}</h1><pre>${code}</pre></body></html>`,
      '',
    )
    expect(html).toContain(letters)
    expect(html).toContain(code)
  })
})

describe('polish theme() in a plain style', () => {
  const page = (css: string) =>
    `<html><head><script src="https://cdn.tailwindcss.com"></script><script>tailwind.config = { theme: { extend: { colors: { bg: '#0b1215', brand: { 500: '#2dd4bf' } } } } }</script><style>${css}</style></head><body></body></html>`
  test('a style whose theme() paths all resolve is compiled by the CDN', () => {
    const css =
      "body { background: theme('colors.bg'); font-family: theme('fontFamily.sans'); } .b { color: theme('colors.brand.500'); border-color: theme('colors.slate.700'); }"
    expect(polish(page(css), '')).toContain(
      `<style type="text/tailwindcss">${css}</style>`,
    )
  })
  test('an unknown path leaves the style plain', () => {
    const css = "body { background: theme('colors.surfaceDeep'); }"
    expect(polish(page(css), '')).toContain(`<style>${css}</style>`)
  })
})

describe('polish @apply missing palette shade', () => {
  test('a shade the custom palette lacks takes its nearest shade', () => {
    const html = polish(
      "<html><head><script>tailwind.config = { theme: { extend: { colors: { brand: { 500: '#22c55e', 600: '#16a34a' } } } } }</script><style type=\"text/tailwindcss\">.chip{@apply text-brand-400 hover:bg-brand-700/50 text-gray-400;}</style></head><body></body></html>",
      '',
    )
    expect(html).toContain(
      '@apply text-brand-500 hover:bg-brand-600/50 text-gray-400;',
    )
  })
})

describe('polish Chart.js 4 from cdnjs', () => {
  test('the ES-module chart.min.js becomes the UMD build', () => {
    const html = polish(
      '<html><head><script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.min.js"></script><script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/3.9.1/chart.min.js"></script></head><body></body></html>',
      '',
    )
    expect(html).toContain('Chart.js/4.4.1/chart.umd.min.js')
    expect(html).toContain('Chart.js/3.9.1/chart.min.js')
  })
})
