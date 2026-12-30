/**
 * Masks session-ID UI in the real-time build capture. The dashboard shows
 * the session path (fake URL bar in the loader, the top bar after reveal);
 * a posted reel must not leak it. The capture injects SESSION_MASK_SCRIPT
 * on every document; it blurs any element whose own text contains a
 * `/generate/<id>` path or a bare id-like token, as the DOM changes.
 *
 * The regexes are shared with the unit test so what is tested is exactly
 * what runs in the page.
 */

/** `/generate/<id>` or `/api/sessions/<id>` paths. */
export const SESSION_PATH_SOURCE = String.raw`\/(?:generate|sessions|s)\/[A-Za-z0-9_-]{8,}`
/** Bare Convex-style ids: 20+ lowercase alphanumerics with a digit. */
export const SESSION_TOKEN_SOURCE = String.raw`\b(?=[a-z0-9]*\d)[a-z0-9]{20,40}\b`

/**
 * The app's own "Built with Ship Fast · 17.4s" badge measures something
 * else (server-side generation), so next to the reel's click → on-screen
 * stopwatch it would put two different numbers on screen. Masked too.
 */
export const APP_TIMER_BADGE_SOURCE = String.raw`Built with Ship Fast\s*·\s*\d+(?:\.\d+)?\s*s`

export const looksLikeSessionText = (text: string): boolean =>
  new RegExp(SESSION_PATH_SOURCE).test(text) ||
  new RegExp(SESSION_TOKEN_SOURCE).test(text)

export const looksLikeAppTimerBadge = (text: string): boolean =>
  new RegExp(APP_TIMER_BADGE_SOURCE, 'i').test(text)

export const SESSION_MASK_SCRIPT = `(() => {
  if (window.__sfSessionMask || window.top !== window) return;
  window.__sfSessionMask = true;
  const path = new RegExp(${JSON.stringify(SESSION_PATH_SOURCE)});
  const token = new RegExp(${JSON.stringify(SESSION_TOKEN_SOURCE)});
  const badge = new RegExp(${JSON.stringify(APP_TIMER_BADGE_SOURCE)}, 'i');
  const own = (el) => {
    let s = '';
    for (const n of el.childNodes) if (n.nodeType === 3) s += n.textContent;
    if (el instanceof HTMLInputElement) s += el.value;
    return s;
  };
  const scan = () => {
    const root = document.body;
    if (!root) return;
    for (const el of root.querySelectorAll('*')) {
      if (el.tagName === 'IFRAME' || el.dataset.sfMasked) continue;
      const t = own(el);
      // Never blur a container that holds the preview iframe: its textContent
      // includes the timer badge, which would blur the whole preview.
      const full = el.childElementCount <= 3 && !el.querySelector('iframe') ? (el.textContent || '') : '';
      if ((t && (path.test(t) || token.test(t))) || (full && badge.test(full))) {
        el.dataset.sfMasked = '1';
        el.style.setProperty('filter', 'blur(7px)', 'important');
      }
    }
  };
  // rAF-batched so masking never slows the page being timed.
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; scan(); });
  };
  const start = () => {
    scan();
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})()`
