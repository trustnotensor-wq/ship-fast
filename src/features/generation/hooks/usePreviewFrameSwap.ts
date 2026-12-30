import { useState } from 'react'

export type PreviewFrameSwap = {
  /** Document currently on screen. Mounts immediately on first load. */
  activeUrl: string | null
  /** Newer document loading hidden behind the active one. */
  pendingUrl: string | null
  /** Make the pending document the visible one (no-op when none). */
  promote: () => void
}

type SwapState = { active: string | null; pending: string | null }

/**
 * Double-buffers the preview iframe `src`.
 *
 * Swapping `src` on the one iframe tears the visible document down: a blank
 * flash, then a fresh document scrolled to the top. Instead the first URL is
 * shown as-is; any later URL loads in a second, hidden frame while the old one
 * stays on screen, and `promote()` swaps once the caller has restored route +
 * scroll in the new document. A URL that changes again before promotion
 * replaces the pending one. A null URL clears both.
 */
export const usePreviewFrameSwap = (url: string | null): PreviewFrameSwap => {
  const [state, setState] = useState<SwapState>({ active: url, pending: null })

  // Adjust state during render when the input changes (no extra paint).
  let next = state
  if (url === null) {
    if (state.active !== null || state.pending !== null)
      next = { active: null, pending: null }
  } else if (state.active === null) {
    next = { active: url, pending: null }
  } else if (url === state.active) {
    if (state.pending !== null) next = { active: state.active, pending: null }
  } else if (url !== state.pending) {
    next = { active: state.active, pending: url }
  }
  if (next !== state) setState(next)

  const promote = () =>
    setState((current) =>
      current.pending === null
        ? current
        : { active: current.pending, pending: null },
    )

  return { activeUrl: next.active, pendingUrl: next.pending, promote }
}
