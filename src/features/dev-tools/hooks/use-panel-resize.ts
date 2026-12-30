import { useCallback, useEffect, useRef, useState } from 'react'

const MIN_HEIGHT = 120
const MAX_HEIGHT_FRACTION = 0.92

type StoredHeight = number | 'full'

function loadStoredHeight(key: string): StoredHeight | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'full') return 'full'
    const n = Number(raw)
    if (Number.isFinite(n) && n >= MIN_HEIGHT) return n
  } catch {
    // ignore
  }
  return null
}

function saveStoredHeight(key: string, value: StoredHeight) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // ignore
  }
}

/**
 * Vertical resize hook for bottom-anchored floating panels.
 *
 * Returns:
 * - `height`: CSS height string (e.g. "420px" or "100vh")
 * - `isFull`: whether the panel is maximized
 * - `onResizeStart`: attach to the drag handle's onMouseDown
 * - `toggleFull`: toggle between full-height and last manual height
 */
export function usePanelResize(
  storageKey: string,
  defaultHeight = 420,
): {
  height: string
  isFull: boolean
  onResizeStart: (e: React.MouseEvent) => void
  toggleFull: () => void
} {
  const [stored, setStored] = useState<StoredHeight>(() => {
    if (typeof window === 'undefined') return defaultHeight
    return loadStoredHeight(storageKey) ?? defaultHeight
  })
  const dragState = useRef<{
    startY: number
    startHeight: number
  } | null>(null)

  const isFull = stored === 'full'

  const height = isFull
    ? `${Math.round(MAX_HEIGHT_FRACTION * 100)}vh`
    : `${stored}px`

  const onResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const currentPx =
        typeof stored === 'number'
          ? stored
          : Math.round(window.innerHeight * MAX_HEIGHT_FRACTION)
      dragState.current = { startY: e.clientY, startHeight: currentPx }
    },
    [stored],
  )

  useEffect(() => {
    if (!dragState.current) return

    const onMove = (e: MouseEvent) => {
      const ds = dragState.current
      if (!ds) return
      // Panel is bottom-anchored: dragging UP increases height
      const delta = ds.startY - e.clientY
      const next = Math.max(
        MIN_HEIGHT,
        Math.min(
          Math.round(window.innerHeight * MAX_HEIGHT_FRACTION),
          ds.startHeight + delta,
        ),
      )
      setStored(next)
    }

    const onUp = () => {
      if (dragState.current) {
        const ds = dragState.current
        const currentPx =
          typeof stored === 'number'
            ? stored
            : Math.round(window.innerHeight * MAX_HEIGHT_FRACTION)
        const delta = ds.startY - 0 // not used here
        void delta
        void currentPx
        saveStoredHeight(storageKey, stored)
      }
      dragState.current = null
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [storageKey, stored])

  // Persist on stored change
  useEffect(() => {
    saveStoredHeight(storageKey, stored)
  }, [storageKey, stored])

  const toggleFull = useCallback(() => {
    setStored((prev) => (prev === 'full' ? defaultHeight : 'full'))
  }, [defaultHeight])

  return { height, isFull, onResizeStart, toggleFull }
}
