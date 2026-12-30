/**
 * Lenis-driven artifacts (the sitegen `sg-base` runtime) must not also carry
 * CSS scroll-behavior:smooth — every per-frame scrollTop write re-animates
 * and the page double-smooths into rubbery lag. `assemble()` bakes the
 * `html{scroll-behavior:auto!important}` override into new generations;
 * artifacts persisted before that fix (and any future path that drops it)
 * still need it applied at render.
 *
 * Gated on the sg-base marker so legacy engine artifacts that legitimately
 * use smooth scroll for anchor navigation keep it. No-ops when the artifact
 * already carries the override.
 */
export const injectScrollBehaviorGuard = (
  html: string,
  cspNonce?: string,
): string => {
  if (!html.includes('sg-base')) return html
  if (/scroll-behavior\s*:\s*auto\s*!important/i.test(html)) return html
  const nonce = cspNonce
    ? ` nonce="${cspNonce.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`
    : ''
  const style = `<style${nonce} data-ship-fast-scroll-guard>html{scroll-behavior:auto!important}</style>`
  return /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, `${style}</head>`)
    : style + html
}
