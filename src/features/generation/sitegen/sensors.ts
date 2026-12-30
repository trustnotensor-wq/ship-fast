// sensors — raw runtime FACTS only, no judgment. Jev scores and confirms.
// These functions are serialized into the page via p.evaluate; they measure
// behavior (input echo, button targets, scroll visibility, overflow, mobile
// geometry) rather than inferring it from source.

declare const window: any
declare const document: any
declare const getComputedStyle: any
declare const MutationObserver: any
declare const Event: any
declare const innerHeight: number
declare const innerWidth: number
declare const scrollY: number

export const pageProbe = async (_scrollyReq: boolean): Promise<string[]> => {
  const f: string[] = []
  let structuralMut = 0
  window.__structuralMut = () => structuralMut
  new MutationObserver((muts: any[]) => {
    for (const m of muts)
      if (
        m.type === 'childList' ||
        (m.type === 'attributes' && m.attributeName === 'class')
      )
        structuralMut++
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  })
  // inputs: type → clear → does DOM respond
  for (const el of document.querySelectorAll(
    'input[type=text], input[type=search], input:not([type])',
  )) {
    if (!el.offsetParent) continue
    const before = document.body.innerHTML
    el.focus()
    el.value = 'zxqtest'
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 500))
    if (document.activeElement !== el)
      f.push(`sensor: input #${el.id || '?'} lost focus after input event`)
    if (document.body.innerHTML === before)
      f.push(
        `sensor: typing in input #${el.id || el.name || '?'} changed nothing in DOM`,
      )
    el.value = ''
    el.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 500))
    if (document.body.innerHTML.length < before.length * 0.6)
      f.push(`sensor: clearing input #${el.id || '?'} did not restore the view`)
  }
  // buttons: index targets — driver clicks with a real pointer (coords go stale)
  const allBtns = [...document.querySelectorAll('button')]
  for (const el of [
    ...document.querySelectorAll(
      'button:not(.active):not(.on):not([aria-pressed=true]):not(:disabled)',
    ),
  ]
    .filter((e: any) => e.offsetParent)
    .slice(0, 6)) {
    window.__btnTargets = window.__btnTargets || []
    window.__btnTargets.push({
      i: allBtns.indexOf(el),
      text: (el.textContent || '').trim().slice(0, 30),
    })
  }
  // scroll-depth facts: visible leaf count per depth
  const docH = document.documentElement.scrollHeight
  if (docH <= innerHeight + 50)
    f.push(
      `sensor: document does not scroll (scrollHeight ${docH} ≈ viewport ${innerHeight}) — likely a fixed-height overflow container wrapping the page`,
    )
  for (const frac of [0.2, 0.4, 0.6, 0.8, 0.95]) {
    window.scrollTo(0, Math.round((docH - innerHeight) * frac))
    await new Promise((r) => setTimeout(r, 800))
    let vis = 0
    for (const el of document.querySelectorAll('body *')) {
      if (el.querySelectorAll('*').length) continue
      const cs = getComputedStyle(el)
      if (cs.position === 'fixed' || cs.position === 'sticky') continue // chrome doesn't count
      const r = el.getBoundingClientRect()
      if (
        r.top >= 0 &&
        r.top < innerHeight &&
        el.textContent?.trim() &&
        +cs.opacity > 0.05 &&
        cs.visibility !== 'hidden'
      )
        vis++
    }
    if (vis < 3)
      f.push(
        `sensor: only ${vis} visible content elements at ${Math.round(frac * 100)}% scroll depth — likely blank chapter/reveal never fired`,
      )
  }
  // stacked-chapter fault: >1 absolutely/fixed-positioned full-screen sibling
  // text blocks visible at once = missing opacity gate, regardless of class names
  for (const frac of [0.3, 0.6]) {
    window.scrollTo(0, Math.round((docH - innerHeight) * frac))
    await new Promise((r) => setTimeout(r, 700))
    const blocks = [...document.querySelectorAll('body *')].filter((e: any) => {
      const cs = getComputedStyle(e)
      if (cs.position !== 'absolute' && cs.position !== 'fixed') return false
      const r = e.getBoundingClientRect()
      return (
        r.width > innerWidth * 0.5 &&
        r.height > innerHeight * 0.4 &&
        +cs.opacity > 0.4 &&
        cs.visibility !== 'hidden' &&
        (e.textContent || '').trim().length > 60
      )
    })
    const texts = blocks.map((b) => (b.textContent || '').slice(0, 40))
    if (new Set(texts.map((t) => t.slice(0, 15))).size > 1 && blocks.length > 1)
      f.push(
        `sensor: ${blocks.length} full-screen content blocks visible simultaneously at ${Math.round(frac * 100)}% scroll — stacked chapters, opacity gate missing`,
      )
  }
  window.scrollTo(0, 0)
  // overflow fact: elements whose right edge exceeds the viewport
  const over = [...document.querySelectorAll('body *')]
    .filter((e: any) => {
      const r = e.getBoundingClientRect()
      return (
        r.right > innerWidth + 8 &&
        r.left >= 0 &&
        r.width < innerWidth * 3 &&
        (e.textContent || '').trim()
      )
    })
    .slice(0, 3)
    .map((e: any) => {
      const t = getComputedStyle(e).transform
      const parked =
        t !== 'none'
          ? ' (transformed — may be parked off-canvas intentionally)'
          : ''
      return `${e.tagName}.${String(e.className).slice(0, 40)} right=${Math.round(e.getBoundingClientRect().right)}${parked}`
    })
  if (over.length)
    f.push(
      `sensor: elements extend past ${innerWidth}px viewport right edge: ${over.join(' | ')}`,
    )
  // sparse grid: a uniform game-board grid that's mostly empty at load —
  // chess/checkers-class boards start populated; <40% filled = broken seed
  for (const el of document.querySelectorAll('div,section,main')) {
    const kids = [...el.children]
    if (kids.length < 25 || kids.length > 144) continue
    const cls = kids.map((k) => k.className?.toString().split(' ')[0] || '')
    if (new Set(cls).size > 4) continue // uniform cells only
    const filled = kids.filter(
      (k) => (k.textContent || '').trim() || k.querySelector('span,svg,img'),
    ).length
    if (filled / kids.length < 0.4) {
      f.push(
        `sensor: uniform ${kids.length}-cell grid only ${filled} populated at load — game seed is incomplete; FIX: find the board/state initialization (array literals or per-row seed calls) and complete it — every starting piece must be placed, e.g. a chess start has all 16 pieces per side not a few`,
      )
      break
    }
  }
  // invisible glyphs: text-colored content matching its cell background —
  // game pieces painted in the same color as half the squares read as absent
  {
    const cells = [...document.querySelectorAll('div > div')].filter(
      (d) =>
        (d.textContent || '').trim().length === 1 &&
        /\p{So}|\p{Sm}/u.test(d.textContent || ''),
    )
    const invisible = cells.filter((c) => {
      const t = getComputedStyle(c),
        p = getComputedStyle(c.parentElement as Element)
      const eq = t.color === p.backgroundColor
      const shadow = t.textShadow !== 'none'
      return eq && !shadow
    })
    if (invisible.length >= 3)
      f.push(
        `sensor: ${invisible.length} glyph cells share their parent's background color — pieces invisible on half the board; FIX: give each side's pieces a color that contrasts BOTH square colors, or add a text-shadow outline`,
      )
  }
  // dead-id refs: JS calls getElementById/$('x') for ids that don't exist in markup
  {
    const srcs = [...document.querySelectorAll('script')]
      .map((s) => s.textContent || '')
      .join('\n')
    const referenced = new Set<string>()
    for (const m of srcs.matchAll(
      /getElementById\(['"]([\w-]+)['"]\)|\$\(['"]([\w-]+)['"]\)/g,
    ))
      referenced.add(m[1] || m[2])
    const missing = [...referenced].filter((id) => !document.getElementById(id))
    if (missing.length)
      f.push(
        `sensor: JS references ${missing.length} missing element id(s): ${missing.slice(0, 6).join(', ')}`,
      )
  }
  // media: every <audio>/<video> must have a loadable source
  for (const m of document.querySelectorAll('audio,video')) {
    const src =
      (m as any).currentSrc ||
      m.querySelector('source')?.src ||
      m.getAttribute('src')
    if (!src) {
      f.push(`sensor: ${m.tagName.toLowerCase()} has no source`)
      continue
    }
    const st = await new Promise((r) => {
      const t = setTimeout(() => r('timeout'), 6000)
      m.addEventListener(
        'canplay',
        () => {
          clearTimeout(t)
          r('ok')
        },
        { once: true },
      )
      m.addEventListener(
        'error',
        () => {
          clearTimeout(t)
          r('error')
        },
        { once: true },
      )
      if ((m as any).readyState >= 3) {
        clearTimeout(t)
        r('ok')
      }
      ;(m as any).load?.()
    })
    if (st !== 'ok')
      f.push(
        `sensor: ${m.tagName.toLowerCase()} src never reached canplay (${st}) — ${String(src).slice(0, 60)}`,
      )
  }
  return f
}

// driver-side helpers used between probe steps
export const btnTargets = (): { i: number; text: string }[] =>
  window.__btnTargets || []

export const btnPoint = (idx: number): { x: number; y: number } | null => {
  const el = document.querySelectorAll('button')[idx]
  if (!el || !el.offsetParent) return null
  el.scrollIntoView({ block: 'center', behavior: 'instant' })
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

export const domSnapshot = (): string => {
  try {
    return (
      document.body.innerHTML +
      '|' +
      document.activeElement?.tagName +
      '|' +
      scrollY +
      '|' +
      (window.__structuralMut?.() || 0)
    )
  } catch {
    return ''
  }
}

export const findOverlay = () => {
  const els = [
    ...document.querySelectorAll(
      'dialog[open], [role=dialog], [class*=modal], [class*=dialog], [class*=overlay], [class*=drawer]',
    ),
  ]
  const vis = els.find((e: any) => {
    const r = e.getBoundingClientRect(),
      cs = getComputedStyle(e)
    return (
      r.width > 100 &&
      r.height > 80 &&
      cs.visibility !== 'hidden' &&
      +cs.opacity > 0.2 &&
      e.offsetParent !== null
    )
  })
  if (!vis) return null
  const close = [...vis.querySelectorAll('button, [role=button]')].find(
    (b: any) =>
      /close|cancel|×|✕|✖|dismiss/i.test(b.textContent || '') ||
      /close|x\b/i.test(String(b.className)),
  )
  const confirm = [...vis.querySelectorAll('button')].find((b: any) =>
    /save|add|confirm|submit|create|log|done|ok/i.test(b.textContent || ''),
  )
  const ctr = (b: any) => {
    if (!b) return null
    const r = b.getBoundingClientRect()
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      text: (b.textContent || '').trim().slice(0, 30),
    }
  }
  return { close: ctr(close), confirm: ctr(confirm) }
}

export const overlayOpen = (): boolean =>
  !!document.querySelector(
    'dialog[open], [role=dialog]:not([hidden]), [class*=modal].active, [class*=overlay].active, [class*=dialog].active',
  )

export const resetOverlays = (): void => {
  document
    .querySelectorAll(
      '[class*=overlay].active, [class*=drawer].active, [class*=modal].active, [class*=open]',
    )
    .forEach((e: any) => e.classList.remove('active', 'open'))
}

export const bodyHTML = (): string => document.body.innerHTML

export const mobileProbe = (): string[] => {
  const facts: string[] = []
  facts.push(
    `mobile sensor: scrollWidth ${document.documentElement.scrollWidth}px vs viewport 375px`,
  )
  let minTap = 9999
  for (const el of document.querySelectorAll(
    'button, a, input, select, [role=button]',
  )) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && r.top >= 0 && r.top < innerHeight * 3)
      minTap = Math.min(minTap, r.height)
  }
  let minFont = 9999,
    foldLeaves = 0
  for (const el of document.querySelectorAll('p, li, td, label, span')) {
    const t = (el.textContent || '').trim()
    if (t.length < 30 || el.children.length) continue
    const fs = +getComputedStyle(el).fontSize.replace('px', '')
    if (fs > 0) minFont = Math.min(minFont, fs)
  }
  for (const el of document.querySelectorAll('body *')) {
    if (el.querySelectorAll('*').length) continue
    const r = el.getBoundingClientRect()
    if (
      r.top >= 0 &&
      r.top < innerHeight &&
      el.textContent?.trim() &&
      +getComputedStyle(el).opacity > 0.05 &&
      getComputedStyle(el).visibility !== 'hidden'
    )
      foldLeaves++
  }
  facts.push(
    `mobile sensor: smallest tap target ${Math.round(minTap === 9999 ? 0 : minTap)}px; smallest body font ${Math.round(minFont === 9999 ? 0 : minFont)}px; visible elements above fold ${foldLeaves}`,
  )
  return facts
}
