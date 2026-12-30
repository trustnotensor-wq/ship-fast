import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Rect = { x: number; y: number; w: number; h: number }

// Reply payload from the preview's injected bridge runtime (see
// IFRAME_INLINE_EDIT_RUNTIME in GeneratedModulePreview.tsx).
type MeasureResult = {
  path: string
  found: boolean
  ready: boolean
  rect: Rect | null
  radius: number | null
}

type Flight = {
  src: string
  path: string
  from: Rect
  departsAt: number
  fromRadiusPx: number
  toRadiusPx: number | null
  fromRotate: number
  startedAt: number
  landed: boolean
}

type FlyoutRequest =
  | {
      type: 'ship-fast-flyout-measure'
      req: number
      paths: string[]
      hide?: boolean
    }
  | { type: 'ship-fast-flyout-restore'; paths: string[] }

// Mirror of IntroMediaChips' introMediaZoom duration.
const CHIP_ZOOM_MS = 600
const CHIP_RADIUS_PX = 18

const pathnameOf = (src: string): string => {
  try {
    return new URL(src).pathname
  } catch {
    return src
  }
}

// cubic-bezier(0.45, 0, 0.15, 1): gentle take-off, long soft landing — the
// photos settle into their spots instead of stopping dead.
const cubicBezier = (x1: number, y1: number, x2: number, y2: number) => {
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return (t: number) => {
    let lo = 0
    let hi = 1
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < t) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}
const easeFlight = cubicBezier(0.45, 0, 0.15, 1)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// The real preview iframe is sandboxed WITHOUT allow-same-origin — an opaque
// origin, so contentDocument is off-limits and every question must go through
// postMessage to the bridge runtime injected into the preview document. Only
// documents carrying that runtime answer; anything else stays silent and the
// chips keep their normal exit.
// Only preview frames carry the bridge (GeneratedModulePreview tags them
// with data-inline-edit-bridge-id) — never message third-party frames
// (payments, analytics) every animation frame.
const broadcastFlyout = (message: FlyoutRequest) => {
  for (const iframe of Array.from(
    document.querySelectorAll<HTMLIFrameElement>(
      'iframe[data-inline-edit-bridge-id]',
    ),
  )) {
    try {
      iframe.contentWindow?.postMessage(message, '*')
    } catch {
      // detached frame — skip
    }
  }
}

// Inline preview surfaces (the deterministic fixture's shadow root) carry
// [data-flyout-root]: their images are measured, hidden and restored
// directly — no iframe bridge involved. Largest instance wins, like the
// bridge's findFlyoutImage.
const findInlineImage = (path: string): HTMLImageElement | null => {
  let best: HTMLImageElement | null = null
  let bestArea = 0
  for (const host of Array.from(
    document.querySelectorAll<HTMLElement>('[data-flyout-root]'),
  )) {
    const scope = host.shadowRoot ?? host
    for (const img of Array.from(scope.querySelectorAll('img'))) {
      const src = img.currentSrc || img.src
      if (!src || pathnameOf(src) !== path) continue
      const r = img.getBoundingClientRect()
      if (!best || r.width * r.height > bestArea) {
        best = img
        bestArea = r.width * r.height
      }
    }
  }
  return best
}

// The visible viewport of the surface holding each target — the clone is
// clipped to it so a tile partly below the fold keeps its real crop.
const inlineClipOf = (img: HTMLImageElement): Rect | null => {
  const host = (img.getRootNode() as ShadowRoot).host
  const el =
    host instanceof HTMLElement ? host : img.closest('[data-flyout-root]')
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
}

const measureInline = (path: string): MeasureResult | null => {
  const img = findInlineImage(path)
  if (!img) return null
  const r = img.getBoundingClientRect()
  const radius = parseFloat(getComputedStyle(img).borderRadius)
  // The tile clips the image with its own radius — prefer the larger.
  const parent = img.parentElement
  const parentRadius = parent
    ? parseFloat(getComputedStyle(parent).borderRadius)
    : NaN
  const best = Math.max(
    Number.isFinite(radius) ? radius : 0,
    Number.isFinite(parentRadius) ? parentRadius : 0,
  )
  return {
    path,
    found: true,
    ready: img.complete && r.width >= 2 && r.height >= 2,
    rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    radius: best,
  }
}

const setInlineHidden = (paths: string[], hidden: boolean) => {
  for (const path of paths) {
    const img = findInlineImage(path)
    if (img) img.style.visibility = hidden ? 'hidden' : ''
  }
}

// The polaroid tilt and the card's true size live on the chip's inner card,
// not the positioning wrapper that carries data-chip-src. The wrapper's
// bounding box is the rotated card's axis-aligned hull, so take its centre
// and the inner card's untransformed size instead.
const chipGeometry = (chip: HTMLElement): { rect: Rect; rotate: number } => {
  const card =
    chip.firstElementChild instanceof HTMLElement
      ? chip.firstElementChild
      : chip
  const hull = chip.getBoundingClientRect()
  const w = card.offsetWidth || hull.width
  const h = card.offsetHeight || hull.height
  const style = getComputedStyle(card)
  const m = new DOMMatrixReadOnly(style.transform)
  // The polaroid tilt is the individual CSS `rotate` property (Tailwind v4
  // rotate-*), which the transform matrix does not include.
  const tilt = style.rotate.endsWith('deg') ? parseFloat(style.rotate) : 0
  return {
    rect: {
      x: hull.x + hull.width / 2 - w / 2,
      y: hull.y + hull.height / 2 - h / 2,
      w,
      h,
    },
    rotate:
      (Math.atan2(m.b, m.a) * 180) / Math.PI +
      (Number.isFinite(tilt) ? tilt : 0),
  }
}

/**
 * When the grow starts (frame risen, site generated), a fixed-position clone
 * takes over each floating chip whose image the site committed. Clones hold
 * still until `departAfterMs` (grow + site fade-in), then fly over the fully
 * visible site — sliding, rescaling and untilting into the target <img>
 * rect, clipped to the site's visible viewport — and the real image is
 * unhidden the moment its clone lands. The clones vanish with the loader.
 *
 * Because the iframe is an opaque origin, measurement and hide/reveal of the
 * real image ride the preview's postMessage bridge. The clone layer is
 * portalled above the overlay so the reveal's z-drop never buries a photo
 * mid-flight. Chips whose image never appears keep the dock-into-center exit.
 */
export function IntroChipFlyouts({
  enabled,
  departAfterMs,
  flightMs,
}: {
  /** New flights may launch (the grow window is open). */
  enabled: boolean
  /** Clones hold still this long after `enabled` turns on, then depart. */
  departAfterMs: number
  flightMs: number
}) {
  const [flights, setFlights] = useState<Flight[]>([])
  const flightsRef = useRef<Flight[]>([])
  const cloneRefs = useRef(new Map<string, HTMLImageElement>())
  // Latest bridge knowledge per pathname: the raw status (found/ready/radius)
  // and the last measured screen rect. Replies refresh these between frames.
  const statusRef = useRef(new Map<string, MeasureResult>())
  const liveRectsRef = useRef(new Map<string, Rect>())
  const clipRectsRef = useRef(new Map<string, Rect>())
  const firstSeenRef = useRef(new Map<string, number>())
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled
  const timingRef = useRef({ departAfterMs, flightMs })
  timingRef.current = { departAfterMs, flightMs }
  const enabledAtRef = useRef<number | null>(null)
  useEffect(() => {
    enabledAtRef.current = enabled ? performance.now() : null
  }, [enabled])
  const reqRef = useRef(0)

  // Bridge inbox: convert each iframe-relative rect to screen coordinates at
  // reply time (iframe position included), so the flight loop reads a
  // ready-to-use live target.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; results?: unknown } | null
      if (
        !data ||
        data.type !== 'ship-fast-flyout-rects' ||
        !Array.isArray(data.results)
      )
        return
      const iframeEl = Array.from(document.querySelectorAll('iframe')).find(
        (f) => f.contentWindow === event.source,
      )
      if (!iframeEl) return
      const fr = iframeEl.getBoundingClientRect()
      const ox = fr.x + iframeEl.clientLeft
      const oy = fr.y + iframeEl.clientTop
      for (const r of data.results as MeasureResult[]) {
        if (!r || typeof r.path !== 'string') continue
        statusRef.current.set(r.path, r)
        clipRectsRef.current.set(r.path, {
          x: ox,
          y: oy,
          w: iframeEl.clientWidth,
          h: iframeEl.clientHeight,
        })
        if (r.found && r.ready && r.rect) {
          liveRectsRef.current.set(r.path, {
            x: ox + r.rect.x,
            y: oy + r.rect.y,
            w: r.rect.w,
            h: r.rect.h,
          })
        }
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // One rAF loop for the loader's lifetime: ask the bridge where every chip's
  // image sits, launch chips whose spot now exists, and steer every clone
  // toward its target's *current* rect (layout may still be settling).
  useEffect(() => {
    let raf = 0
    const frame = (now: number) => {
      const flying = new Set(flightsRef.current.map((f) => f.src))
      const chips = Array.from(
        document.querySelectorAll<HTMLElement>('[data-chip-src]'),
      ).filter(
        (chip) => chip.dataset.chipSrc && !flying.has(chip.dataset.chipSrc),
      )

      const paths = new Set(flightsRef.current.map((f) => f.path))
      for (const chip of chips)
        paths.add(pathnameOf(chip.dataset.chipSrc ?? ''))
      for (const path of paths) {
        const inline = measureInline(path)
        if (!inline) continue
        const img = findInlineImage(path)
        const clip = img ? inlineClipOf(img) : null
        if (clip) clipRectsRef.current.set(path, clip)
        statusRef.current.set(path, inline)
        if (inline.ready && inline.rect)
          liveRectsRef.current.set(path, inline.rect)
      }
      if (paths.size > 0) {
        broadcastFlyout({
          type: 'ship-fast-flyout-measure',
          req: ++reqRef.current,
          paths: [...paths],
        })
      }

      // Chips are timed from the moment they appear, not from the grow.
      for (const chip of chips) {
        const src = chip.dataset.chipSrc ?? ''
        if (!firstSeenRef.current.has(src)) firstSeenRef.current.set(src, now)
      }
      const enabledAt = enabledAtRef.current
      if (enabledRef.current && enabledAt !== null) {
        const departsAt = enabledAt + timingRef.current.departAfterMs
        const launched: Flight[] = []
        for (const chip of chips) {
          const src = chip.dataset.chipSrc ?? ''
          const delay = Number(chip.dataset.chipDelay ?? 0)
          // A chip that has not finished popping in never takes off.
          const settled =
            now - (firstSeenRef.current.get(src) ?? now) >= delay + CHIP_ZOOM_MS
          const path = pathnameOf(src)
          const status = statusRef.current.get(path)
          if (!settled || !status?.found || !status.ready) continue
          if (!liveRectsRef.current.has(path)) continue
          const { rect, rotate } = chipGeometry(chip)
          if (rect.w < 2 || rect.h < 2) continue
          launched.push({
            src,
            path,
            from: rect,
            departsAt,
            fromRadiusPx: CHIP_RADIUS_PX,
            // A real 0px radius must survive — a square target still squares
            // the clone off; only an unparseable value falls back to null.
            toRadiusPx:
              typeof status.radius === 'number' ? status.radius : null,
            fromRotate: rotate,
            startedAt: now,
            landed: false,
          })
          // The clone takes over — never show the photo twice.
          chip.style.transition = 'none'
          chip.style.opacity = '0'
        }
        if (launched.length > 0) {
          setInlineHidden(
            launched.map((f) => f.path),
            true,
          )
          broadcastFlyout({
            type: 'ship-fast-flyout-measure',
            req: ++reqRef.current,
            paths: launched.map((f) => f.path),
            hide: true,
          })
          flightsRef.current = [...flightsRef.current, ...launched]
          setFlights(flightsRef.current)
        }
      }

      for (const f of flightsRef.current) {
        const el = cloneRefs.current.get(f.src)
        const to = liveRectsRef.current.get(f.path)
        if (!el || !to) continue
        const p = easeFlight(
          Math.min(
            1,
            Math.max(0, now - f.departsAt) / timingRef.current.flightMs,
          ),
        )
        el.style.left = `${lerp(f.from.x, to.x, p)}px`
        el.style.top = `${lerp(f.from.y, to.y, p)}px`
        el.style.width = `${lerp(f.from.w, to.w, p)}px`
        el.style.height = `${lerp(f.from.h, to.h, p)}px`
        el.style.transform = `rotate(${lerp(f.fromRotate, 0, p)}deg)`
        el.style.borderRadius = `${lerp(
          f.fromRadiusPx,
          f.toRadiusPx ?? f.fromRadiusPx,
          p,
        )}px`
        el.style.boxShadow = `0 0 18px rgba(32,226,255,${0.12 * (1 - p)})`
        // Landed: the site is already faded in, so the real image takes over
        // underneath the clone at the exact same rect — no visible swap.
        if (p >= 1 && !f.landed) {
          f.landed = true
          setInlineHidden([f.path], false)
          broadcastFlyout({ type: 'ship-fast-flyout-restore', paths: [f.path] })
        }
        // Fade the viewport crop in with the landing: free-floating at
        // take-off, cropped exactly like the real tile on arrival.
        const clip = clipRectsRef.current.get(f.path)
        if (clip) {
          const x = lerp(f.from.x, to.x, p)
          const y = lerp(f.from.y, to.y, p)
          const w = lerp(f.from.w, to.w, p)
          const h = lerp(f.from.h, to.h, p)
          const top = Math.max(0, clip.y - y) * p
          const left = Math.max(0, clip.x - x) * p
          const bottom = Math.max(0, y + h - (clip.y + clip.h)) * p
          const right = Math.max(0, x + w - (clip.x + clip.w)) * p
          el.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px)`
        }
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  // Unmount safety (loader removed mid-flight) — never leave a committed
  // image hidden in the real page.
  useEffect(
    () => () => {
      if (flightsRef.current.length === 0) return
      setInlineHidden(
        flightsRef.current.map((f) => f.path),
        false,
      )
      broadcastFlyout({
        type: 'ship-fast-flyout-restore',
        paths: flightsRef.current.map((f) => f.path),
      })
    },
    [],
  )

  if (flights.length === 0 || typeof document === 'undefined') return null
  return createPortal(
    <div
      className="pointer-events-none fixed inset-0 z-[210]"
      aria-hidden="true"
    >
      {flights.map((f) => (
        <img
          key={f.src}
          data-flyout
          ref={(el) => {
            if (el) cloneRefs.current.set(f.src, el)
            else cloneRefs.current.delete(f.src)
          }}
          src={f.src}
          alt=""
          className="absolute object-cover"
          style={{
            left: f.from.x,
            top: f.from.y,
            width: f.from.w,
            height: f.from.h,
            borderRadius: f.fromRadiusPx,
            transform: `rotate(${f.fromRotate}deg)`,
            boxShadow: '0 0 18px rgba(32,226,255,0.12)',
          }}
        />
      ))}
    </div>,
    document.body,
  )
}
