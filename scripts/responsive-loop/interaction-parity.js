/**
 * A third axis: can the page still be operated by a finger?
 *
 * Geometry checks ask whether things are laid out; content parity asks whether
 * anything was lost. Neither asks whether a control can be hit. A 20x14px
 * button has flawless gaps, no overlap and a sensible width — and cannot be
 * tapped. Different premise, different blind spot.
 *
 * 44px is the long-standing platform minimum for a touch target (iOS HIG,
 * WCAG 2.5.5 uses 44 CSS px), so it is a published threshold rather than one
 * invented here.
 */
;(() => {
  const MIN_TAP_PX = 44
  const out = []
  const seen = new Set()
  document
    .querySelectorAll(
      'a[href], button, input, select, textarea, [role="button"], [onclick]',
    )
    .forEach((el) => {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') return
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return
      // Inputs are commonly wide and short by design; judge the smaller side
      // against the minimum only for things meant to be pressed.
      const pressable =
        el.tagName === 'BUTTON' ||
        el.tagName === 'A' ||
        el.getAttribute('role') === 'button'
      if (!pressable) return
      const label = (el.textContent || el.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 28)
      const key = `${label}|${Math.round(r.width)}x${Math.round(r.height)}`
      if (seen.has(key)) return
      seen.add(key)
      if (r.height < MIN_TAP_PX && r.width < MIN_TAP_PX) {
        out.push(
          `${Math.round(r.width)}x${Math.round(r.height)}px control ${JSON.stringify(label || '(unlabelled)')} is below the ${MIN_TAP_PX}px touch minimum on both axes`,
        )
      }
    })
  return out.slice(0, 8)
})()
