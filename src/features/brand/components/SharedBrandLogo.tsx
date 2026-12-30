import { Link, useHydrated, useRouterState } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LogoMark } from '@/features/home/components/HomeIcons'
import { ProductHuntBadge } from '@/components/ProductHuntBadge'
import { AnimatedPromptLine } from '@/features/brand/components/AnimatedPromptLine'
import {
  hasGenerationLaunchHandoff,
  readGenerationLaunchPrompt,
} from '@/features/session/services/generation-launch-handoff'
import { marketingHomeReturnState } from '@/lib/marketing-home-transition'
import { useGenerationProgress } from '@/features/session/hooks/useGenerationView'

const COMPACT_LOGO_PATHS = new Set([
  '/pricing',
  '/privacy',
  '/referrals',
  '/gallery',
  '/my-sites',
  '/about',
  '/terms',
])

type GenerationBrandStage = 'center' | 'shell' | 'home'
type GenerationBrandEvent =
  | GenerationBrandStage
  | 'launch'
  | 'cancel'
  | 'direct-shell-ready'

const getGenerationSessionId = (pathname: string): string | null => {
  const match = /^\/generate\/([^/]+)/.exec(pathname)
  return match?.[1] ?? null
}

export const SharedBrandLogo = () => {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const isHome = pathname === '/'
  const isCompact = COMPACT_LOGO_PATHS.has(pathname)
  const generationSessionId = getGenerationSessionId(pathname)
  const isGenerationRoute = generationSessionId !== null
  // Same query (and cache entry) the dashboard renders from, so on a
  // server-rendered /generate document the stage is known from the first HTML.
  const generationView = useGenerationProgress(
    isGenerationRoute ? { lookup: generationSessionId } : 'skip',
  )
  // sessionStorage is browser-only: read after hydration (immediately on a
  // client-side launch) so a server-rendered document hydrates unchanged.
  const isHydrated = useHydrated()
  const hasFreshGenerationHandoff =
    generationSessionId !== null &&
    isHydrated &&
    hasGenerationLaunchHandoff(window.sessionStorage, generationSessionId)
  const [isFreshGeneration, setIsFreshGeneration] = useState(false)
  const [launchPrompt, setLaunchPrompt] = useState<{
    sessionId: string
    text: string
  } | null>(null)
  const freshGenerationSessionRef = useRef<string | null>(null)
  const [isLaunchStarting, setIsLaunchStarting] = useState(false)
  const [isDirectShellReady, setIsDirectShellReady] = useState(false)
  const [generationStage, setGenerationStage] =
    useState<GenerationBrandStage>('center')
  const logoRef = useRef<HTMLDivElement | null>(null)

  // Homepage only: the mark is `position: fixed` at top:34px, so it stays
  // pinned over the gallery while scrolling. Scrub its opacity against
  // scrollY so it fades out of the way instead of covering content. Style
  // is written directly to the node — no per-scroll re-render.
  useEffect(() => {
    if (!isHome || isLaunchStarting) return
    const element = logoRef.current
    if (element === null) return
    const update = () => {
      const opacity = Math.max(0, 1 - window.scrollY / 160)
      element.style.opacity = opacity.toFixed(3)
      element.style.pointerEvents = opacity < 0.05 ? 'none' : ''
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      element.style.opacity = ''
      element.style.pointerEvents = ''
    }
  }, [isHome, isLaunchStarting])

  useLayoutEffect(() => {
    if (!generationSessionId) {
      freshGenerationSessionRef.current = null
      setLaunchPrompt(null)
      setIsFreshGeneration(false)
      setIsLaunchStarting(false)
      setIsDirectShellReady(false)
      setGenerationStage('center')
      return
    }

    if (hasFreshGenerationHandoff) {
      const prompt = readGenerationLaunchPrompt(
        window.sessionStorage,
        generationSessionId,
      )
      if (prompt)
        setLaunchPrompt({ sessionId: generationSessionId, text: prompt })
      freshGenerationSessionRef.current = generationSessionId
      setIsFreshGeneration(true)
      setGenerationStage('center')
      setIsDirectShellReady(false)
      return
    }

    setIsFreshGeneration(
      freshGenerationSessionRef.current === generationSessionId,
    )
    if (freshGenerationSessionRef.current !== generationSessionId) {
      setIsLaunchStarting(false)
    }
    setIsDirectShellReady(false)
  }, [generationSessionId, hasFreshGenerationHandoff])

  useEffect(() => {
    const handleBrandStage = (event: Event) => {
      const stage = (event as CustomEvent<GenerationBrandEvent>).detail
      if (stage === 'launch') {
        setIsLaunchStarting(true)
        setGenerationStage('center')
        return
      }
      if (stage === 'cancel') {
        setIsLaunchStarting(false)
        return
      }
      if (stage === 'direct-shell-ready') {
        freshGenerationSessionRef.current = null
        setIsFreshGeneration(false)
        setIsLaunchStarting(false)
        setGenerationStage('shell')
        setIsDirectShellReady(true)
        return
      }
      if (stage === 'center' || stage === 'shell' || stage === 'home') {
        setGenerationStage(stage)
      }
    }

    window.addEventListener(
      'ship-fast:generation-brand-stage',
      handleBrandStage,
    )
    return () =>
      window.removeEventListener(
        'ship-fast:generation-brand-stage',
        handleBrandStage,
      )
  }, [])

  // Declarative stage on generation routes — derived from the Convex session
  // state instead of one-shot CustomEvents, so a lost or transient event
  // (HMR, StrictMode, a flipped mount condition) can no longer strand the
  // mark mid-screen or keep it centered after the reveal:
  //   - session still generating → 'center' (the loader owns the mark)
  //   - session terminal (preview_ready | failed) or missing → 'shell'
  // Events remain authoritative off the generation route (homepage
  // 'launch'/'cancel') and for the exit-to-home 'home' transition.
  const sessionStatus = generationView?.session?.status
  // During a launch flow the IntroLoader owns the transition: it dispatches
  // 'shell' in the same frame the preview reveal starts, so the mark and the
  // frame slide together. Deriving 'shell' from `preview_ready` here would
  // fire seconds early — Convex flips before the iframe loads — and the mark
  // would slide out of sync ahead of the reveal.
  const isLaunchFlow =
    hasFreshGenerationHandoff || isFreshGeneration || isLaunchStarting
  const derivedGenerationStage: GenerationBrandStage | null = !isGenerationRoute
    ? null
    : isLaunchFlow
      ? // Launch flow first: at launch the session row is not yet readable
        // (generationView === null) and Convex flips to preview_ready before
        // the iframe loads — the IntroLoader's events own the mark through
        // both windows, so derivation must stay out of the way.
        null
      : generationView === null || sessionStatus === 'failed'
        ? 'shell'
        : sessionStatus === 'preview_ready'
          ? 'shell'
          : 'center'
  const effectiveGenerationStage: GenerationBrandStage =
    generationStage === 'home'
      ? 'home'
      : (derivedGenerationStage ?? generationStage)

  const isGeneration =
    hasFreshGenerationHandoff ||
    isFreshGeneration ||
    isLaunchStarting ||
    effectiveGenerationStage === 'home'
  const isGeneratedShell =
    isGenerationRoute && (!isGeneration || effectiveGenerationStage === 'shell')

  if (!isHome && !isCompact && !isGenerationRoute) return null

  // Badge shows on the homepage only.
  const showPhBadge = isHome

  const logoContent = (
    <>
      <div className="sf-shared-brand-logo__mark">
        <LogoMark />
      </div>
      <span className="sf-shared-brand-logo__wordmark">SHIP FAST</span>
      {showPhBadge && (
        <ProductHuntBadge className="sf-shared-brand-logo__ph-badge sf-shared-brand-logo__ph-badge--home" />
      )}
    </>
  )

  return (
    <div
      className={`sf-shared-brand-logo sf-shared-brand-logo--${
        isHome
          ? isLaunchStarting
            ? `generation-${generationStage}`
            : 'home'
          : isGeneration
            ? `generation-${effectiveGenerationStage}`
            : isGenerationRoute
              ? isDirectShellReady
                ? 'generation-shell-direct'
                : 'generation-shell-direct-pending'
              : 'compact'
      }`}
      data-brand-anchor="shared-brand-logo"
      ref={logoRef}
    >
      {isGeneratedShell ? (
        <Link
          to="/"
          preload="intent"
          className="sf-shared-brand-logo__link"
          aria-label="SHIP FAST home"
        >
          {logoContent}
        </Link>
      ) : !isHome && !isGeneration && !isGenerationRoute ? (
        <Link
          to="/"
          preload="intent"
          viewTransition
          state={marketingHomeReturnState}
          className="sf-shared-brand-logo__link"
          aria-label="SHIP FAST home"
        >
          {logoContent}
        </Link>
      ) : (
        <>
          <div className="sf-shared-brand-logo__link" aria-hidden="true">
            {logoContent}
          </div>
          {isGeneration && effectiveGenerationStage === 'center' ? (
            <>
              {(() => {
                // Read the prompt synchronously from the launch handoff cache
                // so it appears instantly — the user typed it on the previous
                // screen. Fall back to the Convex query only when no cached
                // value exists (e.g. direct entry without a launch handoff).
                const cachedPrompt =
                  isHydrated && generationSessionId
                    ? readGenerationLaunchPrompt(
                        window.sessionStorage,
                        generationSessionId,
                      )
                    : null
                const promptText =
                  (launchPrompt?.sessionId === generationSessionId
                    ? launchPrompt.text
                    : cachedPrompt) ??
                  generationView?.session?.prompt ??
                  null
                return promptText ? (
                  <AnimatedPromptLine text={promptText} />
                ) : null
              })()}
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
