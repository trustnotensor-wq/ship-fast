/**
 * Narrow-viewport survival layer for generated sites.
 *
 * Lives here, not in the preview component, because it must be baked into the
 * persisted artifact rather than injected at render. `specs/PRODUCT-SPEC.md`
 * requires one canonical artifact with no preview/export divergence, and a
 * render-time layer gave the hosted preview a responsive page while every
 * export, GitHub push and Lakebed deploy shipped the raw source.
 *
 * It reflows what the model already authored — it draws nothing. Where a nav
 * has no reachable destination it reveals the row the model itself wrote,
 * rather than synthesizing a control that would carry none of the page's
 * design language.
 */
export const NARROW_VIEWPORT_MARKER = 'data-ship-fast-mobile-preview'

const NARROW_VIEWPORT_BREAKPOINT = '(max-width: 767px)'

export const NARROW_VIEWPORT_RUNTIME = `<style data-ship-fast-mobile-preview>
@media ${NARROW_VIEWPORT_BREAKPOINT} {
html, body {
  max-width: 100% !important;
  /* Clip horizontal paint without creating a scroll container that traps sticky UI. */
  overflow-x: clip !important;
}
body, body * {
  box-sizing: border-box;
}
body > *, main, section, article, header, footer {
  min-width: 0 !important;
  max-width: 100% !important;
}
img, video, canvas, svg, iframe {
  max-width: 100% !important;
}
button, a {
  max-width: 100%;
  overflow-wrap: anywhere;
}
[class*='grid-cols-'] {
  grid-template-columns: minmax(0, 1fr) !important;
}
/* Entailed by the line above: a child still spanning 3 columns of a grid that
   now has 1 overflows it. Collapsing the track list without collapsing the
   spans is what put a col-span-3 heading past the right edge. */
[class*='col-span-'] {
  grid-column: auto !important;
}
/* Set from computed layout, not class names: a container whose text children
   cannot hold a readable line at this width is stacked, however it was
   authored — Tailwind, inline style, hand-written CSS or multi-column. */
[data-generated-mobile-stack] {
  display: block !important;
  column-count: 1 !important;
}
/* A viewport-height shell must flow vertically, not fragment into columns. */
[data-generated-mobile-shell] {
  column-count: auto !important;
  column-width: auto !important;
}
[data-generated-mobile-stack]:not([data-generated-mobile-shell]) > *,
[data-generated-mobile-shell] > aside,
[data-generated-mobile-shell] > main {
  width: auto !important;
  max-width: 100% !important;
  grid-column: auto !important;
}
[class~='flex']:not([class~='flex-col']) {
  flex-wrap: wrap !important;
}
pre {
  overflow-x: auto !important;
}
table {
  width: 100% !important;
  max-width: 100% !important;
  table-layout: auto !important;
}
[data-generated-mobile-table] {
  max-width: 100% !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
}
[data-generated-mobile-table] > table {
  width: max-content !important;
  min-width: 100% !important;
  table-layout: auto !important;
}
th, td {
  max-width: none !important;
  overflow-wrap: normal !important;
  word-break: normal !important;
}
[data-generated-mobile-table] th,
[data-generated-mobile-table] td {
  white-space: nowrap !important;
}
/* The model's own nav row, revealed. Its classes, type, colour and spacing
   are untouched — only the display:none it inherited from a hidden/md:flex
   pair is overridden.
   It scrolls rather than wraps: a revealed row that wraps makes its host
   taller, and a position:fixed header does not push content down when it
   grows — it
   covers it. That is how a revealed nav put CART (0) on top of a hero
   headline. Scrolling keeps the host exactly the height it already was. */
[data-generated-mobile-nav-reveal] {
  display: flex !important;
  flex-wrap: nowrap !important;
  max-width: 100% !important;
  overflow-x: auto !important;
}
[data-generated-mobile-nav-reveal] > * {
  flex: 0 0 auto !important;
}
/* Keep brand/actions readable and give revealed links their own scroll row. */
[data-generated-mobile-nav-host] {
  flex-wrap: wrap !important;
  min-width: 0 !important;
  height: auto !important;
  min-height: 0 !important;
  max-height: none !important;
}
[data-generated-mobile-nav-host] > * {
  flex: 0 1 auto !important;
  min-width: min-content !important;
  max-width: 100% !important;
}
[data-generated-mobile-nav-host] > [data-generated-mobile-nav-slot] {
  flex: 0 0 100% !important;
  min-width: 0 !important;
  order: 99 !important;
}
[data-generated-mobile-nav-host] > [data-generated-mobile-nav-action] {
  flex: 0 1 auto !important;
  white-space: normal !important;
  overflow-wrap: normal !important;
}
[data-generated-mobile-nav-host] > :not([data-generated-mobile-nav-slot]) a,
[data-generated-mobile-nav-host] > :not([data-generated-mobile-nav-slot]) button {
  white-space: normal !important;
  overflow-wrap: normal !important;
}
[data-generated-mobile-nav-shell] {
  height: auto !important;
  min-height: 0 !important;
  max-height: none !important;
}
}
</style><script>(function(){
  var mql = window.matchMedia('${NARROW_VIEWPORT_BREAKPOINT}');
  var observer = null;
  var wasMobile = false;
  function runAll(){ enhance(); stackUnreadableRows(); }
  // Marks the wrapper so the CSS above can scroll a wide table instead of
  // crushing its cells. Adds no visible element of its own.
  function enhance(){
    document.querySelectorAll('table').forEach(function(table){
      var wrapper = table.parentElement;
      if (!wrapper) return;
      // Reuse a dedicated generic wrapper, never turn a page region into a scroller.
      var dedicated = ['DIV','FIGURE'].indexOf(wrapper.tagName) >= 0 &&
        Array.prototype.every.call(wrapper.childNodes, function(node){
          return node === table || node.nodeType === 8 || node.nodeType === 3 && !(node.textContent || '').trim();
        });
      if (!dedicated) {
        var container = document.createElement('div');
        wrapper.insertBefore(container, table);
        container.appendChild(table);
        wrapper = container;
      }
      wrapper.setAttribute('data-generated-mobile-table','true');
    });
    // A nav whose every destination is hidden below the breakpoint is a row
    // the model hid for wide screens and never built a replacement for.
    // Reveal what it already authored rather than inventing a control: any
    // synthesized chrome carries none of the page's design language and reads
    // as pasted on.
    document.querySelectorAll('nav,header').forEach(function(host){
      var links = host.querySelectorAll('a,button');
      if (!links.length) return;
      // A collapsed authored menu is reachable through its toggle. Revealing
      // it with !important defeats that toggle and covers the page content.
      var buttons = Array.prototype.filter.call(host.querySelectorAll('button'), function(button){
        return button.getBoundingClientRect().width > 0;
      });
      var controlled = [];
      buttons.forEach(function(button){
        (button.getAttribute('aria-controls') || '').split(/\\s+/).forEach(function(id){
          var panel = document.getElementById(id);
          if (panel && panel.querySelector('a[href]')) controlled.push(panel);
        });
      });
      // Generated inline handlers are compiled into scripts before this layer.
      // Recognize their explicit DOM toggle target without executing code.
      if (buttons.length) Array.prototype.forEach.call(document.scripts, function(script){
        var pattern = /getElementById\\(\\s*['"]([^'"]+)['"]\\s*\\)\\s*\\.classList\\.toggle\\(/g;
        var match;
        while ((match = pattern.exec(script.textContent || ''))) {
          var panel = document.getElementById(match[1]);
          if (panel && panel.querySelector('a[href]') && (host.contains(panel) || panel.parentElement === host.parentElement)) controlled.push(panel);
        }
      });
      // Reveal when any destination is unreachable, not only when all are: a
      // nav that keeps four links and drops three still loses a third of the
      // site, and every geometric signal reads it as fine.
      var lost = Array.prototype.filter.call(links, function(link){
        if (link.getBoundingClientRect().width !== 0) return false;
        return !controlled.some(function(panel){
          if (panel.contains(link)) return true;
          var href = link.getAttribute('href');
          return href && Array.prototype.some.call(panel.querySelectorAll('a[href]'), function(other){ return other.getAttribute('href') === href; });
        });
      });
      if (!lost.length) return;
      // Walk through the host, not up to it: the hidden element is often the
      // nav itself (<nav class="hidden md:flex">), not a wrapper inside it.
      Array.prototype.forEach.call(lost, function(link){
        var node = link;
        var group = null;
        while (node) {
          if (window.getComputedStyle(node).display === 'none') {
            node.setAttribute('data-generated-mobile-nav-reveal','true');
            if (!group) group = node;
          }
          if (node === host) break;
          node = node.parentElement;
        }
        if (!group) return;
        var row = group.parentElement;
        while (row) {
          var rowStyle = window.getComputedStyle(row);
          if ((rowStyle.display === 'flex' || rowStyle.display === 'inline-flex') &&
              rowStyle.flexDirection.indexOf('row') === 0) {
            var linkCount = (group.matches('a[href],button') ? 1 : 0) +
              group.querySelectorAll('a[href],button').length;
            row.setAttribute('data-generated-mobile-nav-host','true');
            host.setAttribute('data-generated-mobile-nav-shell','true');
            group.setAttribute(
              linkCount > 1 ? 'data-generated-mobile-nav-slot' : 'data-generated-mobile-nav-action',
              'true',
            );
            break;
          }
          if (row === host) break;
          row = row.parentElement;
        }
      });
    });
  }
  // Class-name rules only reach pages that happen to use Tailwind idioms.
  // This reads computed layout instead, so an inline style, a hand-written
  // grid-template-columns, a CSS multi-column block or a fixed-width flex row
  // is stacked on the same evidence: a container whose text children render
  // below a readable width at this viewport.
  var MIN_READABLE_PX = 170;
  function stackUnreadableRows(){
    var vw = document.documentElement.clientWidth;
    // A semantic navigation rail must not consume the main reading column.
    // Include body itself; ordinary row heuristics below only inspect descendants.
    document.querySelectorAll('main').forEach(function(main){
      var layout = main.parentElement;
      if (!layout || main.closest('dialog,[role="dialog"]')) return;
      var sidebar = Array.prototype.find.call(layout.children, function(child){
        return child.tagName === 'ASIDE' && child.querySelector('nav,[role="navigation"]');
      });
      if (!sidebar || sidebar.getBoundingClientRect().width <= 2 || main.getBoundingClientRect().width <= 2) return;
      var layoutStyle = window.getComputedStyle(layout);
      if ((layoutStyle.display !== 'flex' && layoutStyle.display !== 'inline-flex') ||
          layoutStyle.flexDirection.indexOf('row') !== 0) return;
      var mainStyle = window.getComputedStyle(main);
      var readableWidth = main.clientWidth - (parseFloat(mainStyle.paddingLeft) || 0) - (parseFloat(mainStyle.paddingRight) || 0);
      if (readableWidth >= Math.min(MIN_READABLE_PX, vw * 0.6) && main.scrollWidth <= main.clientWidth + 1) return;
      layout.setAttribute('data-generated-mobile-shell','true');
      layout.setAttribute('data-generated-mobile-stack','true');
    });
    Array.prototype.forEach.call(document.querySelectorAll('body *'), function(el){
      // Navigation items intentionally fit short labels. Hidden accessible
      // names still contribute to textContent, but are not visible prose.
      if (el.closest('nav,[role="navigation"]')) return;
      var cs = window.getComputedStyle(el);
      var isGrid = cs.display === 'grid' || cs.display === 'inline-grid';
      var isRow = (cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('column') !== 0;
      var isMulticol = cs.columnCount && cs.columnCount !== 'auto' && Number(cs.columnCount) > 1;
      if (!isGrid && !isRow && !isMulticol) return;
      if (el.closest('[data-generated-mobile-table]')) return;
      var kids = Array.prototype.filter.call(el.children, function(k){
        return k.getBoundingClientRect().width > 2 && (k.textContent || '').trim().length > 24;
      });
      if (kids.length < 2) return;
      var tooNarrow = kids.filter(function(k){
        return k.getBoundingClientRect().width < Math.min(MIN_READABLE_PX, vw * 0.6);
      });
      // Only when the majority of text children cannot hold a readable line.
      if (tooNarrow.length * 2 <= kids.length) return;
      el.setAttribute('data-generated-mobile-stack','true');
    });
  }
  function sync(){
    if (!mql.matches) {
      if (wasMobile) document.querySelectorAll('[data-generated-mobile-table]').forEach(function(wrapper){ wrapper.scrollLeft = 0; });
      wasMobile = false;
      if (observer) { observer.disconnect(); observer = null; }
      return;
    }
    wasMobile = true;
    enhance();
    stackUnreadableRows();
    if (!observer) {
      observer = new MutationObserver(runAll);
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  sync();
  if (mql.addEventListener) mql.addEventListener('change', sync);
  else if (mql.addListener) mql.addListener(sync);
})();</script>`

/**
 * Bakes the layer into a document, once.
 *
 * Idempotent on the marker so the two callers cannot double-inject: the
 * generator writes it into `generatedSource`, and the preview still injects it
 * for sessions generated before that existed.
 */
export function injectNarrowViewportRuntime(html: string): string {
  if (html.includes(NARROW_VIEWPORT_MARKER)) return html
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${NARROW_VIEWPORT_RUNTIME}</body>`)
  }
  return html + NARROW_VIEWPORT_RUNTIME
}
