/**
 * An independent check: does the phone lose content the desktop shows?
 *
 * Every other signal in this gate is geometric — gaps, overlaps, widths — so
 * they share a blind spot. A section that is simply gone below the breakpoint
 * produces perfect geometry and reads as clean. This compares the reachable
 * text of the two renders instead, so it fails on a different axis and can
 * surface false negatives the geometric checks cannot see.
 *
 * Returns the set of visible text fragments; the caller diffs two viewports.
 */
;(() => {
  const visible = (el) => {
    const s = getComputedStyle(el)
    if (
      s.display === 'none' ||
      s.visibility === 'hidden' ||
      Number(s.opacity) === 0
    )
      return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const out = new Set()
  document.querySelectorAll('body *').forEach((el) => {
    const own = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.replace(/\s+/g, ' ').trim())
      .join(' ')
      .trim()
    if (own.length < 4) return
    // Reachable counts as visible, or inside something that scrolls to it.
    let node = el,
      reachable = visible(el)
    while (!reachable && node && node !== document.body) {
      const s = getComputedStyle(node)
      if (
        s.overflowX === 'auto' ||
        s.overflowX === 'scroll' ||
        s.overflowY === 'auto' ||
        s.overflowY === 'scroll'
      ) {
        reachable = true
        break
      }
      node = node.parentElement
    }
    if (reachable) out.add(own.slice(0, 60))
  })
  return [...out]
})()
