/**
 * View Transitions API helper — wraps a DOM-mutating callback in
 * `document.startViewTransition()` when the browser supports it, so
 * route changes cross-fade / morph smoothly instead of jumping.
 *
 * Falls back to executing the callback directly when:
 *  - the View Transitions API is unavailable (older browsers)
 *  - the user prefers reduced motion
 *  - running on the server (SSR)
 *
 * The callback MUST synchronously trigger the DOM update that should
 * be animated. For TanStack Router, `router.navigate()` / `navigate()`
 * and `router.history.back()` queue a React state update that flushes
 * synchronously inside the view transition callback, so the browser
 * captures the old and new snapshots correctly.
 */

type ViewTransitionCallback = () => void | Promise<void>

const supportsViewTransitions = (): boolean => {
  if (typeof document === 'undefined') return false
  if (typeof document.startViewTransition !== 'function') return false
  if (typeof window === 'undefined') return false
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Wrap a callback in a view transition. The callback should perform the
 * navigation/DOM update. Returns a promise that resolves when the
 * transition finishes (or immediately if unsupported).
 */
export const withViewTransition = async (
  callback: ViewTransitionCallback,
): Promise<void> => {
  if (!supportsViewTransitions()) {
    // The callback may be async; await it so its rejection propagates to
    // the caller (e.g. `launchSession` falls back to
    // `window.location.assign` when navigation fails). Ignoring the promise
    // would turn a navigation rejection into a floating (unhandled) rejection.
    return await callback()
  }

  // The types for startViewTransition are not in the standard lib yet
  // in all TS versions, so we cast through a minimal structural type.
  const doc = document as Document & {
    startViewTransition: (cb: ViewTransitionCallback) => {
      finished: Promise<void>
    }
  }

  const transition = doc.startViewTransition(callback)
  try {
    await transition.finished
  } catch {
    // `transition.finished` rejects if the transition is skipped (e.g.
    // a second navigation interrupts it). This is expected — the DOM
    // still updated, just without the full animation. Swallow silently.
  }
}

/**
 * Synchronous variant — fires the view transition but does not await
 * its completion. Use this in event handlers where you don't need to
 * wait for the animation to finish (e.g. onClick back button).
 */
export const startViewTransition = (callback: ViewTransitionCallback): void => {
  if (!supportsViewTransitions()) {
    callback()
    return
  }

  const doc = document as Document & {
    startViewTransition: (cb: ViewTransitionCallback) => void
  }

  doc.startViewTransition(callback)
}
