import { useEffect } from 'react'

import {
  captureLogRocketException,
  trackLogRocketEvent,
} from '@/features/logrocket/client/logrocket-init'

/**
 * Terminal state for a public preview surface (the `/preview/<slug>` route and
 * the deployed subdomain, both rendered by `SessionPreviewPage`) where the
 * generation completed (`preview_ready`) but no paintable source ever arrived.
 *
 * Without this, `SessionPreviewPage`'s `!isPreviewRenderable` branch would show
 * `<PreviewLoadingPage />` — a spinner with no timeout — forever: the user sees
 * an empty canvas (still carrying the "Built with Ship Fast" badge) and nothing
 * else, which the product spec ("Preview Failure Surfacing": "never an empty
 * void") forbids. This is the public-surface twin of the dashboard rail's
 * `PreviewUnavailableState`; a public visitor cannot regenerate (they are not
 * the session owner), so the actions here are reload (retry) and home.
 *
 * It emits a `preview_unavailable` LogRocket event and exception on mount so a
 * regression back to a blank canvas is distinguishable from a blank frame in
 * replays (the dashboard state does the same).
 */
export const PreviewUnavailablePage = ({
  lookup,
}: {
  /** Session id or deployment slug this preview was addressed to. */
  lookup: string
}) => {
  useEffect(() => {
    trackLogRocketEvent('preview_unavailable', { lookup })
    captureLogRocketException(
      new Error(
        `preview_unavailable: lookup ${lookup} completed with no paintable source`,
      ),
      {
        tags: {
          lookup,
          stage: 'preview_unavailable',
        },
      },
    )
  }, [lookup])

  return (
    <main className="fixed inset-0 flex items-center justify-center bg-zinc-950">
      <div className="flex max-w-md flex-col items-center gap-6 px-6 text-center">
        <img
          src="/favicon-dark-256x256.png"
          alt="Ship Fast"
          className="h-16 w-16"
          width="64"
          height="64"
          decoding="async"
        />
        <div className="space-y-2">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-amber-200/80">
            Preview unavailable
          </p>
          <h1 className="text-xl font-semibold text-zinc-100">
            This site&apos;s preview is not available right now
          </h1>
          <p className="max-w-md text-sm text-zinc-400">
            The generated files did not reach the preview. Reloading usually
            resolves it; if it keeps happening, the site owner may need to
            regenerate it.
          </p>
        </div>
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-full bg-cyan-300 px-5 py-2 text-sm font-bold text-slate-950 transition-transform hover:-translate-y-px"
          >
            Reload
          </button>
          <a
            href="https://ship-fast.ai"
            className="rounded-lg bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
          >
            Ship Fast
          </a>
        </div>
        <div className="flex items-center gap-4 pt-2">
          <a
            href="https://x.com/shipfastai"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-300"
          >
            X / Twitter
          </a>
          <a
            href="https://linkedin.com/company/shipfastai"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-300"
          >
            LinkedIn
          </a>
        </div>
        <p className="text-xs text-zinc-600">Built with Ship Fast</p>
      </div>
    </main>
  )
}
