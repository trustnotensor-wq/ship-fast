/**
 * Framework-agnostic DOM listener scripts injected into preview iframes.
 *
 * Used by `injectHtmlFeatureRuntime` in GeneratedModulePreview to wire
 * postMessage-driven theme updates, navigation, logo swaps, and broken-image
 * cleanup into standalone HTML preview documents. All listeners are DOM-based
 * and work on any HTML — no framework dependency.
 */

import { THEME_VAR_KEYS } from '@ship-fast/engine/theme-apply.js'

/** Inline `<script>` that wires the preview iframe to the parent dashboard:
 *  - theme update listener (applies CSS vars + loads fonts via postMessage)
 *  - navigation listener (forwards page changes as `sf-navigate` events)
 *  - logo swap listener (caches + re-applies brand logo via MutationObserver)
 *  - broken-image cleanup (removes unresolved `/api/pexels|images|image` imgs)
 *
 *  The logo listener caches the latest logoSrc and re-applies it via a
 *  MutationObserver whenever logo slots appear in the DOM — preview content
 *  may render asynchronously, so `[data-slot="logo-image"]` elements may not
 *  exist yet when the message arrives. */
export const THEME_LISTENER_SCRIPT = `<script>
// Theme update listener — receives postMessage from parent and applies CSS vars
window.addEventListener('message', function(e) {
  var d = e.data;
  if (!d || d.type !== 'ship-fast-theme-update') return;
  var root = document.documentElement;
  var keys = ${JSON.stringify([...THEME_VAR_KEYS])};
  for (var i = 0; i < keys.length; i++) root.style.removeProperty('--' + keys[i]);
  if (d.themeStyles) {
    var props = d.isDark ? d.themeStyles.dark : d.themeStyles.light;
    if (props) { for (var k in props) { if (props[k] != null) root.style.setProperty('--' + k, String(props[k])); } }
    // Load fonts from theme
    var families = [];
    var variants = [d.themeStyles.light, d.themeStyles.dark];
    for (var vi = 0; vi < variants.length; vi++) {
      var fontKeys = ['font-sans','font-serif','font-mono'];
      for (var fi = 0; fi < fontKeys.length; fi++) {
        var raw = variants[vi][fontKeys[fi]];
        if (typeof raw !== 'string') continue;
        var first = raw.split(',')[0].trim().replace(/^["']|["']$/g, '');
        if (first && !/^(ui-|system|-apple|blinkmac|segoe|roboto$|helvetica|arial|sans-serif|serif|monospace|menlo|consolas|courier|georgia|cambria|times)/i.test(first)) {
          if (families.indexOf(first) === -1) families.push(first);
        }
      }
    }
    if (families.length > 0) {
      var existing = document.querySelectorAll('[data-theme-font]');
      for (var ei = 0; ei < existing.length; ei++) existing[ei].remove();
      var params = families.map(function(f) { return 'family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':wght@400;500;600;700;800;900'; }).join('&');
      var link = document.createElement('link');
      link.setAttribute('data-theme-font', '');
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?' + params + '&display=swap';
      document.head.appendChild(link);
    }
  }
  if (d.isDark) { root.classList.add('dark'); root.style.colorScheme = 'dark'; }
  else { root.classList.remove('dark'); root.style.colorScheme = 'light'; }
});
// Navigation listener — receives page changes from parent dashboard
window.addEventListener('message', function(e) {
  var d = e.data;
  if (!d || d.type !== 'ship-fast-navigate') return;
  window.dispatchEvent(new CustomEvent('sf-navigate', { detail: { page: d.page } }));
});
// Logo swap listener — receives selected brand logo from parent dashboard.
// Preview content may render asynchronously, so [data-slot="logo-image"]
// elements may not exist yet when this message arrives. We cache the latest
// logoSrc and re-apply it via a MutationObserver whenever logo slots appear
// in the DOM (initial render, in-app navigation re-renders, etc.). Without
// this, the logo only applied if the message arrived after the preview had
// already rendered.
window.__shipFastLogoSrc = null;
function __shipFastApplyLogo() {
  var logoSrc = window.__shipFastLogoSrc;
  var slots = document.querySelectorAll('[data-slot="logo-image"]');
  if (!slots.length && logoSrc) {
    var host = document.querySelector('header, nav, body');
    if (host) {
      var slot = document.createElement('span');
      slot.setAttribute('data-slot', 'logo-image');
      slot.setAttribute('aria-hidden', 'true');
      slot.className = 'inline-flex size-8 shrink-0 items-center justify-center';
      slot.innerHTML = '<img alt="" class="block size-full object-contain" />';
      host.insertBefore(slot, host.firstChild);
      slots = document.querySelectorAll('[data-slot="logo-image"]');
    }
  }
  for (var i = 0; i < slots.length; i++) {
    var slot = slots[i];
    var img = slot instanceof HTMLImageElement ? slot : slot.querySelector('img');
    if (!(img instanceof HTMLImageElement)) continue;
    if (logoSrc) {
      if (!img.getAttribute('data-brand-logo-original-src')) {
        img.setAttribute('data-brand-logo-original-src', img.src);
      }
      if (img.src !== logoSrc) img.src = logoSrc;
    } else {
      var original = img.getAttribute('data-brand-logo-original-src');
      if (original) { img.src = original; img.removeAttribute('data-brand-logo-original-src'); }
    }
  }
}
var __shipFastLogoPending = false;
function __shipFastScheduleLogoApply() {
  if (__shipFastLogoPending) return;
  __shipFastLogoPending = true;
  Promise.resolve().then(function() { __shipFastLogoPending = false; __shipFastApplyLogo(); });
}
window.addEventListener('message', function(e) {
  var d = e.data;
  if (!d || d.type !== 'ship-fast-logo-update') return;
  window.__shipFastLogoSrc = d.logoSrc;
  __shipFastApplyLogo();
});
if (window.__shipFastLogoObserver) { window.__shipFastLogoObserver.disconnect(); }
window.__shipFastLogoObserver = new MutationObserver(function() { __shipFastScheduleLogoApply(); });
window.__shipFastLogoObserver.observe(document.body, { childList: true, subtree: true });
// Unresolved internal stock searches are optional media, not permission to
// display a broken slot or substitute an unrelated image.
window.addEventListener('error', function(e) {
  var target = e.target;
  if (!(target instanceof HTMLImageElement)) return;
  try {
    var url = new URL(target.getAttribute('src') || '', window.location.href);
    if (url.pathname === '/api/pexels' || url.pathname === '/api/images' || url.pathname === '/api/image') {
      target.remove();
    }
  } catch {}
}, true);
// Media refresh — the parent posts 'ship-fast-media-refresh' when a healed
// revision lands (updatedAt bump). placeholdr.dev renders images async, so
// imgs that arrived broken get re-requested in place — no iframe reload.
window.addEventListener('message', function(e) {
  var d = e.data;
  if (!d || d.type !== 'ship-fast-media-refresh') return;
  var rev = String(d.revision || Date.now());
  var imgs = document.querySelectorAll('img');
  for (var i = 0; i < imgs.length; i++) {
    var img = imgs[i];
    var src = img.getAttribute('src') || '';
    if (!src || src.indexOf('data:') === 0) continue;
    var broken = !img.complete || img.naturalWidth === 0;
    var generated = src.indexOf('placeholdr.dev') !== -1;
    if (!broken && !generated) continue;
    var clean = src.replace(/([?&])_sfrev=[^&]*/g, '');
    img.src = clean + (clean.indexOf('?') === -1 ? '?' : '&') + '_sfrev=' + rev;
  }
});
</script>`
