import { isNotFound } from '@tanstack/react-router'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import { isLogRocketEnabled } from '@/features/logrocket/client/logrocket-init'

/**
 * Top-level error boundary for the whole app.
 *
 * Wraps the root route's Outlet so an uncaught render error in any route
 * shows a recoverable fallback instead of a blank page. The fallback is
 * centered, on-brand, and offers a Reload button.
 *
 * On the local dev server and on the staging/dev deployments the error
 * message and component stack are also shown, so a crash is diagnosable on
 * screen rather than only in a LogRocket group that nobody reads in time
 * (see `shouldShowErrorDetail`). Production keeps only the recoverable
 * fallback: an uncaught render error there is still captured by LogRocket
 * for debugging, and a visitor is not handed an internal stack.
 *
 * Mirrors the PreviewErrorBoundary pattern (class component, getDerivedState
 * + componentDidCatch) but renders its own fallback rather than accepting one
 * as a prop, because the root has no parent to hand off to.
 *
 * Errors are sent to LogRocket for production debugging.
 *
 * `notFound()` is deliberately *not* treated as a crash. TanStack Router uses
 * it as control flow, and its own boundary in `Match.tsx` re-throws it for the
 * same reason. Because this boundary wraps the root `<Outlet />`, it is the
 * nearest boundary to every route; swallowing a `notFound()` here would show
 * "Unexpected error" instead of the 404 page for any route in the app that
 * throws one. It is re-thrown from `render` so it reaches the router's
 * not-found boundary above, which renders the root `notFoundComponent`.
 */
export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state = { hasError: false, error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // A not-found is a routing outcome, not a crash: no log, no LogRocket
    // exception. `render` re-throws it to the router's not-found boundary.
    if (isNotFound(error)) return

    console.error('[AppErrorBoundary] Caught error:', error, info)

    // Send error to LogRocket for production debugging
    if (isLogRocketEnabled()) {
      try {
        // oxlint-disable-next-line @typescript-eslint/no-explicit-any
        const LogRocket = (window as any).LogRocket
        if (LogRocket) {
          LogRocket.captureException(error, {
            tags: {
              componentStack: info.componentStack,
            },
          })
        }
      } catch {
        // LogRocket error tracking is best-effort; don't let tracking failures
        // break the error boundary's fallback rendering
      }
    }
  }

  render() {
    const { error } = this.state

    // Hand routing control-flow back to the router rather than rendering the
    // crash fallback over it.
    if (this.state.hasError && error !== null && isNotFound(error)) {
      throw error
    }

    if (!this.state.hasError) return this.props.children
    const showErrorDetail = shouldShowErrorDetail()

    return (
      <main className="grid min-h-screen w-screen place-items-center bg-background px-6 text-center text-foreground">
        <div className="max-w-md space-y-4">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Something went wrong
          </p>
          <h1 className="text-3xl font-bold">Unexpected error</h1>
          <p className="text-muted-foreground">
            The app hit an unexpected error. Reloading usually fixes it.
          </p>
          {showErrorDetail && error ? (
            <pre className="mx-auto max-h-48 overflow-auto rounded-md bg-muted p-4 text-left text-xs whitespace-pre-wrap">
              {error.message}
              {error.stack ? `\n\n${error.stack}` : ''}
            </pre>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            Reload
          </button>
        </div>
      </main>
    )
  }
}

/**
 * Whether the crash fallback renders the error message and component stack.
 *
 * Shown on the local dev server (`import.meta.env.DEV`) and on the
 * staging/dev deployments — the places the team actually runs the product,
 * where a crash that shows no detail is not diagnosable (staging runs on
 * synthetic data, so the on-screen stack carries no real user or account
 * information). Production and any other origin show only the recoverable
 * fallback; its error still reaches LogRocket via `componentDidCatch`.
 *
 * Mirrors the host model `devToolsHostTier` and `adminRouteGuard` already
 * use. Checked at render time from `window.location.hostname`, not an env
 * var, so it tracks where the app is actually served and stays SSR-safe
 * (falls back to "production"/hidden when `window` is absent).
 */
function shouldShowErrorDetail(): boolean {
  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV === true) {
    return true
  }
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'staging.ship-fast.ai' || host === 'dev.ship-fast.ai'
}
