import { describe, expect, test } from 'bun:test'

import { deadIdRefs, undefinedCssVars } from './index'

describe('deadIdRefs', () => {
  test('reports ids looked up through a getElementById wrapper that the markup lacks', () => {
    const html = `<html><body><div data-kpi="revenue">$0.00</div><div id="chart"></div>
<script>const $ = id => document.getElementById(id);
$('revenueK').textContent = '1'; $('chart').innerHTML = ''; document.getElementById('aovK')</script></body></html>`
    expect(deadIdRefs(html).sort()).toEqual(['aovK', 'revenueK'])
  })

  test('reports `#id` selectors through a querySelector wrapper', () => {
    const html = `<html><body><input id="searchInput">
<script>const $ = s => document.querySelector(s);
$('#searchBtn').addEventListener('click', go); $('#searchInput'); $('.card')</script></body></html>`
    expect(deadIdRefs(html)).toEqual(['searchBtn'])
  })

  test('counts ids declared in markup or built by the scripts', () => {
    const html = `<html><body><ul id="list"></ul>
<script>function el(i){return document.getElementById(i)}
el('list').innerHTML = '<li id="row-1">a</li>'; const d = document.createElement('div'); d.id = 'toast';
document.body.append(d); el('row-1'); el('toast')</script></body></html>`
    expect(deadIdRefs(html)).toEqual([])
  })
})

describe('undefinedCssVars', () => {
  test('reports fallback-less vars nothing declares, ignoring Tailwind internals', () => {
    const html = `<style>:root{--ease:cubic-bezier(.2,0,0,1)}.k{color:var(--text);transition:all .3s var(--ease)}</style>
<div style="--gap: 8px; margin: var(--gap)"><svg><path stroke="var(--primary)"/></svg></div>
<p style="color: var(--muted, #888); width: var(--tw-w)"></p>
<script>document.documentElement.style.setProperty('--hue', '200'); el.style.color = 'hsl(var(--hue) 50% 50%)'</script>`
    expect(undefinedCssVars(html).sort()).toEqual(['--primary', '--text'])
  })
})
