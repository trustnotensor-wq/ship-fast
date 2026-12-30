import { useHydrated } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { useGenerationProgress } from '@/features/session/hooks/useGenerationView'
import { useWarpCanvas } from '@/hooks/useWarpCanvas'
import { cn } from '@/lib/utils'

import { IntroBeams } from './IntroBeams'
import { IntroMediaChips } from './IntroMediaChips'
import { IntroPreviewFrame } from './IntroPreviewFrame'

/**
 * The loader's backdrop, shared with the dashboard's mount (see
 * `generate-loader-afterglow` in `dashboard.css`), so the content replaces
 * the loader over the same colours instead of cutting to a different page.
 */
export const GENERATE_LOADER_BACKDROP =
  'bg-[radial-gradient(circle_at_50%_38%,rgba(41,232,255,0.2),transparent_22%),radial-gradient(circle_at_73%_20%,rgba(166,74,255,0.2),transparent_31%),radial-gradient(circle_at_22%_78%,rgba(17,72,214,0.2),transparent_34%),linear-gradient(180deg,#050714_0%,#0a0e25_46%,#030511_100%)]'

// The rise (`generate-loader-rise` in `animations.css`) lasts 3 s; the
// chips surface early in it and the frame's skeleton late, as before.
const CHIPS_AFTER_MS = 360
const SKELETON_AFTER_MS = 2100
// A long build gets a "polishing" label so the wait never reads as stalled.
const POLISHING_AFTER_MS = 9000

/**
 * `/generate/<id>`'s Suspense fallback: shown from the first byte of the
 * page until the session's page exists (`waitForSessionPage`), then replaced
 * by the dashboard. It knows nothing about why it is shown — a fresh launch,
 * a reload mid-build, or a finished site that resolves at once all render it.
 *
 * Server-rendered: the HTML is its first visual frame, and the frame's rise
 * is a CSS animation, so it moves before any script runs. Hydration starts
 * the effects: the warp canvas, the media chips (the session's planned
 * photos, read live once hydrated), the "polishing" label, and the launch
 * sound — on every mount. Browsers refuse audio before the visitor has
 * interacted with the site; the attempt then fails silently.
 *
 * `resumed`: the same loader, continued after a document's server wait hit
 * its per-call limit (see `ContinuedWait`). It takes over the loader already
 * on screen, so it starts where that one was after ~100 s — frame at rest,
 * skeleton and "polishing" shown — and does not replay the rise or the sound.
 *
 * `continueFrom`: the same loader, held by the dashboard after an in-app
 * navigation's page arrived while its site frame paints (see
 * `holdsLoaderForFrame` in Dashboard). It carries on from where the
 * fallback's loader was — the rise at the same point (`performance.now()`
 * of the first mount), timers likewise — without replaying the sound.
 */
export function GenerateLoader({
  sessionId,
  resumed = false,
  continueFrom,
  onShown,
}: {
  sessionId: string
  resumed?: boolean
  continueFrom?: number
  /** Called once the loader has painted, with the time it first mounted. */
  onShown?: (mountedAt: number) => void
}) {
  // When this loader's timeline began (its own mount, or the loader it
  // continues). Read once: a browser-only value, never rendered on the server.
  const [startedAt] = useState(
    () =>
      continueFrom ??
      (typeof performance === 'undefined' ? 0 : performance.now()),
  )
  const continues = continueFrom !== undefined
  // Fixed at mount: the rise's offset into its timeline.
  const [riseOffset] = useState(() =>
    continueFrom === undefined ? undefined : performance.now() - continueFrom,
  )
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hydrated = useHydrated()
  const [chipsVisible, setChipsVisible] = useState(false)
  const [skeletonVisible, setSkeletonVisible] = useState(resumed)
  const [showPolishing, setShowPolishing] = useState(resumed)
  // Read only after hydration, so the hydration render matches the server's.
  const progress = useGenerationProgress(
    hydrated ? { lookup: sessionId } : 'skip',
  )
  const images = progress?.session.introImageUrls ?? []

  useWarpCanvas(canvasRef)

  // Reported once the loader has painted (two frames): a fallback React
  // commits and replaces before the next paint was never seen.
  useEffect(() => {
    if (!onShown) return
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => onShown(startedAt))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [onShown, startedAt])

  useEffect(() => {
    if (resumed || continues) return
    const audio = new Audio('/assets/launch.mp3')
    audio.volume = 0.72
    void audio.play().catch(() => undefined)
  }, [resumed])

  useEffect(() => {
    const reduced =
      resumed || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // A continued loader's timers pick up where the first one's were.
    const elapsed = performance.now() - startedAt
    const after = (ms: number) => (reduced ? 0 : Math.max(0, ms - elapsed))
    const timers = [
      window.setTimeout(() => setChipsVisible(true), after(CHIPS_AFTER_MS)),
      window.setTimeout(
        () => setSkeletonVisible(true),
        after(SKELETON_AFTER_MS),
      ),
      window.setTimeout(
        () => setShowPolishing(true),
        after(POLISHING_AFTER_MS),
      ),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [resumed, startedAt])

  // The persistent brand mark (SharedBrandLogo) sits centred over the loader
  // and moves into the shell bar when the loader gives way to the content.
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'launch' }),
    )
    return () => {
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'shell',
        }),
      )
    }
  }, [])

  return (
    <div
      className={cn(
        'generate-loader',
        resumed && 'is-resumed',
        'pointer-events-none fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden before:absolute before:inset-[-20%] before:z-0 before:animate-pulse before:bg-[linear-gradient(105deg,transparent_0_38%,rgba(32,225,255,0.1)_43%,transparent_49%),linear-gradient(72deg,transparent_0_58%,rgba(170,70,255,0.12)_63%,transparent_69%)] before:opacity-80 before:blur-[2px] after:absolute after:inset-x-[-12%] after:bottom-[-16%] after:z-0 after:h-[50vh] after:translate-y-[12vh] after:bg-[radial-gradient(ellipse_at_50%_0%,rgba(31,228,255,0.18),transparent_62%),linear-gradient(90deg,transparent,rgba(45,232,255,0.16),transparent)] after:blur-[22px]',
        GENERATE_LOADER_BACKDROP,
      )}
      // A continued loader's rise resumes at the point the first one reached.
      style={
        riseOffset === undefined
          ? undefined
          : { animationDelay: `${-riseOffset}ms` }
      }
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Building your site"
      data-testid="generate-loader"
    >
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full"
        aria-hidden
      />
      <div aria-hidden="true" className="absolute inset-0">
        <IntroBeams />
      </div>
      <div aria-hidden="true" className="absolute inset-0">
        <IntroMediaChips images={images} visible={chipsVisible} />
      </div>
      <IntroPreviewFrame
        stage="slide"
        images={[]}
        skeletonVisible={skeletonVisible}
        showPolishing={showPolishing}
      />
    </div>
  )
}
