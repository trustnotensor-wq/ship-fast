import { describe, it, expect } from 'vite-plus/test'

import {
  repairInteractiveCompleteness,
  validateGeneratedHtml,
  partitionValidationIssues,
} from './html-validation'

describe('repairInteractiveCompleteness — interaction runtime', () => {
  it('injects the interaction runtime when cart signals are present', () => {
    const html = `<!DOCTYPE html><html><head><title>Shop</title></head><body>
<nav><button>Home</button></nav>
<aside id="cart-drawer" class="translate-x-full"></aside>
<button id="cart-btn">Cart</button>
<span id="cart-count">0</span>
<div id="cart-items"></div>
<script>
  const products = [{id:1,name:"Test",price:99}];
  document.getElementById('cart-items').innerHTML = products.map(p =>
    '<button onclick="addToCart(' + p.id + ')">Add</button>'
  ).join('');
  function addToCart(id) {}
</script>
</body></html>`
    const { html: out, repairs } = repairInteractiveCompleteness(html, {})
    expect(repairs).toContain('injected_interaction_runtime')
    expect(out).toContain('function sfAddToCart')
    expect(out).toContain('function sfRescueInline')
    expect(out).toContain('function sfNav')
  })

  it('does NOT inject the interaction runtime for a plain landing page', () => {
    const html = `<!DOCTYPE html><html><head><title>Landing</title></head><body>
<nav><a href="#about">About</a></nav>
<section><h1>Hero</h1><p>Content</p></section>
</body></html>`
    const { repairs } = repairInteractiveCompleteness(html, {})
    expect(repairs).not.toContain('injected_interaction_runtime')
  })

  it('auto-assigns data-nav to nav buttons without handlers', () => {
    const html = `<!DOCTYPE html><html><head><title>Shop</title></head><body>
<nav><button>Home</button><button>About</button><button>Contact</button></nav>
</body></html>`
    const { html: out } = repairInteractiveCompleteness(html, {})
    // The nav-button rescue code should be in the shim
    expect(out).toContain('nav button:not([data-nav])')
  })

  it('does not assign data-nav to buttons that already have data-nav', () => {
    const html = `<!DOCTYPE html><html><head><title>Shop</title></head><body>
<nav><button data-nav="home">Home</button></nav>
</body></html>`
    const { html: out } = repairInteractiveCompleteness(html, {})
    // The rescue code checks :not([data-nav]) — existing data-nav is untouched
    expect(out).toContain('nav button:not([data-nav])')
  })

  it('generates valid JavaScript in the injected shim', () => {
    const html = `<!DOCTYPE html><html><head><title>Shop</title></head><body>
<aside id="cart-drawer"></aside>
<button id="cart-btn">Cart</button>
<span id="cart-count">0</span>
<div id="cart-items"></div>
<script>
  document.getElementById('grid').innerHTML = '<button onclick="addToCart(1)">Add</button>';
</script>
</body></html>`
    const { html: out } = repairInteractiveCompleteness(html, {})
    // Extract all <script> blocks and find the one containing sfNav
    const scripts = [...out.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    const shimScript = scripts.find((m) => m[1].includes('function sfNav'))
    expect(shimScript).toBeTruthy()
    // The shim should parse as valid JS (no SyntaxError)
    const shim = shimScript![1]
    expect(() => new Function(shim)).not.toThrow()
  })

  it('handles Unicode (non-ASCII) nav button labels in slugify', () => {
    const html = `<!DOCTYPE html><html><head><title>Shop</title></head><body>
<nav><button>पुरुष</button><button>महिला</button></nav>
</body></html>`
    const { html: out } = repairInteractiveCompleteness(html, {})
    // The slugify should use Unicode-aware regex
    expect(out).toContain('\\p{L}')
  })
})

describe('repairInteractiveCompleteness — inline-onclick rescue', () => {
  it('includes the rescue function that parses funcName(literalArgs)', () => {
    const html = `<!DOCTYPE html><html><head><title>App</title></head><body>
<div id="grid"></div>
<script>
  document.getElementById('grid').innerHTML = '<button onclick="doThing(1)">Click</button>';
</script>
</body></html>`
    const { html: out } = repairInteractiveCompleteness(html, {})
    expect(out).toContain('sfRescueInline')
    // The arg regex should match numbers (with optional decimal)
    expect(out).toContain('SF_ARG_RE')
  })
})

describe('validateGeneratedHtml — unchanged behavior', () => {
  it('still detects template syntax leaks', () => {
    const html =
      '<!DOCTYPE html><html><head><title>Test</title></head><body><div>${leaked}</div></body></html>'
    const issues = validateGeneratedHtml(html)
    expect(issues).toContain('template_syntax_leak')
  })

  it('still detects missing doctype', () => {
    const html = '<html><head><title>Test</title></head><body></body></html>'
    const issues = validateGeneratedHtml(html)
    expect(issues).toContain('missing_doctype')
  })
})

describe('partitionValidationIssues — unchanged behavior', () => {
  it('classifies template_syntax_leak as fatal', () => {
    const { fatal, repairable } = partitionValidationIssues([
      'template_syntax_leak',
      'missing_doctype',
    ])
    expect(fatal).toContain('template_syntax_leak')
    expect(repairable).toContain('missing_doctype')
  })
})
