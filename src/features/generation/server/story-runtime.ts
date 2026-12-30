/** Model code paints a pose; this runtime alone owns scrolling and lifecycle. */
export const buildStoryRuntime = (
  renderer: string,
): string => `<script data-story-runtime>
(() => {
  window.__sfStoryCleanup?.();
  const render = (root, progress, chapterIndex, chapterProgress) => {${renderer}\n};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 700px)');
  let root = null, chapters = [], frame = 0, indexElement = null;
  let media = [];
  const releaseMedia = () => {
    for (const state of media) {
      if (state.video) {
        state.desired = false;
        state.video.pause();
        state.button?.removeEventListener('click', state.toggle);
        for (const event of ['play', 'pause', 'ended', 'error']) state.video.removeEventListener(event, state.sync);
      }
      if (state.home && root?.contains(state.home)) {
        if (state.figure.parentElement !== state.home) state.home.appendChild(state.figure);
      } else if (state.home) state.figure.remove();
      state.figure.hidden = false;
    }
    media = [];
  };
  const prepareMedia = (figures) => {
    releaseMedia();
    media = figures.map(figure => {
      const index = Number(figure.dataset.storyMedia);
      const video = figure.querySelector('video[data-story-video]');
      const button = figure.querySelector('[data-story-video-toggle]');
      const state = { figure, index, video, button, home: root.querySelector('[data-story-media-home="' + index + '"]'), desired: false, attempted: false, allowed: false, reducedHold: reduced.matches };
      if (!video) return state;
      video.muted = true;
      state.sync = () => {
        if (button) {
          const label = video.paused ? 'Play video' : 'Pause video';
          if (button.textContent !== label) button.textContent = label;
          button.setAttribute('aria-label', label);
        }
      };
      state.play = () => {
        state.desired = true; state.attempted = true;
        video.preload = 'metadata';
        try {
          const attempt = video.play();
          if (attempt?.then) attempt.then(() => { if (!state.desired) video.pause(); state.sync(); }).catch(() => { state.sync(); });
        } catch (_) { state.sync(); }
      };
      state.toggle = () => {
        if (video.paused) {
          delete video.dataset.storyUserPaused;
          state.allowed = true; state.reducedHold = false; state.play();
        } else {
          video.dataset.storyUserPaused = 'true';
          state.allowed = false; state.desired = false; video.pause();
        }
        state.sync();
      };
      button?.addEventListener('click', state.toggle);
      for (const event of ['play', 'pause', 'ended', 'error']) video.addEventListener(event, state.sync);
      state.sync();
      return state;
    });
  };
  const paintMedia = (staticMode, chapterIndex) => {
    for (const state of media) {
      const destination = state.home;
      if (destination && state.figure.parentElement !== destination) destination.appendChild(state.figure);
      state.figure.hidden = false;
      if (!state.video) continue;
      const bounds = state.figure.getBoundingClientRect();
      const active = !document.hidden && !state.figure.hidden && (staticMode || state.index === chapterIndex) && bounds.bottom > 0 && bounds.top < innerHeight;
      if (!active || (staticMode && !state.allowed)) {
        state.desired = false; state.attempted = false; state.video.pause();
      } else if (!state.video.dataset.storyUserPaused && !state.reducedHold && !state.attempted && (!staticMode || state.allowed)) {
        state.play();
      }
      state.sync();
    }
  };
  const clamp = value => Math.max(0, Math.min(1, value));
  const paint = () => {
    frame = 0;
    if (!root || !chapters.length) return;
    if (indexElement) {
      const height = Math.ceil(indexElement.getBoundingClientRect().height);
      if (Number.isFinite(height) && height >= 0) {
        const value = height + 'px';
        if (root.style.getPropertyValue('--sf-story-index-height') !== value) root.style.setProperty('--sf-story-index-height', value);
      }
    }
    const staticMode = reduced.matches || mobile.matches;
    const tops = chapters.map(chapter => chapter.getBoundingClientRect().top);
    const anchor = innerHeight * .5;
    let position = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (anchor >= tops[i]) position = i + clamp((anchor - tops[i]) / Math.max(1, tops[i + 1] - tops[i]));
    }
    const progress = staticMode ? 1 : clamp(position / Math.max(1, tops.length - 1));
    const chapterIndex = Math.min(tops.length - 1, Math.floor(position));
    const currentChapter = root.querySelector('[data-story-current-chapter]');
    const heading = chapters[chapterIndex].querySelector('h2,h3,h4,h5,h6')?.textContent?.trim() || '';
    if (currentChapter) {
      const label = String(chapterIndex + 1).padStart(2, '0') + ' / ' + String(chapters.length).padStart(2, '0') + (heading ? ' — ' + heading : '');
      if (currentChapter.textContent !== label) currentChapter.textContent = label;
    }
    for (const link of root.querySelectorAll('[data-story-chapter-link]')) {
      if (Number(link.dataset.storyChapterLink) === chapterIndex) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    }
    root.dataset.storyCurrentChapter = String(chapterIndex);
    root.dataset.storyMotion = staticMode ? 'static' : 'scroll';
    root.dataset.storyProgress = progress.toFixed(4);
    root.style.setProperty('--story-progress', String(progress));
    try {
      render(root, progress, staticMode && !media.length ? tops.length - 1 : chapterIndex, staticMode ? 1 : position - chapterIndex);
      if (media.length) paintMedia(staticMode, chapterIndex);
      delete root.dataset.storyError;
    } catch (error) {
      root.dataset.storyError = String(error);
      console.error('Story renderer failed', error);
    }
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const onScroll = schedule;
  const resize = new ResizeObserver(schedule);
  const bind = () => {
    const next = document.getElementById('sf-story');
    const nextIndex = next?.querySelector('.sf-story-index') || null;
    const nextChapters = next ? [...next.querySelectorAll('[data-story-chapter]')] : [];
    const nextMedia = next ? [...next.querySelectorAll('[data-story-media]')].sort((a, b) => Number(a.dataset.storyMedia) - Number(b.dataset.storyMedia)) : [];
    const sameMedia = nextMedia.length === media.length && nextMedia.every((figure, index) => figure === media[index].figure);
    if (next === root && nextIndex === indexElement && sameMedia && nextChapters.length === chapters.length && nextChapters.every((chapter, index) => chapter === chapters[index])) return;
    resize.disconnect();
    releaseMedia();
    root = next;
    indexElement = nextIndex;
    chapters = nextChapters;
    if (root && nextMedia.length) prepareMedia(nextMedia.filter(figure => root.contains(figure)));
    if (root) { resize.observe(root); if (indexElement) resize.observe(indexElement); chapters.forEach(chapter => resize.observe(chapter)); }
    schedule();
  };
  const mutations = new MutationObserver(bind);
  mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-story-chapter', 'data-story-media'] });
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', schedule);
  const onMotion = () => {
    if (reduced.matches) for (const state of media) if (state.video) {
      state.reducedHold = true; state.allowed = false; state.desired = false;
      state.video.pause(); state.sync();
    }
    schedule();
  };
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', onMotion);
  mobile.addEventListener('change', schedule);
  window.__sfStoryCleanup = () => {
    cancelAnimationFrame(frame);
    releaseMedia();
    document.removeEventListener('visibilitychange', schedule);
    mutations.disconnect(); resize.disconnect();
    removeEventListener('scroll', onScroll); removeEventListener('resize', schedule);
    reduced.removeEventListener('change', onMotion); mobile.removeEventListener('change', schedule);
  };
  bind();
})();
</script>`
