import { useLayoutEffect, type RefObject } from 'react'

import { buildDeterministicSiteHtml } from '@/shared/deterministic-fixture'

export type DeterministicGenerationPacing = {
  firstTileMs: number
  tileStaggerMs: number
}

// The fixture is a full document; inside a shadow root `html`/`body` match
// nothing, so its root rules move onto the host and a scrolling wrapper.
const toShadowCss = (css: string) =>
  css
    .replace(/(^|\n)\s*html\s*\{/g, '$1:host {')
    .replace(/(^|\n)\s*body\s*\{/g, '$1.site {')

/**
 * Mounts the deterministic fixture into a shadow root on `hostRef` — inline,
 * not in the sandboxed preview iframe, so the intro chip flyouts measure the
 * committed tiles directly (no postMessage bridge, no /api/preview-doc
 * upload, no frame lifecycle). With `pacing`, tiles start uncommitted and are
 * committed one by one, simulating a streaming generation. `onReady` fires
 * once every image has loaded.
 */
export const useDeterministicSiteMount = (
  hostRef: RefObject<HTMLDivElement | null>,
  pacing: DeterministicGenerationPacing | null,
  onReady: () => void,
) => {
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    const doc = new DOMParser().parseFromString(
      buildDeterministicSiteHtml(Boolean(pacing)),
      'text/html',
    )
    const css = Array.from(doc.querySelectorAll('style'))
      .map((style) => style.textContent ?? '')
      .join('\n')
    root.innerHTML = `<style>${toShadowCss(css)}
:host { display: block; height: 100%; }
.site { height: 100%; overflow-y: auto; }</style><div class="site">${doc.body.innerHTML}</div>`

    const timers = pacing
      ? Array.from(root.querySelectorAll('.tile[data-pending]')).map(
          (tile, index) =>
            window.setTimeout(
              () => tile.removeAttribute('data-pending'),
              pacing.firstTileMs + index * pacing.tileStaggerMs,
            ),
        )
      : []

    let cancelled = false
    const images = Array.from(root.querySelectorAll('img'))
    void Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true })
              img.addEventListener('error', () => resolve(), { once: true })
            }),
      ),
    ).then(() => {
      if (!cancelled) onReady()
    })

    return () => {
      cancelled = true
      for (const t of timers) window.clearTimeout(t)
    }
    // Mount once per pacing mode — re-running would rebuild the site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pacing])
}
