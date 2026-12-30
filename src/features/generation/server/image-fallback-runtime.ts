/**
 * Image fallback runtime — no generated page ever shows a broken image.
 *
 * Generated pages often build cards from JS data (`img: "none"`, an invented
 * URL, or a stock literal that `enforceVerifiedMediaUrls` neutralised to
 * "none"), and the CSP blocks anything not supplied — so the browser shows a
 * broken-image icon with raw alt text.
 *
 * The runtime watches every <img> (initial markup, JS-inserted nodes, load
 * errors) and, for one whose src is empty/`none`/a template token or that
 * failed to load, removes the picture from the layout: the image and any
 * wrapper that exists only to frame it are hidden, so a card becomes a
 * typographic card. That is exactly what the image contract asks of the
 * model ("if no relevant supplied asset exists, omit optional photography").
 *
 * It used to paint a gradient tile with the alt text's first letters. Those
 * tiles read as placeholders ("आक", "पभ", "GB" on product cards were flagged in
 * every launch-video review) and `charAt(0)` split Indic graphemes.
 *
 * Never another stock photo: PRODUCT-SPEC / ADR 0002 — exhausted optional
 * media becomes a non-depictive treatment and is "never replaced with
 * unrelated stock media" (a curry photo on a "Dosa" card).
 */

const MARKER = 'sf-image-fallback'

// Climb from the <img> through wrappers that hold nothing else (no text, no
// other element) — the aspect-ratio frame around a card photo — and hide the
// outermost one. Stops at <body> and at any element carrying content.
const runtime = (): string =>
  `(function(){` +
  `function bad(s){return !s||/^(none|null|undefined|#|about:blank)$/i.test(s.trim())||s.indexOf('\${')>=0||s.indexOf('{{')>=0}` +
  `function frameOf(im){var el=im;for(var i=0;i<3;i++){var p=el.parentElement;if(!p||p===document.body||p.tagName==='MAIN'||p.tagName==='SECTION'||p.children.length!==1||(p.textContent||'').trim())break;el=p}return el}` +
  `function fix(im){if(im.getAttribute('data-${MARKER}'))return;im.setAttribute('data-${MARKER}','1');im.removeAttribute('srcset');im.removeAttribute('src');frameOf(im).style.setProperty('display','none','important')}` +
  `function check(im){var s=im.getAttribute('src');if(bad(s))fix(im);else if(im.complete&&im.naturalWidth===0)fix(im)}` +
  `addEventListener('error',function(e){var t=e.target;if(t&&t.tagName==='IMG')fix(t)},true);` +
  `function scan(){var a=document.querySelectorAll('img');for(var i=0;i<a.length;i++)check(a[i])}` +
  `new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var n=ms[i].addedNodes;for(var j=0;j<n.length;j++){var x=n[j];if(x.tagName==='IMG')check(x);else if(x.querySelectorAll){var a=x.querySelectorAll('img');for(var k=0;k<a.length;k++)check(a[k])}}}}).observe(document.documentElement,{childList:true,subtree:true});` +
  `if(document.readyState==='loading')addEventListener('DOMContentLoaded',scan);else scan();addEventListener('load',scan)})();`

export const injectImageFallbackRuntime = (
  html: string,
): { html: string; injected: boolean } => {
  if (html.includes(`id="${MARKER}"`)) return { html, injected: false }
  const tag = `<script id="${MARKER}">${runtime()}</script>`
  const head = html.match(/<head[^>]*>/i)
  if (head?.index !== undefined) {
    const at = head.index + head[0].length
    return {
      html: `${html.slice(0, at)}${tag}${html.slice(at)}`,
      injected: true,
    }
  }
  return { html: `${tag}${html}`, injected: true }
}
