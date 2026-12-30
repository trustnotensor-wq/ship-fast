import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { cn } from '@/lib/utils'
import { IntroBeams } from './IntroBeams'
import { IntroChipFlyouts } from './IntroChipFlyouts'
import { IntroMediaChips } from './IntroMediaChips'
import { IntroPreviewFrame } from './IntroPreviewFrame'
import { useWarpCanvas } from '@/hooks/useWarpCanvas'

// Sound plays once per loader mount — i.e. once per fresh generation flow
// (playSound is true only then). A module-level flag would stay set across
// HMR / multiple generations in the same page session and silence later ones.
export type IntroPhase = 'compose' | 'restore'

/** Choreography stages:
 *  - slide: the mock frame eases up from below the viewport (slow start AND
 *            slow finish so it never "stops dead").
 *  - hold:  the risen frame PAUSES, opaque, until the website has finished
 *            being generated. Nothing grows yet — we're waiting.
 *  - grow:  starts the moment generation completes. The already-loaded site
 *            sits beneath at opacity 0 while the frame grows to full shell.
 *  - reveal: grow finished → small fade-in-place of the cockpit + site. */
type RevealStage = 'slide' | 'hold' | 'grow' | 'reveal'

const SLIDE_MS = 2500
const ROLL_INTO_GROW_MS = 500
// Grow starts only AFTER the site is generated (hold waits for it). The site
// is already loaded at opacity 0, so grow is a short, confident expansion —
// it never has to cover generation time, it just precedes the fade-in.
const GROW_MS = 2200
// Reveal order: the site goes live beneath the opaque overlay when the grow
// starts; at REVEAL_START_MS the overlay fades away so the site is fully
// there the moment the frame visually arrives. The photos fly on their own
// earlier clock (PHOTO_DEPART_MS). SITE_FADE_MS must match the overlay's `duration-[235ms]`.
const SITE_FADE_MS = 235
// When the reveal starts, measured from the grow start. The frame's height
// rises on cubic-bezier(0.22,0.61,0.36,1) (IntroPreviewFrame): ~79% up at
// 0.4×GROW_MS, ~88% when the fade ends. The already-loaded site starts
// showing while the frame is still rising and is fully shown before it
// arrives.
const REVEAL_START_MS = Math.round(GROW_MS * 0.4)
const PHOTO_FLIGHT_MS = 1400
// Photos take off early in the rise, on their own clock — never tied to the
// site fade. Landing (PHOTO_DEPART_MS + PHOTO_FLIGHT_MS) falls after the
// site is fully shown, so each photo drops into a visible site.
const PHOTO_DEPART_MS = Math.round(GROW_MS * 0.15)
// The loader (and the landed clones above the site) unmount once every
// photo has landed.
const REVEAL_MS =
  Math.max(SITE_FADE_MS, PHOTO_DEPART_MS + PHOTO_FLIGHT_MS - REVEAL_START_MS) +
  50

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

export function IntroLoader({
  progress = 0,
  playSound = true,
  previewReady = false,
  definitiveUrl,
  images = [],
  onRevealStart,
  onRevealComplete,
}: {
  phase?: IntroPhase
  progress?: number
  playSound?: boolean
  /** True once the generated website has actually rendered beneath the loader.
   *  The reveal waits for this so the site is never exposed empty. */
  previewReady?: boolean
  /** The definitive deployment URL (e.g. mysite.ship-fast.ai). When provided,
   *  the mock URL bar replaces the placeholder "ship-fast.ai" with this URL. */
  definitiveUrl?: string
  /** Stock image URLs already committed to the generated site — faded into the
   *  floating media chips as soon as the homepage source exposes them. */
  images?: string[]
  /** Fires at the start of the reveal — the dashboard beneath starts fading up
   *  now so the site emerges through the grown frame, not after a cut. */
  onRevealStart?: () => void
  /** Fires once the reveal crossfade completes — the parent unmounts the
   *  overlay at this point. */
  onRevealComplete?: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const soundPlayedRef = useRef(false)
  const [isMounted, setIsMounted] = useState(false)
  const [stage, setStage] = useState<RevealStage>('slide')
  const [slideProgress, setSlideProgress] = useState(0)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [showPolishing, setShowPolishing] = useState(false)
  const growStartedRef = useRef(0)
  const onRevealStartRef = useRef(onRevealStart)
  const onRevealCompleteRef = useRef(onRevealComplete)
  // Guards the hold→grow transition against re-entry. `previewReady` is in
  // the effect's dependency array: if it toggles while stage is 'hold', the
  // effect re-fires, potentially starting a second grow timer before the
  // first one advances the stage. The ref resets when stage leaves 'hold'
  // so a future hold cycle can re-trigger the grow.
  const growTriggeredRef = useRef(false)
  // Set the moment the mark is handed back to the shell (grow start). The
  // mount/unmount effects below key off it so a pre-grow unmount releases a
  // borrowed mark that no other code path would return.
  const markReleasedRef = useRef(false)

  const revealing = stage === 'reveal'
  const growing = stage === 'grow'
  const overlayRef = useRef<HTMLDivElement>(null)
  // Chips surface early in the rise so they have time to be seen before
  // flying to their spots in the generated site.
  const chipsVisible = slideProgress >= 0.12 || stage !== 'slide'

  useWarpCanvas(canvasRef)

  useEffect(() => {
    onRevealStartRef.current = onRevealStart
    onRevealCompleteRef.current = onRevealComplete
  }, [onRevealComplete, onRevealStart])

  useEffect(() => {
    setIsMounted(true)
    setReducedMotion(
      typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    )
  }, [])

  // Re-claim the centred brand stage on every mount. The unmount cleanup
  // releases the mark on ANY pre-grow unmount — including transient ones like
  // HMR module reloads or a one-render condition flicker — and nothing else
  // re-dispatches 'launch'. Without this the logo and prompt line silently
  // disappear mid-generation after the first remount.
  useEffect(() => {
    if (markReleasedRef.current) return
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'launch' }),
    )
  }, [])

  useEffect(() => {
    if (markReleasedRef.current) return
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'launch' }),
    )
  }, [])

  useEffect(() => {
    // Only play audio after mount, once per loader mount — a fresh generation
    // flow must hear the SFX; reopening an already-generated site passes
    // playSound=false and stays silent.
    if (!isMounted || !playSound || soundPlayedRef.current) return
    soundPlayedRef.current = true
    const audio = new Audio('/assets/launch.mp3')
    audio.volume = 0.72
    void audio.play().catch(() => undefined)
  }, [isMounted, playSound])

  // Slide: rAF-driven so the ease is continuous — slow initial creep, then a
  // fast middle, and a soft finish that rolls into the hold (no hard stop).
  useEffect(() => {
    if (!isMounted) return
    if (reducedMotion) {
      setSlideProgress(1)
      setStage('hold')
      return
    }

    let raf = 0
    let started = 0
    const tick = (now: number) => {
      if (!started) started = now
      const t = Math.min(1, (now - started) / (SLIDE_MS + ROLL_INTO_GROW_MS))
      setSlideProgress(t)
      if (t < 1) {
        raf = requestAnimationFrame(tick)
      } else {
        // Risen — now PAUSE. The frame holds, opaque, until the website is
        // actually generated. Only then does the grow begin.
        setStage('hold')
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isMounted, reducedMotion])

  // The parent's site goes live (opacity 1) BENEATH the still-opaque overlay
  // as soon as the grow starts, so it has the whole grow to paint, lay out
  // and decode its images. The reveal then only fades the overlay away —
  // the site is never still loading while it is supposed to be appearing.
  const siteLiveRef = useRef(false)
  const bringSiteLive = useCallback(() => {
    if (siteLiveRef.current) return
    siteLiveRef.current = true
    onRevealStartRef.current?.()
  }, [])

  const startReveal = useCallback(() => {
    bringSiteLive()
    setStage('reveal')
  }, [bringSiteLive])

  // Hold → grow: wait for the generation to complete. Once previewReady, the
  // already-loaded site (opacity 0) is under the frame; begin the grow.
  useLayoutEffect(() => {
    if (!previewReady) {
      if (stage !== 'grow' && stage !== 'reveal') return
      growTriggeredRef.current = false
      markReleasedRef.current = false
      setStage('hold')
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'launch',
        }),
      )
      return
    }
    if (stage !== 'hold') {
      // Reset so a future hold cycle (e.g. after a key remount) can re-trigger.
      if (stage !== 'grow' && stage !== 'reveal')
        growTriggeredRef.current = false
      return
    }
    if (growTriggeredRef.current) return
    growTriggeredRef.current = true
    if (reducedMotion) {
      startReveal()
      return
    }
    growStartedRef.current = Date.now()
    setStage('grow')
    bringSiteLive()
  }, [stage, previewReady, reducedMotion, startReveal, bringSiteLive])

  // The root brand mark owns the full Home → loader → shell path. Once the
  // browser frame begins growing, move that one visual into its final centred
  // shell navigation position; IntroLoader never renders a second logo.
  useLayoutEffect(() => {
    if (stage !== 'grow' && stage !== 'reveal') return
    markReleasedRef.current = true
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'shell' }),
    )
  }, [stage])

  // The loader borrows the persistent brand mark (SharedBrandLogo, mounted in
  // __root outside the dashboard) at its centred `generation-center` stage
  // together with the prompt line. A failed generation never produces a
  // reveal, so no other code path resolves the mark on teardown — release it
  // on every unmount that never reached the grow. Idempotent: the grow path
  // above already dispatched 'shell'.
  useEffect(
    () => () => {
      if (markReleasedRef.current) return
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'shell',
        }),
      )
    },
    [],
  )

  // Reveal start — REVEAL_START_MS into the grow, so the site's fade-in ends
  // exactly as the frame visually arrives. The site was already loaded at
  // opacity 0, so there is nothing to wait for.
  useEffect(() => {
    if (stage !== 'grow') return
    if (reducedMotion) {
      startReveal()
      return
    }
    const grownFor = Date.now() - growStartedRef.current
    const wait = Math.max(0, REVEAL_START_MS - grownFor)
    const t = window.setTimeout(() => startReveal(), wait)
    return () => window.clearTimeout(t)
  }, [stage, reducedMotion, startReveal])

  // Reveal completion — crossfade finished, let the parent unmount us.
  useEffect(() => {
    if (stage !== 'reveal' || !previewReady) return
    const t = window.setTimeout(
      () => onRevealCompleteRef.current?.(),
      REVEAL_MS,
    )
    return () => window.clearTimeout(t)
  }, [stage, previewReady])

  // The frame holds until the site is actually ready — with no other signal
  // that the wait is nearly over, surface a "polishing" label ~6.5s in so a
  // long generation doesn't read as stalled.
  useEffect(() => {
    if (!isMounted) return
    const t = window.setTimeout(
      () => setShowPolishing(true),
      reducedMotion ? 0 : 9000,
    )
    return () => window.clearTimeout(t)
  }, [isMounted, reducedMotion])

  const eased = easeInOutCubic(slideProgress)
  // 58vh → 0. Opening is ~18vh of the total motion, so the rise feels like
  // it's already in flight when it first becomes visible.
  const frameY = (58 - slideProgress * 58) * (1 - eased * 0.55) - 0
  const frameScale = 0.9 + eased * 0.1

  return (
    <div
      ref={overlayRef}
      className={cn(
        'group pointer-events-none fixed inset-0 z-[200] flex flex-col items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_38%,rgba(41,232,255,0.2),transparent_22%),radial-gradient(circle_at_73%_20%,rgba(166,74,255,0.2),transparent_31%),radial-gradient(circle_at_22%_78%,rgba(17,72,214,0.2),transparent_34%),linear-gradient(180deg,#050714_0%,#0a0e25_46%,#030511_100%)] before:absolute before:inset-[-20%] before:z-0 before:animate-pulse before:bg-[linear-gradient(105deg,transparent_0_38%,rgba(32,225,255,0.1)_43%,transparent_49%),linear-gradient(72deg,transparent_0_58%,rgba(170,70,255,0.12)_63%,transparent_69%)] before:opacity-80 before:blur-[2px] after:absolute after:inset-x-[-12%] after:bottom-[-16%] after:z-0 after:h-[50vh] after:translate-y-[var(--intro-glow-y,12vh)] after:bg-[radial-gradient(ellipse_at_50%_0%,rgba(31,228,255,0.18),transparent_62%),linear-gradient(90deg,transparent,rgba(45,232,255,0.16),transparent)] after:blur-[22px] after:transition-transform after:duration-1000',
        // Fade the loader in on mount so the dark background does not flash
        // abruptly before the frame rises and the sound plays.
        isMounted && !revealing ? 'opacity-100' : 'opacity-0',
        // Reveal = the overlay fades away over the already-painted site,
        // finishing exactly as the frame arrives (see SITE_FADE_MS).
        revealing
          ? 'transition-opacity duration-[235ms] ease-out'
          : 'transition-opacity duration-[400ms] ease-out',
        // Media chips dock into the frame center as the grow begins — the
        // `is-exiting` marker drives their group-[.is-exiting] transition.
        (growing || revealing) && 'is-exiting',
      )}
      style={
        {
          '--intro-progress': Math.min(
            1,
            Math.max(progress / 100, slideProgress),
          ),
          '--intro-frame-y': frameY >= 0 ? `${frameY}vh` : '0vh',
          '--intro-frame-scale': frameScale,
          '--intro-grow-ms': `${GROW_MS}ms`,
        } as React.CSSProperties
      }
      role="status"
      aria-live="polite"
      aria-busy={!revealing}
    >
      <canvas
        ref={canvasRef}
        className={cn(
          'absolute inset-0 w-full h-full transition-opacity duration-[900ms] ease-out',
          growing && 'opacity-40',
          revealing && 'opacity-0',
        )}
        aria-hidden
      />
      <div
        aria-hidden="true"
        className={cn(
          'absolute inset-0 transition-opacity duration-[900ms] ease-out',
          (growing || revealing) && 'opacity-0',
        )}
      >
        <IntroBeams />
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'absolute inset-0 transition-opacity duration-[900ms] ease-out',
          revealing && 'opacity-0',
        )}
      >
        <IntroMediaChips
          // Every committed photo floats outside the frame as a chip — the
          // mock frame stays a skeleton, so each photo has exactly one
          // on-screen copy that later flies into the site.
          images={images}
          visible={chipsVisible}
        />
      </div>
      <IntroPreviewFrame
        stage={stage === 'grow' || stage === 'reveal' ? 'grow' : 'slide'}
        definitiveUrl={definitiveUrl}
        images={[]}
        skeletonVisible={slideProgress >= 0.7 || stage !== 'slide'}
        showPolishing={showPolishing}
      />
      {/* Clones take over the floating chips when the grow starts, hold
          still while the frame grows and the site fades in, then fly into
          their committed spots over the visible site. Skipped entirely under
          reduced motion — the chips keep their plain exit. */}
      {reducedMotion ? null : (
        <IntroChipFlyouts
          enabled={growing}
          departAfterMs={PHOTO_DEPART_MS}
          flightMs={PHOTO_FLIGHT_MS}
        />
      )}
    </div>
  )
}
