/**
 * Layout facts, measured in a real browser. No failure taxonomy lives here —
 * this reports geometry, and every defect class the model can invent shows up
 * as the same three numbers. Nothing is enumerated, so nothing is hardcoded.
 */
;(() => {
  const de = document.documentElement
  const vw = de.clientWidth
  const describe = (el) => {
    const c = String(el.className || '').trim()
    return `<${el.tagName.toLowerCase()}${c ? ` class="${c.slice(0, 80)}"` : ''}>`
  }
  const own = (el) =>
    [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join(' ')
      .trim()

  // Text cut off by an ancestor that clips without scrolling is unreachable —
  // no page overflow, no crushed-line signature, and previously invisible to
  // this gate. That is how a nav rendered "DASHBOA" and reported clean.
  // A genuinely scrollable ancestor makes narrow content reachable — but only
  // when that content is also properly separated. Exempting everything in a
  // scroller previously cleared a table whose columns touched; requiring both
  // signals distinguishes a scrollable table that reads fine from one that
  // does not.
  const inScroller = (el) => {
    let n = el.parentElement
    while (n && n !== document.body) {
      const ox = getComputedStyle(n).overflowX
      if (
        (ox === 'auto' || ox === 'scroll') &&
        n.scrollWidth > n.clientWidth + 2
      )
        return true
      n = n.parentElement
    }
    return false
  }

  const clippedBy = (el) => {
    const r = el.getBoundingClientRect()
    let n = el.parentElement
    while (n && n !== document.body) {
      const cs = getComputedStyle(n)
      if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
        const nr = n.getBoundingClientRect()
        if (r.right > nr.right + 1 || r.left < nr.left - 1) return n
      }
      n = n.parentElement
    }
    return null
  }

  // Where the text actually is. Every threshold in this gate is about what a
  // reader sees, and an element's box is padding plus content — three separate
  // defects here came from confusing the two, so the distinction is made once
  // and used everywhere below.
  const inkRect = (el, fallback) => {
    const range = document.createRange()
    let found = null
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue
      range.selectNodeContents(node)
      const rect = range.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue
      found = found
        ? {
            left: Math.min(found.left, rect.left),
            right: Math.max(found.right, rect.right),
            top: Math.min(found.top, rect.top),
            bottom: Math.max(found.bottom, rect.bottom),
          }
        : {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          }
    }
    if (!found) return fallback
    return {
      ...found,
      width: found.right - found.left,
      height: found.bottom - found.top,
    }
  }

  const findings = []
  const narrow = []
  const flush = new Set()
  if (de.scrollWidth > vw) {
    findings.push(
      `the page is ${de.scrollWidth - vw}px wider than the ${vw}px screen and scrolls sideways`,
    )
  }
  const boxes = []
  document.querySelectorAll('body *').forEach((el) => {
    const text = own(el)
    const r = el.getBoundingClientRect()
    if (r.width < 3 || r.height < 3) return
    if (text.length >= 2) boxes.push({ el, r, ink: inkRect(el, r), text })
    if (text.length < 12) return
    // Line count from the ink, not the padded box. An element with 16px of
    // vertical padding reads as three lines while holding one — the same
    // container-vs-content error that made "Weekly Goal" look flush.
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 16
    const textRange = document.createRange()
    textRange.selectNodeContents(el)
    const inkHeight = textRange.getBoundingClientRect().height || r.height
    const lines = Math.round(inkHeight / lh)
    const clipper = clippedBy(el)
    if (clipper) {
      findings.push(
        `${describe(el)} is cut off by ${describe(clipper)} — ${JSON.stringify(text.slice(0, 32))} runs past the edge and cannot be reached`,
      )
    }
    const inkW = inkRect(el, r).width
    if (inkW < 130 && lines >= 3 && lines > text.split(/\s+/).length / 2) {
      narrow.push({ el, r, text, lines })
    }
  })
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      if (
        Math.min(a.ink.right, b.ink.right) - Math.max(a.ink.left, b.ink.left) >
          2 &&
        Math.min(a.ink.bottom, b.ink.bottom) - Math.max(a.ink.top, b.ink.top) >
          2
      )
        findings.push(
          `${describe(a.el)} and ${describe(b.el)} overlap on screen — ${JSON.stringify(a.text.slice(0, 24))} is drawn on top of ${JSON.stringify(b.text.slice(0, 24))}`,
        )
    }
  // Adjacent text with no separation. Two cells can sit flush against each
  // other without overlapping and without either being narrow, so neither the
  // overlap nor the crushed-line signal sees it — that is how a table read
  // "Revenu Fiscal (N-1)Liquide" while the gate reported clean.
  const MIN_GAP_PX = 4
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j]
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      // Not restricted to siblings: a logo in one container running into the
      // first nav item in another reads exactly as badly as two table cells
      // touching, and the same-parent restriction made it invisible.
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const sameRow =
        Math.min(a.ink.bottom, b.ink.bottom) - Math.max(a.ink.top, b.ink.top) >
        4
      if (!sameRow) continue
      // Measure between the inked text, not the containers. Padding was a
      // first approximation and still got it wrong: short left-aligned text in
      // a wide cell ends long before the cell does, so "Weekly Goal" and
      // "12 Tasks" read as a 2px gap while rendering half a column apart.
      // A Range over the element's own text nodes gives the real extent.
      const [left, right] = a.ink.left < b.ink.left ? [a, b] : [b, a]
      const gap = right.ink.left - left.ink.right
      if (gap >= 0 && gap < MIN_GAP_PX)
        (flush.add(left.el),
          flush.add(right.el),
          findings.push(
            `${describe(left.el)} and ${describe(right.el)} sit flush with a ${Math.round(gap)}px gap — ${JSON.stringify(left.text.slice(0, 20))} runs straight into ${JSON.stringify(right.text.slice(0, 20))}`,
          ))
    }

  // Narrow text is a defect unless it is both reachable by scrolling and
  // properly separated from its neighbours.
  narrow.forEach(({ el, r, text, lines }) => {
    if (inScroller(el) && !flush.has(el)) return
    findings.push(
      `${describe(el)} is only ${Math.round(inkRect(el, r).width)}px wide, so ${JSON.stringify(text.slice(0, 42))} breaks across ${lines} lines at one or two words each`,
    )
  })

  // Any destination lost, not only all of them. A nav that keeps four links
  // and drops three reads as fine to every geometric check — the survivors
  // have good gaps and sensible widths — while a third of the site became
  // unreachable. Found by comparing reachable text against the desktop render.
  document.querySelectorAll('nav,header').forEach((host) => {
    const links = [...host.querySelectorAll('a,button')]
    if (!links.length) return
    const lost = links.filter((l) => {
      const cs = getComputedStyle(l)
      return (
        l.getBoundingClientRect().width === 0 ||
        cs.display === 'none' ||
        cs.visibility === 'hidden'
      )
    })
    if (!lost.length) return
    const names = lost
      .map((l) => (l.textContent || '').trim())
      .filter(Boolean)
      .slice(0, 4)
    findings.push(
      `${lost.length} of ${links.length} destinations in ${describe(host)} cannot be reached at this width${names.length ? ` — ${names.map((n) => JSON.stringify(n)).join(', ')}` : ''}`,
    )
  })
  const unique = [...new Set(findings)]
  return {
    viewport: vw,
    clean: unique.length === 0,
    findings: unique.slice(0, 12),
  }
})()
