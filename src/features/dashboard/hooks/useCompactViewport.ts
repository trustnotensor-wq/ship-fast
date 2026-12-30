import { useEffect, useState } from 'react'

/** The dashboard's phone breakpoint (`dashboard.css`, Tailwind `md`). */
const NARROW_VIEWPORT_QUERY = '(max-width: 767px)'
/** A touch-first device, the only kind that offers a "desktop site" mode. */
const TOUCH_PRIMARY_QUERY = '(pointer: coarse)'
/** Physical screens narrower than this are phones, whatever the layout width. */
const PHONE_SCREEN_MAX_WIDTH = 767

/**
 * True for a phone, including a phone whose browser is in "desktop site"
 * mode. That mode lays the page out ~980 CSS px wide, so the width media query
 * alone reads it as a desktop — but the physical screen (`screen.width`) is
 * still a phone's, and every overlay then covers a tiny, zoomed-out site.
 * Phone-only overlay rules (no auto-opened composer, compact sheets) key on
 * this instead of the layout width.
 *
 * Always `false` on the server and the first client render, so hydration
 * matches; it settles in an effect.
 */
export function useCompactViewport(): boolean {
  const [isCompact, setIsCompact] = useState(false)

  useEffect(() => {
    const narrow = window.matchMedia(NARROW_VIEWPORT_QUERY)
    const touch = window.matchMedia(TOUCH_PRIMARY_QUERY)
    const update = () => {
      const phoneScreen =
        touch.matches &&
        Math.min(window.screen.width, window.screen.height) <=
          PHONE_SCREEN_MAX_WIDTH
      setIsCompact(narrow.matches || phoneScreen)
    }
    update()
    narrow.addEventListener('change', update)
    touch.addEventListener('change', update)
    window.addEventListener('resize', update)
    return () => {
      narrow.removeEventListener('change', update)
      touch.removeEventListener('change', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  return isCompact
}
