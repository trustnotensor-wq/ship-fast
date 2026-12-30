import { describe, it, expect } from 'vite-plus/test'

import { rewriteInlineEventHandlers } from './preview-safety-rewriter'

describe('rewriteInlineEventHandlers', () => {
  it('rewrites static inline onclick in HTML body to data-sf-inline-handler', () => {
    const html =
      '<!DOCTYPE html><html><body><button onclick="doThing(1)">Click</button></body></html>'
    const out = rewriteInlineEventHandlers(html)
    expect(out).toContain('data-sf-inline-handler="0"')
    expect(out).not.toContain('onclick="doThing(1)"')
    expect(out).toContain('data-sf-inline-handler-bootstrap')
    // The bootstrap should bind via addEventListener, not eval
    expect(out).toContain('addEventListener')
  })

  it('does NOT rewrite onclick inside <script> template literals', () => {
    const html = `<!DOCTYPE html><html><body><div id="grid"></div>
<script>
  const items = [{id:1}];
  document.getElementById('grid').innerHTML = items.map(p =>
    '<button onclick="addToCart(' + p.id + ')">Add</button>'
  ).join('');
</script></body></html>`
    const out = rewriteInlineEventHandlers(html)
    // The template literal content must be intact
    expect(out).toContain('addToCart(')
    // No bootstrap should be injected (no static inline handlers in markup)
    expect(out).not.toContain('data-sf-inline-handler-bootstrap')
  })

  it('does NOT rewrite onclick inside <pre> or <code> blocks', () => {
    const html = `<!DOCTYPE html><html><body>
<pre><code><button onclick="example()">Test</button></code></pre>
</body></html>`
    const out = rewriteInlineEventHandlers(html)
    expect(out).not.toContain('data-sf-inline-handler')
  })

  it('returns HTML unchanged when there are no inline handlers in markup', () => {
    const html =
      '<!DOCTYPE html><html><body><button id="btn">Click</button><script>document.getElementById("btn").addEventListener("click",fn)</script></body></html>'
    const out = rewriteInlineEventHandlers(html)
    expect(out).toBe(html)
  })

  it('handles multiple static inline handlers', () => {
    const html =
      '<!DOCTYPE html><html><body><button onclick="a(1)">A</button><button onclick="b(2)">B</button></body></html>'
    const out = rewriteInlineEventHandlers(html)
    expect(out).toContain('data-sf-inline-handler="0"')
    expect(out).toContain('data-sf-inline-handler="1"')
    expect(out).toContain('addEventListener("click",function(event){a(1)')
    expect(out).toContain('addEventListener("click",function(event){b(2)')
  })

  it('preserves <script> content that uses innerHTML with onclick template syntax', () => {
    // This is the exact pattern that broke the ecommerce page: the model
    // writes a render() function that injects buttons with onclick="fn(${id})".
    // The rewriter must not touch the onclick inside the template literal.
    const html = `<!DOCTYPE html><html><body><div id="grid"></div>
<script>
  const products = [{id:1,name:"Test",price:99}];
  function renderProducts() {
    document.getElementById('grid').innerHTML = products.map(p => 
      '<button onclick="addToCart(' + p.id + ')" class="btn">' + p.name + '</button>'
    ).join('');
  }
  function addToCart(id) { console.log('added', id); }
  renderProducts();
</script></body></html>`
    const out = rewriteInlineEventHandlers(html)
    // Script content must be completely intact
    expect(out).toContain('addToCart(')
    expect(out).toContain('renderProducts()')
    expect(out).toContain('function addToCart(id)')
    // No corruption — no data-sf-inline-handler injected into the script
    expect(out).not.toContain('data-sf-inline-handler')
  })
})
