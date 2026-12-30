/**
 * Where the reel's scroll capture stops.
 *
 * Generated sites end with a stock-photo credit strip ("Photo by … on
 * Pexels", appended by generation-runner as
 * `<aside data-stock-media-attribution>`). The attribution must stay on the
 * site itself, but the last second of a reel scrolling onto a grey 12px
 * credit strip reads as a broken ending. The capture therefore ends with the
 * viewport's bottom edge just above the strip.
 *
 * No I/O — unit-tested in Node; the probe string runs in the page via CDP.
 */

/** Gap kept between the viewport bottom and the credit strip, in CSS px. */
export const CREDIT_MARGIN_PX = 16

/**
 * In-page probe → document-y (px) of the top of the stock-photo credit strip,
 * or null when the page has none. Prefers the marked `<aside>`; older pages
 * (no marker) fall back to the first "… on Pexels/Unsplash" text in the
 * bottom half of the document, so a mid-page caption never truncates the tour.
 */
export const CREDIT_TOP_PROBE = `(() => {
  const marked = document.querySelector('[data-stock-media-attribution]');
  if (marked) {
    const r = marked.getBoundingClientRect();
    if (r.height > 0) return Math.round(r.top + scrollY);
  }
  const half = document.documentElement.scrollHeight / 2;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let top = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!/\\bon\\s+(Pexels|Unsplash)\\b/i.test(n.textContent || '')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.height === 0) continue;
    const y = r.top + scrollY;
    if (y >= half && (top === null || y < top)) top = y;
  }
  // Text top, not the strip's box: its ~10px padding is inside CREDIT_MARGIN_PX.
  return top === null ? null : Math.round(top);
})()`

/**
 * Last scroll position for the capture: the bottom of the page, or — when a
 * credit strip exists — the position whose viewport ends CREDIT_MARGIN_PX
 * above it. Never negative, never past the real end.
 */
export const captureScrollEnd = (
  scrollHeight: number,
  viewportHeight: number,
  creditTop: number | null | undefined,
): number => {
  const pageEnd = Math.max(0, scrollHeight - viewportHeight)
  if (creditTop == null || !Number.isFinite(creditTop)) return pageEnd
  return Math.max(
    0,
    Math.min(
      pageEnd,
      Math.round(creditTop - CREDIT_MARGIN_PX - viewportHeight),
    ),
  )
}
