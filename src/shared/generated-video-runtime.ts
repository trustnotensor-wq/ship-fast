import { parseHTML } from 'linkedom'

const VIDEO_STYLE = `
[data-ship-fast-video-poster]{display:none!important;pointer-events:none}
[data-ship-fast-video-toggle]{min-width:44px;min-height:44px;padding:10px 14px;border:1px solid #ffffff99;border-radius:999px;background:#171717e6;color:#fff;font:600 13px/1.2 system-ui,sans-serif;cursor:pointer;align-items:center;justify-content:center;gap:6px}
[data-ship-fast-video-toggle]:focus-visible{outline:3px solid #fff;outline-offset:3px;box-shadow:0 0 0 6px #171717}
@media(prefers-reduced-motion:reduce){
video[data-ship-fast-video-poster-ready]:not([data-ship-fast-video-playing]){display:none!important}
video[data-ship-fast-video-poster-ready]:not([data-ship-fast-video-playing])+[data-ship-fast-video-poster]{display:var(--ship-fast-video-display,inline-block)!important}
}`

const VIDEO_RUNTIME = `(() => {
  if (typeof window.__shipFastVideoCleanup === 'function') window.__shipFastVideoCleanup();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const states = new Map();
  let serial = 0;
  let closed = false;
  let observer;
  const play = (video) => {
    if (video.hasAttribute('data-ship-fast-video-background')) video.setAttribute('preload', 'metadata');
    try { const promise = video.play(); if (promise && promise.catch) promise.catch(() => {}); } catch (_) {}
  };
  const prepare = (video) => {
    if (states.has(video)) return;
    video.removeAttribute('autoplay');
    video.setAttribute('data-ship-fast-video-autoplay', '');
    if (!video.hasAttribute('controls') && video.hasAttribute('muted') && video.hasAttribute('loop')) {
      video.setAttribute('data-ship-fast-video-background', '');
      if (motion.matches) video.setAttribute('preload', 'none');
    }
    const createdId = !video.id;
    if (createdId) { do { video.id = 'ship-fast-video-' + (++serial); } while (document.getElementById(video.id) !== video); }
    const links = Array.from(document.querySelectorAll('button[aria-controls],[role="button"][aria-controls]'))
      .filter((button) => (button.getAttribute('aria-controls') || '').split(/\\s+/).includes(video.id));
    const nativeControls = video.hasAttribute('controls');
    const state = { allowed: false, removers: [], button: null, poster: null, createdId };
    states.set(video, state);
    const listen = (target, name, handler, capture = false) => {
      target.addEventListener(name, handler, capture);
      state.removers.push(() => target.removeEventListener(name, handler, capture));
    };
    let poster = video.nextElementSibling;
    if (!poster || !poster.hasAttribute('data-ship-fast-video-poster')) poster = null;
    if (!nativeControls && video.getAttribute('poster')) {
      if (!poster) {
        poster = document.createElement('img');
        poster.setAttribute('data-ship-fast-video-poster', '');
        poster.setAttribute('aria-hidden', 'true');
        poster.alt = '';
        poster.src = video.getAttribute('poster');
        poster.className = video.className;
        poster.style.cssText = video.getAttribute('style') || '';
        video.insertAdjacentElement('afterend', poster);
      }
      state.updatePoster = () => {
        // Measure authored geometry without the reduced-motion display rule.
        // Both mutations happen in one task; no playback reset or repaint.
        video.removeAttribute('data-ship-fast-video-poster-ready');
        const computed = window.getComputedStyle(video);
        poster.style.setProperty('--ship-fast-video-display', computed.getPropertyValue('display'));
        for (const property of ['position','top','right','bottom','left','width','height','object-fit','object-position','border-radius','z-index']) {
          poster.style.setProperty(property, computed.getPropertyValue(property));
        }
        video.setAttribute('data-ship-fast-video-poster-ready', '');
      };
      state.updatePoster();
      state.poster = poster;
    }
    const sync = () => {
      if (motion.matches && state.allowed && !video.paused) video.setAttribute('data-ship-fast-video-playing', '');
      else video.removeAttribute('data-ship-fast-video-playing');
      if (state.button) {
        state.button.textContent = video.paused ? 'Play video' : 'Pause video';
        state.button.setAttribute('aria-label', video.paused ? 'Play background video' : 'Pause background video');
      }
    };
    const allow = () => {
      state.allowed = true;
      video.removeAttribute('data-ship-fast-video-user-paused');
    };
    if (!nativeControls && links.length === 0) {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('data-ship-fast-video-toggle', '');
      button.setAttribute('aria-controls', video.id);
      const parent = video.parentElement;
      const absolute = window.getComputedStyle(video).position === 'absolute';
      if (parent && absolute && window.getComputedStyle(parent).position !== 'static') {
        button.style.cssText = 'position:absolute;right:16px;bottom:16px;z-index:30;display:inline-flex';
        parent.appendChild(button);
      } else {
        button.style.cssText = 'position:relative;display:inline-flex;margin:8px 0';
        (poster || video).insertAdjacentElement('afterend', button);
      }
      state.button = button;
      listen(button, 'click', () => {
        if (video.paused) { allow(); play(video); }
        else { state.allowed = false; video.setAttribute('data-ship-fast-video-user-paused', ''); video.pause(); }
        sync();
      });
    } else {
      for (const button of links) listen(button, 'click', allow, true);
      if (nativeControls) { listen(video, 'pointerdown', allow, true); listen(video, 'keydown', allow, true); }
    }
    listen(video, 'play', sync);
    listen(video, 'playing', sync);
    listen(video, 'pause', () => { video.setAttribute('data-ship-fast-video-user-paused', ''); sync(); });
    listen(video, 'ended', sync);
    listen(video, 'error', sync);
    state.sync = sync;
    if (motion.matches) video.pause();
    else if (!video.hasAttribute('data-ship-fast-video-user-paused')) play(video);
    sync();
  };
  const release = (video, state) => {
    for (const remove of state.removers) remove();
    if (state.button) state.button.remove();
    if (state.poster) state.poster.remove();
    video.removeAttribute('data-ship-fast-video-poster-ready');
    video.removeAttribute('data-ship-fast-video-playing');
    if (state.createdId) video.removeAttribute('id');
    states.delete(video);
  };
  const scan = () => {
    if (closed) return;
    for (const [video, state] of states) if (!video.isConnected) release(video, state);
    for (const video of document.querySelectorAll('video[autoplay],video[data-ship-fast-video-autoplay]')) prepare(video);
  };
  const onPlay = (event) => {
    const video = event.target;
    if (!video || !video.matches || !video.matches('video[autoplay],video[data-ship-fast-video-autoplay]')) return;
    const state = states.get(video);
    if (motion.matches && !(state && state.allowed)) video.pause();
  };
  const onMotion = () => {
    for (const [video, state] of states) {
      if (state.updatePoster) state.updatePoster();
      if (motion.matches) { state.allowed = false; video.pause(); }
      state.sync();
    }
  };
  const onResize = () => { for (const state of states.values()) if (state.updatePoster) state.updatePoster(); };
  const boot = () => {
    if (closed) return;
    scan();
    observer = new MutationObserver(scan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (observer) observer.disconnect();
    motion.removeEventListener('change', onMotion);
    document.removeEventListener('play', onPlay, true);
    document.removeEventListener('DOMContentLoaded', boot);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('resize', onResize);
    for (const [video, state] of states) release(video, state);
  };
  const onPageHide = (event) => { if (!event.persisted) cleanup(); };
  window.__shipFastVideoCleanup = cleanup;
  document.addEventListener('play', onPlay, true);
  motion.addEventListener('change', onMotion);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('resize', onResize);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();`

/**
 * Own autoplay only; retain media URLs/time, native controls and explicitly
 * associated authored controls. Reduced motion pauses without automatic resume;
 * an explicit user Play may opt back in. Returns unchanged when no autoplay
 * video exists. Persist this artifact so preview/export share the behavior.
 */
export const injectGeneratedVideoRuntime = (html: string): string => {
  if (html.includes('data-ship-fast-video-runtime')) return html
  const { document } = parseHTML(html)
  const videos = [...document.querySelectorAll('video[autoplay]')]
  if (videos.length === 0) return html
  const head = document.querySelector('head')
  if (!head) return html
  for (const video of videos) {
    video.removeAttribute('autoplay')
    video.setAttribute('data-ship-fast-video-autoplay', '')
    if (
      !video.hasAttribute('controls') &&
      video.hasAttribute('muted') &&
      video.hasAttribute('loop')
    ) {
      // Defer clip loading until the runtime has checked motion preference.
      // Normal autoplay or an explicit Play promotes this to metadata.
      video.setAttribute('data-ship-fast-video-background', '')
      video.setAttribute('preload', 'none')
    }
    if (video.hasAttribute('controls') || !video.getAttribute('poster'))
      continue
    const poster = document.createElement('img')
    poster.setAttribute('data-ship-fast-video-poster', '')
    poster.setAttribute('aria-hidden', 'true')
    poster.setAttribute('alt', '')
    poster.setAttribute('src', video.getAttribute('poster') ?? '')
    for (const name of ['class', 'style', 'width', 'height', 'hidden']) {
      const value = video.getAttribute(name)
      if (value !== null) poster.setAttribute(name, value)
    }
    video.setAttribute('data-ship-fast-video-poster-ready', '')
    video.insertAdjacentElement('afterend', poster)
  }
  const style = document.createElement('style')
  style.setAttribute('data-ship-fast-video-style', '')
  style.textContent = VIDEO_STYLE
  const script = document.createElement('script')
  script.setAttribute('data-ship-fast-video-runtime', '')
  script.textContent = VIDEO_RUNTIME
  head.insertBefore(style, head.firstChild)
  head.insertBefore(script, head.firstChild)
  return document.toString()
}
