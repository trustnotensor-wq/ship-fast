import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useNavigate } from '@tanstack/react-router'

import { cn } from '@/lib/utils'
import { DeterministicSitePreview } from '@/features/generation/components/DeterministicSitePreview'
import { GeneratedModulePreview } from '@/features/generation/components/GeneratedModulePreview'
import type { DeterministicGenerationPacing } from '@/features/generation/hooks/useDeterministicSiteMount'
import { IntroLoader } from '@/features/generation/components/genui/IntroLoader'
import { SlantedSeparator } from '@/features/dashboard/components/SlantedSeparator'
import { URLBar } from '@/features/dashboard/components/URLBar'
import {
  hasGenerationLaunchHandoff,
  takeGenerationLaunchHandoff,
} from '@/features/session/services/generation-launch-handoff'
import {
  buildDeterministicSiteHtml,
  DETERMINISTIC_IMAGE_URLS,
  isDeterministicIframeSessionId,
} from '@/shared/deterministic-fixture'

// Finished fixture for the `det-iframe-` harness (production iframe path).
const IFRAME_SITE_HTML = buildDeterministicSiteHtml()

// A fresh fixture launch simulates a slow model run: photo tiles are
// committed one by one (so intro chips fly to each spot as it appears) and
// the site only counts as generated after SIMULATED_GENERATION_MS.
// Fixture run: slide (3s) overlaps the tile commits, generation completes
// as the slide ends, grow 1.5s, site fade 0.15s, photo flight 0.7s.
const SIMULATED_PACING: DeterministicGenerationPacing = {
  firstTileMs: 600,
  tileStaggerMs: 300,
}
const SIMULATED_GENERATION_MS = 3000

// Fixture ids are synthetic and unique per launch, so "fresh" cannot hinge on
// the one-shot launch marker alone: it is consumed after the first paint, and
// any remount (StrictMode, lazy route resolve, HMR) would then skip straight
// to the finished shell. A fixture session replays the simulated generation
// until its reveal has completed once in this tab.
const revealedStorageKey = (sessionId: string) =>
  `ship-fast:deterministic-revealed:${sessionId}`

const readRevealed = (sessionId: string): boolean => {
  try {
    return window.sessionStorage.getItem(revealedStorageKey(sessionId)) === '1'
  } catch {
    return false
  }
}

const markRevealed = (sessionId: string) => {
  try {
    window.sessionStorage.setItem(revealedStorageKey(sessionId), '1')
  } catch {
    // Storage blocked — a reload simply replays the simulation.
  }
}

/**
 * `/generate/<det-…>` — the fully client-side counterpart of Dashboard for
 * deterministic fixture sessions. The session id is synthetic: no session
 * row, no Convex queries, no persistence anywhere. The launch handoff,
 * IntroLoader choreography, chip flyouts and cockpit shell run the
 * production code path; the fixed fixture renders inline (shadow DOM) instead
 * of in the sandboxed preview iframe, so the flyouts measure its tiles
 * directly.
 */
export function DeterministicSessionPage({ sessionId }: { sessionId: string }) {
  const navigate = useNavigate()
  const [startedFromGenerationFlow, setStartedFromGenerationFlow] =
    useState(false)
  // The preview mounts only once the launch kind is known — swapping the
  // paced document for the finished one later would reload the iframe.
  const [launchResolved, setLaunchResolved] = useState(false)
  const [isSimulatedGenerationDone, setIsSimulatedGenerationDone] =
    useState(false)
  const generationLaunchSessionRef = useRef<string | null>(null)
  const [isDashboardActive, setIsDashboardActive] = useState(false)
  const [isPreviewRevealComplete, setIsPreviewRevealComplete] = useState(false)
  const [isPreviewLoaded, setIsPreviewLoaded] = useState(false)

  // The loader plays for a fresh launch and on any remount before the reveal
  // finished; a reload after the reveal renders the finished site.
  useLayoutEffect(() => {
    if (generationLaunchSessionRef.current === sessionId) return
    generationLaunchSessionRef.current = sessionId
    const isFreshLaunch =
      hasGenerationLaunchHandoff(window.sessionStorage, sessionId) ||
      !readRevealed(sessionId)
    setStartedFromGenerationFlow(isFreshLaunch)
    setLaunchResolved(true)
    if (!isFreshLaunch) {
      setIsDashboardActive(true)
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'shell',
        }),
      )
      return
    }
    // Keep the marker through this first paint so the persistent shared logo
    // can read it too (mirrors Dashboard's rAF-deferred consume).
    window.requestAnimationFrame(() => {
      takeGenerationLaunchHandoff(window.sessionStorage, sessionId)
    })
  }, [sessionId])

  useEffect(() => {
    if (!startedFromGenerationFlow) return
    const t = window.setTimeout(
      () => setIsSimulatedGenerationDone(true),
      SIMULATED_GENERATION_MS,
    )
    return () => window.clearTimeout(t)
  }, [startedFromGenerationFlow])

  // Leaving a fixture session returns the brand mark to its homepage stage.
  useEffect(
    () => () => {
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', { detail: 'home' }),
      )
    },
    [],
  )

  const handlePreviewReady = useCallback(() => setIsPreviewLoaded(true), [])
  const handleRevealStart = useCallback(() => setIsDashboardActive(true), [])
  const handleRevealComplete = useCallback(() => {
    markRevealed(sessionId)
    setIsPreviewRevealComplete(true)
  }, [sessionId])

  const handleBackClick = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'home' }),
    )
    void navigate({ to: '/', resetScroll: true })
  }, [navigate])

  const displayUrl =
    typeof window === 'undefined'
      ? 'ship-fast.ai'
      : `${window.location.host}/generate/${sessionId}`

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070913]"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.026)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.026)_1px,transparent_1px)] bg-[size:64px_64px] opacity-70"></div>
      </div>

      {startedFromGenerationFlow && !isPreviewRevealComplete ? (
        <IntroLoader
          progress={0.94}
          playSound={startedFromGenerationFlow}
          previewReady={isPreviewLoaded && isSimulatedGenerationDone}
          images={[...DETERMINISTIC_IMAGE_URLS]}
          onRevealStart={handleRevealStart}
          onRevealComplete={handleRevealComplete}
        />
      ) : null}

      <div
        className={cn(
          'dashboard-shell relative z-[1] min-h-screen w-full overflow-hidden p-4 opacity-0 transition-opacity duration-[350ms] motion-reduce:duration-0 ease-[cubic-bezier(0.22,0.72,0.2,1)]',
          isDashboardActive && 'opacity-100',
        )}
        id="dashboard-wrap"
      >
        <div className="mx-auto flex min-h-[calc(100vh-32px)] w-full max-w-[1680px] items-stretch justify-center">
          <div
            id="dashboard-cockpit"
            className="flex h-[calc(100vh-32px)] w-full flex-col overflow-hidden rounded-3xl rounded-bl-none border border-white/10 bg-[#080a10]/92 shadow-[0_18px_54px_rgba(0,0,0,0.36)]"
          >
            <div className="dashboard-topbar shipfast-shell-topbar flex h-14 shrink-0 items-center gap-0 border-b border-white/10 px-0">
              <button
                type="button"
                className="group flex h-full shrink-0 cursor-pointer items-center text-white/70 transition-colors hover:text-white"
                onClick={handleBackClick}
                data-tip="Back"
                aria-label="Back"
              >
                <svg
                  className="size-5 ml-2 mr-4 transition-transform duration-150 group-hover:scale-125"
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  aria-hidden="true"
                >
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m15 18-6-6 6-6"
                  />
                </svg>
                <span className="flex h-full items-center pr-2">
                  <SlantedSeparator />
                </span>
              </button>
              <URLBar url={displayUrl} isReady className="px-3" />
            </div>
            <div className="relative min-h-0 flex-1 overflow-hidden bg-[#05070c]">
              <div
                className="h-full min-h-0 flex items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_0%,rgba(38,231,255,0.04),transparent_34%),linear-gradient(180deg,#0b0d14_0%,#05070c_100%)]"
                id="preview-stage"
                data-generation-state="ready"
              >
                <div
                  id="preview-device-shell"
                  data-preview-container="true"
                  className="relative h-full min-h-[480px] w-full overflow-hidden"
                >
                  <div
                    className={cn(
                      'h-full min-h-0 transition-opacity duration-0 ease-[cubic-bezier(0.22,0.72,0.2,1)]',
                      // Visible from reveal START: the site must already be
                      // painted when the loader sinks, or the cockpit blinks
                      // empty before a late fade-in.
                      isPreviewLoaded &&
                        (!startedFromGenerationFlow || isDashboardActive)
                        ? 'opacity-100'
                        : 'opacity-0',
                    )}
                  >
                    {launchResolved &&
                    isDeterministicIframeSessionId(sessionId) ? (
                      <GeneratedModulePreview
                        source={IFRAME_SITE_HTML}
                        sessionId={sessionId}
                        onPreviewReady={handlePreviewReady}
                      />
                    ) : launchResolved ? (
                      <DeterministicSitePreview
                        pacing={
                          startedFromGenerationFlow ? SIMULATED_PACING : null
                        }
                        onReady={handlePreviewReady}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
