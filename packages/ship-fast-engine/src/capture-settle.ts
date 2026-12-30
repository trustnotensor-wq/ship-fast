/**
 * Capture settle — the ONE readiness rule every screenshot of a generated
 * site waits on before the shutter fires.
 *
 * Generated sites boot through a loading state: a full-screen brand
 * preloader that exits once the page runtime (GSAP from a CDN) and assets
 * are in, fonts still swapping, hero photos still decoding. A fixed 4–6 s
 * delay shot that loading state whenever the CDN, the photos or the exit
 * script were slow, or the overlay had no exit at all (a markerless
 * `#preloader`, prod 2026-11-03, "Maison Aurelle"): the Slack image, the
 * gallery thumbnail and the vision judge all saw a logo on a dark screen.
 *
 * The predicate below is polled IN THE PAGE (Browserless `waitForFunction`,
 * or `evaluate` in a loop over CDP). It keeps its state on `window`, and
 * returns true once, in this order:
 *
 * 1. the document is parsed, has a body, and Tailwind (if loaded) compiled;
 * 2. no loading overlay is up — a `[data-preloader]`, or any fixed layer
 *    stacked above the page (z-index ≥ 1) that covers ≥ 85 % of the
 *    viewport and is either named like a loader or a bare brand screen
 *    (no heading, link, button or form, little text). Fixed heroes and
 *    decorative backgrounds don't qualify;
 * 3. `html`/`body` are not still hidden, web fonts are loaded, and every
 *    photo in the first screen has finished loading;
 * 4. no finite GSAP tween or CSS animation is running (the exit slide and
 *    hero intro finished), and all of the above held for `quietMs`;
 * 5. with `revealBelowFold`: the first `revealDepthPx` of the page (what a
 *    full-page shot keeps) was walked down and back up so scroll-reveal
 *    sections painted, their reveal animations finished, and the photos
 *    there finished loading.
 *
 * Past `deadlineMs`, a loader that never left is removed (and a scroll lock
 * it held released) so the capture shows the site, never the loader. The
 * predicate always resolves (it ends at ≈ deadline + quiet + walk +
 * imageCap), so a slow page degrades to "best effort" rather than a failed
 * capture.
 *
 * Plain-string JS on purpose: it runs in the remote browser, and a bundler
 * must not rename or helper-wrap it.
 */

export type CaptureSettleOptions = {
  /** Walk the page so scroll-reveal content is painted (full-page shots). */
  revealBelowFold?: boolean
  /** Give up waiting for a loader to leave after this long; remove it. */
  deadlineMs?: number
  /** How long the page must stay ready before the shot. */
  quietMs?: number
  /** Below-the-fold photos are awaited down to this page offset. */
  revealDepthPx?: number
  /** Cap on waiting for those below-the-fold photos. */
  imageCapMs?: number
}

export const CAPTURE_SETTLE_DEFAULTS = {
  deadlineMs: 10_000,
  quietMs: 1_500,
  revealDepthPx: 2_400,
  imageCapMs: 4_000,
} as const

/** Upper bound on how long the predicate can keep returning false. */
export const captureSettleBudgetMs = (options: CaptureSettleOptions = {}) => {
  const deadline = options.deadlineMs ?? CAPTURE_SETTLE_DEFAULTS.deadlineMs
  const quiet = options.quietMs ?? CAPTURE_SETTLE_DEFAULTS.quietMs
  const imageCap = options.imageCapMs ?? CAPTURE_SETTLE_DEFAULTS.imageCapMs
  // walk: ≤ 40 steps × 120 ms + 400 ms back-to-top pause
  const walk = options.revealBelowFold ? 40 * 120 + 400 + imageCap : 0
  return deadline + quiet + walk
}

/**
 * Source of a zero-argument function expression, `() => boolean`, to poll in
 * the page until it returns true.
 */
export const buildCaptureSettleFunction = (
  options: CaptureSettleOptions = {},
): string => {
  const deadline = options.deadlineMs ?? CAPTURE_SETTLE_DEFAULTS.deadlineMs
  const quiet = options.quietMs ?? CAPTURE_SETTLE_DEFAULTS.quietMs
  const depth = options.revealDepthPx ?? CAPTURE_SETTLE_DEFAULTS.revealDepthPx
  const imageCap = options.imageCapMs ?? CAPTURE_SETTLE_DEFAULTS.imageCapMs
  const reveal = options.revealBelowFold === true
  return `() => {
  var w = window, d = document, now = performance.now();
  var s = w.__sfSettle || (w.__sfSettle = { t0: now, readySince: 0, phase: 'settle', walkStart: 0, walkEnd: 0, forced: 0 });
  var DEADLINE = ${deadline}, QUIET = ${quiet}, REVEAL = ${reveal}, DEPTH = ${depth}, IMAGE_CAP = ${imageCap};
  if (s.phase === 'done') return true;
  if (d.readyState === 'loading' || !d.body || d.body.children.length === 0) return false;
  var late = now - s.t0 > DEADLINE;
  var vw = w.innerWidth, vh = w.innerHeight;
  var imagesDone = function (maxPageY) {
    var imgs = d.images;
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.complete) continue;
      var r = img.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      var top = r.top + w.scrollY;
      if (r.bottom + w.scrollY > 0 && top < maxPageY) return false;
    }
    return true;
  };
  // a finite GSAP tween or CSS animation/transition still running: a reveal mid-fade, a headline
  // mid-split (infinite marquees and loops never settle and are ignored)
  var animating = function () {
    try {
      var tl = w.gsap && w.gsap.globalTimeline && w.gsap.globalTimeline.getChildren ? w.gsap.globalTimeline.getChildren(true, true, false) : [];
      for (var t = 0; t < tl.length; t++) if (tl[t].isActive() && tl[t].repeat() !== -1) return true;
      var anims = d.getAnimations ? d.getAnimations() : [];
      for (var a = 0; a < anims.length; a++) {
        var timing = anims[a].effect && anims[a].effect.getComputedTiming ? anims[a].effect.getComputedTiming() : null;
        if (anims[a].playState === 'running' && timing && timing.iterations !== Infinity) return true;
      }
    } catch (error) {}
    return false;
  };
  if (s.phase === 'walk') {
    if (!s.walkEnd) return false;
    if (now - s.walkEnd < 400) return false;
    if ((!imagesDone(DEPTH) || animating()) && now - s.walkEnd < IMAGE_CAP) return false;
    s.phase = 'done';
    return true;
  }
  var tw = d.querySelector('script[src*="tailwindcss"], script[src*="tailwind-browser"]');
  if (tw && typeof w.tailwind === 'undefined' && !late) return false;
  var shown = function (el) {
    var cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05;
  };
  var covers = function (el) {
    var r = el.getBoundingClientRect();
    var x = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    var y = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    return x * y >= vw * vh * 0.85;
  };
  var LOADER_NAME = /(pre-?loader|loader|loading|splash|spinner|intro-?screen|curtain)/i;
  var CONTENT = 'main,section,article,header,nav,footer,form,input,textarea,select,iframe,h1,h2,a[href],button';
  var isLoader = function (el) {
    if (!el || el === d.body || el === d.documentElement) return false;
    if (!shown(el) || !covers(el)) return false;
    if (el.hasAttribute('data-preloader')) return !el.querySelector('main,section,header,nav,footer');
    var cs = getComputedStyle(el);
    if (cs.position !== 'fixed') return false;
    var z = parseInt(cs.zIndex, 10);
    if (!(z >= 1)) return false;
    var name = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '');
    if (LOADER_NAME.test(name)) return !el.querySelector('main,section,article,header,nav,footer,form');
    return !el.querySelector(CONTENT) && (el.textContent || '').replace(/\\s+/g, ' ').trim().length <= 160;
  };
  var loaders = [];
  var marked = d.querySelectorAll('[data-preloader]');
  for (var m = 0; m < marked.length; m++) if (isLoader(marked[m])) loaders.push(marked[m]);
  var points = [[0.5, 0.5], [0.25, 0.3], [0.75, 0.7]];
  for (var p = 0; p < points.length; p++) {
    var hit = d.elementFromPoint(vw * points[p][0], vh * points[p][1]);
    var fixedTop = null;
    for (var e = hit; e && e !== d.body && e !== d.documentElement; e = e.parentElement) {
      if (getComputedStyle(e).position === 'fixed') fixedTop = e;
    }
    if (fixedTop && loaders.indexOf(fixedTop) < 0 && isLoader(fixedTop)) loaders.push(fixedTop);
  }
  if (loaders.length && late) {
    for (var k = 0; k < loaders.length; k++) loaders[k].style.setProperty('display', 'none', 'important');
    [d.documentElement, d.body].forEach(function (el) {
      if (getComputedStyle(el).overflowY === 'hidden') el.style.setProperty('overflow-y', 'auto', 'important');
    });
    s.forced += loaders.length;
    loaders = [];
  }
  var pageHidden = !shown(d.documentElement) || !shown(d.body);
  var fontsDone = !d.fonts || d.fonts.status === 'loaded';
  var ready = loaders.length === 0 && (late || (!pageHidden && fontsDone && imagesDone(vh) && !animating()));
  if (!ready) { s.readySince = 0; return false; }
  if (!s.readySince) s.readySince = now;
  if (now - s.readySince < QUIET) return false;
  w.__sfSettleReport = { ms: Math.round(now - s.t0), forcedLoaders: s.forced, late: late };
  if (!REVEAL) { s.phase = 'done'; return true; }
  s.phase = 'walk';
  s.walkStart = now;
  var y = 0, steps = 0;
  var timer = setInterval(function () {
    y += w.innerHeight * 0.8;
    steps++;
    w.scrollTo(0, y);
    if (y >= Math.min(d.documentElement.scrollHeight, DEPTH) || steps >= 40) {
      clearInterval(timer);
      w.scrollTo(0, 0);
      s.walkEnd = performance.now();
    }
  }, 120);
  return false;
}`
}

/**
 * Poll the settle predicate over a page handle that can evaluate an
 * expression (CDP `CdpTarget`, Playwright `Page`). Resolves true once the
 * page settled, false if the budget ran out first (the caller shoots anyway —
 * a late shot of the site beats a failed capture).
 */
export const waitForCaptureSettled = async (
  page: { evaluate: (expression: string) => Promise<unknown> },
  options: CaptureSettleOptions = {},
): Promise<boolean> => {
  const expression = `(${buildCaptureSettleFunction(options)})()`
  const deadline = Date.now() + captureSettleBudgetMs(options) + 2_000
  while (Date.now() < deadline) {
    const settled = await page.evaluate(expression).catch(() => false)
    if (settled === true) return true
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return false
}
