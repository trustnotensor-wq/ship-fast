import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
} from 'react'
import { Link, useRouterState } from '@tanstack/react-router'

import { HomeGallerySection } from '@/features/gallery/components/PublicGallery'
import { PromptCharCounter } from '@/components/PromptCharCounter'
import { usePromptHomeController } from '@/features/home/hooks/usePromptHomeController'
import {
  MAX_PROMPT_LENGTH,
  SUBMIT_BTN_DEFAULT_LABEL,
} from '@/lib/home/constants'
import {
  getGenerateCtaLabel,
  getLogoTaglineText,
} from '@/lib/home/prompt-language-labels'
import { getSamplePlaceholders } from '@/lib/home/sample-placeholders'
import { getRandomPrompt } from '@/lib/home/random-prompts'
import {
  isMarketingHomeReturn,
  marketingHomeDepartureState,
} from '@/lib/marketing-home-transition'
import { cn } from '@/lib/utils'
import {
  requestClerkSignIn,
  useOptionalAuth,
} from '@/shared/auth/use-optional-auth'
import { useAuthStatus } from '@/shared/auth/use-auth-status'
import { PaywallDialog } from '@/features/billing/components/PaywallDialog'
import type { RunSubmitOptions } from '@/features/session/services/launch-session'
import { GlassDefs, GlassPillButton } from './GlassPill'
import { ChevronDownIcon, ZapIcon } from './HomeIcons'
import { PrivateGenerationModal } from './PrivateGenerationModal'
import { PromptLanguageDropdown } from './PromptLanguageDropdown'
import {
  formatGenerationTime,
  handleShareClick,
  ShareBonusPanel,
} from './ShareBonusPanel'
import { useReferralCode } from '@/features/referrals/hooks/useReferralCode'
import { useBannerDismissal } from '@/features/home/hooks/useBannerDismissal'
import { WaitlistGate } from './WaitlistGate'
import { RemixPromptLoader } from './RemixPromptLoader'
import { VerticalVelocityStreaks } from './VerticalVelocityStreaks'

type PlaceholderMode = 'typing' | 'holding' | 'deleting'

const normalizeMoodboardUrl = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) return { url: '', error: null }

  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:' || !url.hostname) {
      return { url: '', error: 'Use a public HTTPS website URL.' }
    }
    return { url: url.toString(), error: null }
  } catch {
    return { url: '', error: 'Use a public HTTPS website URL.' }
  }
}

const randomDelay = (min: number, max: number) => (min + max) >> 1

export { GlassDefs, GlassPillButton } from './GlassPill'

export const HomePage = () => {
  const locationState = useRouterState({
    select: (state) => state.location.state,
  })
  const [isMarketingHomeReturnNavigation, setIsMarketingHomeReturnNavigation] =
    useState(false)

  useEffect(() => {
    setIsMarketingHomeReturnNavigation(isMarketingHomeReturn(locationState))
  }, [locationState])
  // One controller: it owns the prompt, the language, and the single
  // classification both of them read. Calling the language hook separately here
  // would open a second observer on the same query and let the language the
  // picker shows drift from the language the submit actually sends.
  const {
    anonQuotaExhausted,
    canSubmit,
    claimShareBonus,
    errorAction,
    errorMessage,
    clearError,
    isSubmitting,
    allLanguageOptions,
    languageOptions,
    languageRowVisible,
    languageDetecting,
    preferredLanguage,
    prompt,
    quotaRemaining,
    selectLanguage,
    setPrompt,
    shareBonusClaimed,
    shareSessionInfo,
    submitPrompt,
  } = usePromptHomeController()
  const { isSignedIn } = useOptionalAuth()
  const { hasPro, isAdmin } = useAuthStatus()
  const [makePrivate] = useState(false)
  const [privateModalOpen, setPrivateModalOpen] = useState(false)
  const [paywallOpen, setPaywallOpen] = useState(false)
  const [moodboardOpen, setMoodboardOpen] = useState(false)
  const [moodboardUrl, setMoodboardUrl] = useState('')
  const [moodboardUrlError, setMoodboardUrlError] = useState<string | null>(
    null,
  )
  // Closes the share panel instantly when a social media button is clicked,
  // without permanently dismissing the banner (the X button does that via
  // useBannerDismissal). The live Convex query will update
  // `quotaShareBonusClaimed` shortly, which hides the panel via
  // `!shareBonusClaimed` — this local state just bridges the gap.
  const [sharePanelHidden, setSharePanelHidden] = useState(false)
  // Stores the submission that was blocked by the paywall so it can be
  // re-triggered automatically after the user upgrades to Pro.
  const pendingSubmissionRef = useRef<RunSubmitOptions | null>(null)

  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const [placeholderLength, setPlaceholderLength] = useState(0)
  const [placeholderMode, setPlaceholderMode] =
    useState<PlaceholderMode>('typing')
  const [promptFocused, setPromptFocused] = useState(false)
  const placeholderInitialRef = useRef(true)
  const [submitCtaShaking, setSubmitCtaShaking] = useState(false)
  const { code: referralCode } = useReferralCode()
  const promptFormRef = useRef<HTMLFormElement | null>(null)
  const devRandomLaunchTimerRef = useRef<number | null>(null)
  const readyCtaRef = useRef<HTMLDivElement | null>(null)

  const samplePlaceholders = useMemo(
    () => getSamplePlaceholders(preferredLanguage),
    [preferredLanguage],
  )
  const placeholderText =
    samplePlaceholders[placeholderIndex % samplePlaceholders.length]
  const visiblePlaceholder = useMemo(
    () => placeholderText.slice(0, placeholderLength),
    [placeholderLength, placeholderText],
  )
  const submitCtaLabel = languageRowVisible
    ? getGenerateCtaLabel(preferredLanguage)
    : SUBMIT_BTN_DEFAULT_LABEL
  const [isClient, setIsClient] = useState(false)
  useEffect(() => {
    setIsClient(true)
  }, [])
  const logoTagline = languageRowVisible
    ? getLogoTaglineText(preferredLanguage)
    : ''

  const promptCaption =
    isClient && (prompt.length > 0 || promptFocused)
      ? 'My prompt'
      : 'Try a prompt like'

  const handlePromptChange = useCallback(
    (value: string) => setPrompt(value),
    [setPrompt],
  )

  const handleMoodboardUrlChange = useCallback((value: string) => {
    setMoodboardUrl(value)
    setMoodboardUrlError(normalizeMoodboardUrl(value).error)
  }, [])

  const launchRandomGeneration = useCallback(() => {
    if (devRandomLaunchTimerRef.current !== null) return
    // Mirror the pre-submit gates in handleSubmit so the random button opens
    // the paywall immediately for exhausted users instead of firing a wasted
    // server request (and, for anonymous users, never surfacing a paywall at
    // all since their quota is tracked client-side in localStorage).
    if (isSignedIn && quotaRemaining === 0) {
      setPaywallOpen(true)
      return
    }
    if (anonQuotaExhausted) {
      setPaywallOpen(true)
      return
    }
    const randomPrompt = getRandomPrompt()
    setPrompt(randomPrompt)
    window.dispatchEvent(
      new CustomEvent('ship-fast:random-generation-state', {
        detail: 'busy',
      }),
    )
    devRandomLaunchTimerRef.current = window.setTimeout(() => {
      devRandomLaunchTimerRef.current = null
      void submitPrompt({ prompt: randomPrompt }).finally(() => {
        window.dispatchEvent(
          new CustomEvent('ship-fast:random-generation-state', {
            detail: 'idle',
          }),
        )
      })
    }, 1000)
  }, [anonQuotaExhausted, isSignedIn, quotaRemaining, setPrompt, submitPrompt])

  useEffect(() => {
    return () => {
      if (devRandomLaunchTimerRef.current !== null) {
        window.clearTimeout(devRandomLaunchTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const handleRandomGeneration = () => {
      launchRandomGeneration()
    }
    window.addEventListener(
      'ship-fast:random-generation',
      handleRandomGeneration,
    )
    return () =>
      window.removeEventListener(
        'ship-fast:random-generation',
        handleRandomGeneration,
      )
  }, [launchRandomGeneration])

  useEffect(() => {
    const actionRow = readyCtaRef.current
    if (!canSubmit || actionRow === null) return

    let timeout: number | undefined
    let step = 0
    const moveOrb = () => {
      const orbFootprint = 31
      const maxX = Math.max(0, actionRow.clientWidth - orbFootprint)
      const maxY = Math.max(0, actionRow.clientHeight - orbFootprint)
      const xRatio = (Math.sin(step * 0.7) + 1) / 2
      const yRatio = (Math.cos(step * 0.5) + 1) / 2
      actionRow.style.setProperty(
        '--prompt-orb-left',
        `${Math.round(xRatio * maxX)}px`,
      )
      actionRow.style.setProperty(
        '--prompt-orb-top',
        `${Math.round(yRatio * maxY)}px`,
      )
      actionRow.style.setProperty(
        '--prompt-orb-rotate',
        `${Math.round(-22 + ((step * 13) % 48))}deg`,
      )
      actionRow.style.setProperty(
        '--prompt-orb-opacity',
        (0.24 + ((step * 7) % 24) / 100).toFixed(2),
      )
      step += 1
      timeout = window.setTimeout(moveOrb, 3200)
    }

    moveOrb()
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout)
    }
  }, [canSubmit])

  useEffect(() => {
    if (typeof window === 'undefined') return
    document.body.classList.add('sf-launch-homepage')

    return () => {
      document.body.classList.remove('sf-launch-homepage')
    }
  }, [])

  // Focus the prompt input after hydration. Replaces the autoFocus prop on
  // the textarea, which caused a hydration mismatch: React renders
  // autofocus="" on the server but handles it programmatically on the
  // client (no autofocus attribute in the DOM), so the server/client
  // attributes didn't match.
  useEffect(() => {
    document.getElementById('prompt-input')?.focus()
  }, [])

  // Restored from the original Ship Fast homepage animation:
  // type, hold, rapidly delete, then advance to the next translated prompt.
  useEffect(() => {
    if (prompt || promptFocused) return

    const fullText =
      samplePlaceholders[placeholderIndex % samplePlaceholders.length]
    if (placeholderMode === 'typing') {
      if (placeholderLength < fullText.length) {
        const delay =
          placeholderLength === 0
            ? placeholderInitialRef.current
              ? 320
              : 260
            : randomDelay(16, 30)
        placeholderInitialRef.current = false
        const timeout = window.setTimeout(
          () => setPlaceholderLength((length) => length + 1),
          delay,
        )
        return () => window.clearTimeout(timeout)
      }

      const timeout = window.setTimeout(() => {
        setPlaceholderMode('holding')
      }, 1800)
      return () => window.clearTimeout(timeout)
    }

    if (placeholderMode === 'holding') {
      const timeout = window.setTimeout(() => {
        setPlaceholderMode('deleting')
      }, 640)
      return () => window.clearTimeout(timeout)
    }

    if (placeholderLength > 0) {
      const timeout = window.setTimeout(
        () => setPlaceholderLength((length) => Math.max(0, length - 1)),
        randomDelay(10, 18),
      )
      return () => window.clearTimeout(timeout)
    }

    const timeout = window.setTimeout(() => {
      setPlaceholderIndex((index) => (index + 1) % samplePlaceholders.length)
      setPlaceholderMode('typing')
      setPlaceholderLength(1)
    }, 260)
    return () => window.clearTimeout(timeout)
  }, [
    placeholderIndex,
    placeholderLength,
    placeholderMode,
    prompt,
    promptFocused,
    samplePlaceholders,
  ])

  // Reset typewriter when language changes so the new language's
  // first placeholder types in from scratch.
  useEffect(() => {
    setPlaceholderIndex(0)
    setPlaceholderLength(0)
    setPlaceholderMode('typing')
    placeholderInitialRef.current = true
  }, [preferredLanguage])

  useEffect(() => {
    if (!privateModalOpen) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPrivateModalOpen(false)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [privateModalOpen])

  // Pulse the submit CTA whenever the effective language changes (either from
  // auto-detect settling or a manual pick). Skips the initial mount.
  const previousLanguageRef = useRef(preferredLanguage)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (previousLanguageRef.current === preferredLanguage) return
    previousLanguageRef.current = preferredLanguage
    setSubmitCtaShaking(false)
    const frame = window.requestAnimationFrame(() => setSubmitCtaShaking(true))
    return () => window.cancelAnimationFrame(frame)
  }, [preferredLanguage])

  useEffect(() => {
    if (!languageRowVisible) setSubmitCtaShaking(false)
  }, [languageRowVisible])

  // Track whether the user explicitly closed the paywall. When true, the
  // `errorAction === 'upgrade'` effect below clears the error instead of
  // reopening the dialog — preventing the close→reopen race that previously
  // trapped the user in an un-dismissible paywall.
  const paywallUserClosedRef = useRef(false)

  // When the server rejects a free user's generation with a quota/upgrade
  // error, open the paywall modal instead of rendering an inline "Upgrade to
  // Pro" link in the error block. Stash the prompt so it auto-resumes after
  // the user upgrades to Pro. If the user already closed the paywall, clear
  // the error instead of reopening.
  useEffect(() => {
    if (errorAction !== 'upgrade' || paywallOpen) return
    if (paywallUserClosedRef.current) {
      paywallUserClosedRef.current = false
      clearError()
      return
    }
    pendingSubmissionRef.current = { prompt }
    setPaywallOpen(true)
  }, [errorAction, prompt, paywallOpen, clearError])

  // When the user completes sign-in (not just Pro activation) — e.g. via the
  // paywall's "Sign up free" option — close the paywall and resubmit the
  // stashed prompt through the normal submit path. The server quota gate
  // still applies: a fresh free account has a higher daily allowance, so the
  // resubmission normally succeeds; if it doesn't, the server's quota error
  // reopens the paywall via the `errorAction === 'upgrade'` effect above.
  const wasSignedInRef = useRef(isSignedIn)
  useEffect(() => {
    const wasSignedIn = wasSignedInRef.current
    wasSignedInRef.current = isSignedIn
    if (!isSignedIn || wasSignedIn) return
    const pending = pendingSubmissionRef.current
    if (pending === null) return
    pendingSubmissionRef.current = null
    setPaywallOpen(false)
    void submitPrompt(pending)
  }, [isSignedIn, submitPrompt])

  // Compute localPreview after hydration only — reading window.location
  // during render is a server/client branch that causes hydration mismatch.
  const [localPreview, setLocalPreview] = useState(false)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    setLocalPreview(
      new URLSearchParams(window.location.search).has('share-preview'),
    )
  }, [])
  const { dismissed: sharePanelDismissed, dismiss: dismissSharePanel } =
    useBannerDismissal('share-bonus-panel')
  const showSharePanel =
    !hasPro &&
    !isAdmin &&
    !shareBonusClaimed &&
    (errorAction === 'share' || localPreview) &&
    !sharePanelDismissed &&
    !sharePanelHidden
  const hasLanguageChoice =
    languageOptions.length > 1 ||
    (languageOptions.length === 1 &&
      !languageOptions[0]?.[0].toLowerCase().startsWith('en'))
  const showLanguagePicker = languageRowVisible && hasLanguageChoice

  const onShareClick = (platform: string) => {
    // Close the panel instantly for visual feedback. The live Convex query
    // will update `quotaShareBonusClaimed` shortly, which hides the panel
    // permanently via `!shareBonusClaimed`.
    setSharePanelHidden(true)
    // Open the share dialog and claim the bonus (with platform) in the
    // background. The server records which platform was used.
    // Pass the deployed site URL + generation time so the share message
    // links to the actual generated site.
    void handleShareClick(
      platform,
      claimShareBonus,
      referralCode,
      preferredLanguage,
      shareSessionInfo?.url ?? null,
      formatGenerationTime(shareSessionInfo?.elapsed ?? null),
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const formData = new FormData(event.currentTarget)
    const normalizedMoodboardUrl = normalizeMoodboardUrl(moodboardUrl)
    if (normalizedMoodboardUrl.error) {
      setMoodboardUrlError(normalizedMoodboardUrl.error)
      setMoodboardOpen(true)
      return
    }
    const submissionArgs: RunSubmitOptions = {
      prompt: String(formData.get('prompt') ?? prompt),
      ...(normalizedMoodboardUrl.url
        ? { designReferenceUrl: normalizedMoodboardUrl.url }
        : {}),
      makePrivate: makePrivate || undefined,
    }

    // Authed free users with zero quota: open paywall instead of hitting the
    // server error round-trip. Stash the submission so it auto-resumes
    // after the user upgrades to Pro.
    if (isSignedIn && quotaRemaining === 0) {
      pendingSubmissionRef.current = submissionArgs
      setPaywallOpen(true)
      return
    }

    // Anonymous users exhausted their daily quota (tracked locally in
    // localStorage): open paywall without any server call.
    if (anonQuotaExhausted) {
      pendingSubmissionRef.current = submissionArgs
      setPaywallOpen(true)
      return
    }

    void submitPrompt(submissionArgs)
    // `preferredLanguage` is deliberately not read back out of the form: the
    // controller already holds it, and re-reading it here is how the
    // speculative draft and the submitted session ended up with different
    // fingerprints — and so with two sessions instead of one.
  }

  const handlePromptKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  const handleHeroCardPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const card = event.currentTarget
    const rect = card.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * 100
    const y = ((event.clientY - rect.top) / rect.height) * 100
    card.style.setProperty(
      '--hero-glow-x',
      `${Math.max(0, Math.min(100, x)).toFixed(1)}%`,
    )
    card.style.setProperty(
      '--hero-glow-y',
      `${Math.max(0, Math.min(100, y)).toFixed(1)}%`,
    )
  }

  const handleHeroCardPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--hero-glow-x', '30%')
    event.currentTarget.style.setProperty('--hero-glow-y', '20%')
  }

  const handleFooterHomeClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Compute the footer year after hydration to avoid a server/client
  // mismatch when the server and client are in different timezones around
  // a year boundary.
  const [footerYear, setFooterYear] = useState<number | null>(null)
  useEffect(() => {
    setFooterYear(new Date().getFullYear())
  }, [])

  // The launch state has to reach the app chrome, not just this page's own
  // subtree. The fixed top nav (`TopActions`) is rendered by the root route
  // (src/routes/__root.tsx) as a *sibling* of this route's outlet, so a class
  // on this component's root div can never match it — the `.sf-home-launching
  // [aria-label='Primary']` handoff rule silently stopped applying when the nav
  // moved to the root layout. Publish the state on <body> the same way
  // MarketingShell publishes `sf-marketing-page`, and drop it when the launch
  // ends or the route unmounts.
  useEffect(() => {
    if (!isSubmitting) return
    document.body.classList.add('sf-home-launching')
    return () => {
      document.body.classList.remove('sf-home-launching')
    }
  }, [isSubmitting])

  return (
    <div
      className={cn(
        'flex min-h-screen w-full flex-col overflow-x-hidden text-[#f0f0f5]',
        isMarketingHomeReturnNavigation && 'sf-marketing-home-return',
      )}
    >
      <div
        className={cn(
          'sf-home-launch-surface',
          isSubmitting && 'sf-home-launch-surface--visible',
        )}
        aria-hidden="true"
      />
      <GlassDefs />
      <RemixPromptLoader />

      <PrivateGenerationModal
        isOpen={privateModalOpen}
        onClose={() => setPrivateModalOpen(false)}
      />

      <div className="hidden" id="wappalyzer-banner">
        Sorry, Wappalyzer won't help you this time
      </div>

      {/* Named landmark: assistive technology needs a way past the backdrop
          and the top actions to the page's own content. */}
      <main
        className={cn(
          'w-full flex-1',
          isMarketingHomeReturnNavigation && 'sf-marketing-home-return-content',
        )}
      >
        <div className="relative z-[4] mx-auto flex w-[min(1200px,calc(100%_-_48px))] max-w-[1200px] min-w-0 flex-col items-stretch p-0 max-[1100px]:w-[min(760px,calc(100%_-_48px))] max-[760px]:w-[calc(100%_-_24px)]">
          <h1 className="sr-only">Ship Fast - AI website generator</h1>
          <p
            className={cn(
              'logo-tagline absolute left-0 top-[108px] z-[14] m-0 text-center font-mono text-xs uppercase tracking-[0.18em] text-white/45 max-[760px]:top-[82px]',
              logoTagline && 'logo-tagline--in',
            )}
            id="logo-tagline"
            aria-live="polite"
            aria-hidden={!logoTagline}
          >
            {logoTagline}
          </p>

          <section
            className="relative grid min-h-0 w-full grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-start justify-center gap-[clamp(28px,2.6vw,44px)] overflow-visible rounded-none bg-transparent pt-[clamp(82px,7vw,102px)] pr-[clamp(42px,3.4vw,58px)] pb-[clamp(18px,2vw,28px)] pl-0 isolate max-[1100px]:grid-cols-1 max-[1100px]:pt-24 max-[1100px]:pr-0 max-[760px]:rounded-[22px] max-[760px]:p-[22px]"
            aria-label="Print your mind in seconds"
          >
            <div className="relative z-[4] flex w-full flex-col items-start justify-start pt-[clamp(34px,3vw,44px)] text-left max-[1100px]:items-center max-[1100px]:pt-0 max-[1100px]:text-center max-[760px]:pt-[92px]">
              <p className="m-0 mb-[18px] font-mono text-xs font-bold uppercase tracking-[0.16em] text-[#26e7ff] [text-shadow:0_0_18px_rgba(38,231,255,0.48)]">
                Prompt. Generate. Launch.
              </p>
              <h2 className="m-0 max-w-full text-balance font-sans text-[clamp(22px,2.4vw,34px)] font-semibold leading-[1.12] tracking-[-0.02em] text-[rgba(221,236,255,0.92)] [text-shadow:0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(255,255,255,0.1),0_12px_32px_rgba(0,0,0,0.38)] max-[760px]:text-[clamp(20px,5.5vw,28px)]">
                Print your mind
                <br />
                in seconds
              </h2>
            </div>

            <div className="relative z-[1] flex min-h-0 w-full flex-col items-stretch justify-start">
              <div className="relative z-[8] mx-auto flex w-full max-w-none flex-col gap-0 max-[1100px]:w-[min(100%,680px)]">
                <WaitlistGate>
                  <div
                    className={cn(
                      'hero-card launch-prompt-card relative isolate w-full overflow-hidden rounded-[26px] bg-[linear-gradient(145deg,rgba(7,15,38,0.78),rgba(4,6,18,0.62)),radial-gradient(circle_at_50%_0%,rgba(38,231,255,0.2),transparent_32rem)] p-px shadow-[0_0_0_1px_rgba(38,231,255,0.26),0_0_0_5px_rgba(38,231,255,0.04),0_24px_70px_rgba(0,0,0,0.42),0_0_70px_rgba(32,136,255,0.18)] backdrop-blur-[22px] backdrop-saturate-[1.6] before:pointer-events-none before:absolute before:inset-[-1px] before:z-0 before:rounded-[inherit] before:bg-[radial-gradient(ellipse_82%_70%_at_50%_0%,rgba(38,231,255,0.24),transparent_58%),linear-gradient(120deg,rgba(38,231,255,0.28),transparent_24%,rgba(223,53,255,0.2)_76%,transparent)] before:opacity-70 after:pointer-events-none after:absolute after:bottom-0 after:left-[6%] after:right-[6%] after:z-[1] after:h-px after:bg-[linear-gradient(90deg,transparent,rgba(38,231,255,0.66),rgba(223,53,255,0.55),transparent)]',
                      isMarketingHomeReturnNavigation &&
                        'sf-marketing-home-return-form',
                    )}
                    id="hero-card"
                    onPointerMove={handleHeroCardPointerMove}
                    onPointerLeave={handleHeroCardPointerLeave}
                  >
                    <div className="hero-card-inner relative z-[2] min-w-0 overflow-hidden rounded-[25px] bg-transparent p-[clamp(22px,2.1vw,30px)]">
                      <form
                        id="prompt-form"
                        className="flex w-full min-w-0 flex-col gap-[11px]"
                        onSubmit={handleSubmit}
                        ref={promptFormRef}
                      >
                        <label className="sr-only" htmlFor="prompt-input">
                          Describe the website you want to build
                        </label>
                        <div className="relative w-full [--prompt-caption-block:calc(11px*1.25)] [--prompt-caption-gap:8px] [--prompt-inset-bottom:48px] [--prompt-inset-top:16px] [--prompt-inset-x:16px] [--prompt-text-start:calc(var(--prompt-inset-top)+var(--prompt-caption-block)+var(--prompt-caption-gap))]">
                          <textarea
                            className="min-h-[calc(var(--prompt-text-start)+var(--prompt-inset-bottom)+1.6em*3+2px)] w-full resize-y rounded-[var(--radius-lg)] border border-[rgba(38,231,255,0.2)] bg-[rgba(0,8,22,0.72)] px-[var(--prompt-inset-x)] pt-[var(--prompt-text-start)] pb-[var(--prompt-inset-bottom)] font-sans text-[15px] leading-[1.6] text-[#f6fdff] caret-[var(--accent-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_-22px_70px_rgba(32,136,255,0.08)] outline-none transition-all duration-300 placeholder:text-transparent hover:border-[rgba(38,231,255,0.62)] focus:border-[rgba(38,231,255,0.62)] focus:shadow-[0_0_0_3px_rgba(38,231,255,0.11),0_0_35px_rgba(38,231,255,0.13),inset_0_-22px_70px_rgba(32,136,255,0.1)]"
                            id="prompt-input"
                            name="prompt"
                            // LogRocket masks every input by default (see
                            // logrocket-privacy.ts). This field is explicitly
                            // opted in so prompts stay visible in replays —
                            // the intent of ba3a8cf0c — without capturing
                            // sign-in fields, emails or names.
                            data-public
                            data-gramm="false"
                            placeholder=""
                            autoComplete="off"
                            required
                            rows={3}
                            maxLength={MAX_PROMPT_LENGTH}
                            value={prompt}
                            onBlur={() => setPromptFocused(false)}
                            onChange={(event) => {
                              handlePromptChange(event.currentTarget.value)
                            }}
                            onFocus={() => setPromptFocused(true)}
                            onKeyDown={handlePromptKeyDown}
                          />
                          <div
                            className="pointer-events-none absolute bottom-[var(--prompt-inset-bottom)] left-[var(--prompt-inset-x)] right-[var(--prompt-inset-x)] top-[var(--prompt-inset-top)] flex flex-col items-start gap-[var(--prompt-caption-gap)] text-left transition-opacity duration-200"
                            id="prompt-placeholder"
                            aria-hidden="true"
                          >
                            <span className="block font-sans text-[11px] font-semibold uppercase leading-[1.25] tracking-[0.1em] text-[rgba(38,231,255,0.88)]">
                              {promptCaption}
                            </span>
                            {!prompt && !promptFocused ? (
                              <span className="block max-h-[calc(1.6em*3)] max-w-full overflow-hidden text-[15px] leading-[1.6] text-[rgba(219,237,255,0.48)] [mask-image:linear-gradient(180deg,#000_70%,transparent)]">
                                <span id="prompt-placeholder-text">
                                  {visiblePlaceholder}
                                </span>
                                <span className="ml-0.5 inline-block h-5 w-px animate-pulse bg-cyan-200/60 align-middle" />
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div
                          className={cn(
                            // Phones wrap the row instead of squeezing the
                            // Moodboard card to a sliver next to the language
                            // picker and Generate.
                            'relative isolate mt-1.5 flex w-full items-start justify-end gap-3 max-[760px]:flex-wrap',
                            canSubmit && 'prompt-cta-ready',
                          )}
                          ref={readyCtaRef}
                        >
                          <div
                            className={cn(
                              'flex min-h-12 min-w-0 max-w-[min(100%,460px)] grow basis-auto flex-col overflow-hidden rounded-2xl border backdrop-blur-md transition-all duration-300 max-[760px]:min-w-[8.5rem]',
                              // On a phone an open panel, or a visible
                              // language picker, gives Moodboard its own
                              // full-width row; picker + Generate sit below.
                              (moodboardOpen || showLanguagePicker) &&
                                'max-[760px]:max-w-full max-[760px]:basis-full',
                              moodboardOpen
                                ? 'border-cyan-300/40 bg-cyan-300/[0.07] text-cyan-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_22px_rgba(38,231,255,0.16),0_8px_24px_rgba(0,0,0,0.22)]'
                                : 'border-white/10 bg-white/[0.04] text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_4px_14px_rgba(0,0,0,0.18)] hover:border-white/20 hover:bg-white/[0.07] hover:text-white/85',
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => setMoodboardOpen((open) => !open)}
                              aria-expanded={moodboardOpen}
                              aria-controls="moodboard-panel"
                              className={cn(
                                'group flex w-full flex-1 items-center gap-2 px-3.5 py-2 text-[12px] font-medium tracking-[0.02em] transition-colors duration-300',
                              )}
                            >
                              <span className="whitespace-nowrap">
                                Moodboard
                              </span>
                              <ChevronDownIcon
                                className={cn(
                                  'ml-auto transition-transform duration-300',
                                  moodboardOpen
                                    ? 'rotate-180 text-cyan-200/80'
                                    : 'text-white/35 group-hover:text-white/60',
                                )}
                              />
                            </button>
                            <div
                              id="moodboard-panel"
                              aria-hidden={!moodboardOpen}
                              className={cn(
                                'grid transition-[grid-template-rows,opacity] duration-300 ease-in-out',
                                moodboardOpen
                                  ? 'grid-rows-[1fr] opacity-100'
                                  : 'grid-rows-[0fr] opacity-0',
                              )}
                            >
                              <div className="grid min-h-0 gap-2.5 overflow-hidden px-3 pb-0.5 pt-0.5">
                                <p className="m-0 text-xs leading-relaxed text-white/45">
                                  Paste a public website to guide the visual
                                  direction. We extract its aesthetic and
                                  layout, then build an original site for your
                                  brief.
                                </p>
                                <label className="grid gap-1 text-[11px] font-medium text-white/60">
                                  Website URL
                                  <input
                                    className="min-h-10 w-full rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-white outline-none transition-colors placeholder:text-white/35 focus:border-cyan-300/50"
                                    id="moodboard-url"
                                    name="moodboard-url"
                                    type="url"
                                    inputMode="url"
                                    autoComplete="url"
                                    value={moodboardUrl}
                                    onChange={(event) =>
                                      handleMoodboardUrlChange(
                                        event.currentTarget.value,
                                      )
                                    }
                                    placeholder="https://example.com"
                                    aria-describedby="moodboard-url-status"
                                  />
                                </label>
                                <p
                                  className={cn(
                                    'm-0 pb-3 text-[11px] leading-relaxed',
                                    moodboardUrlError
                                      ? 'text-rose-300'
                                      : 'text-cyan-100/65',
                                  )}
                                  id="moodboard-url-status"
                                  role={moodboardUrlError ? 'alert' : undefined}
                                >
                                  {moodboardUrlError
                                    ? moodboardUrlError
                                    : moodboardUrl.trim()
                                      ? 'Website reference ready for server-side analysis.'
                                      : 'Optional — use a site you have rights to reference.'}
                                </p>
                              </div>
                            </div>
                          </div>
                          <div
                            className={cn(
                              'prompt-language-slot',
                              showLanguagePicker
                                ? 'prompt-language-slot--visible'
                                : 'prompt-language-slot--hidden',
                            )}
                          >
                            <PromptLanguageDropdown
                              name="prompt-language"
                              value={preferredLanguage}
                              options={languageOptions}
                              searchOptions={allLanguageOptions}
                              onSelect={selectLanguage}
                              detecting={languageDetecting}
                              className="homepage-language-select"
                            />
                          </div>
                          <GlassPillButton
                            type="submit"
                            className={cn(
                              'submit-btn shrink-0 min-h-11 px-[22px] py-2.5 text-sm font-extrabold text-[#00121a] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_0_34px_rgba(38,231,255,0.22),0_16px_34px_rgba(0,0,0,0.34)] disabled:text-[rgba(230,248,255,0.46)] max-[760px]:w-[52px] max-[760px]:min-w-[52px] max-[760px]:px-0',
                              canSubmit &&
                                'bg-[linear-gradient(135deg,#6dfbff_0%,#25dff5_45%,#38a8ff_100%)] !shadow-[0_0_0_1px_rgba(255,255,255,0.5)_inset,0_16px_34px_rgba(0,0,0,0.34)]',
                              isSubmitting && 'opacity-70',
                              submitCtaShaking && 'submit-btn--cta-shake',
                            )}
                            id="submit-btn"
                            ariaLabel={submitCtaLabel}
                            disabled={!canSubmit}
                            onAnimationEnd={() => setSubmitCtaShaking(false)}
                            decoration={
                              canSubmit ? (
                                <VerticalVelocityStreaks />
                              ) : undefined
                            }
                          >
                            <span className="relative z-[1] inline-flex items-center gap-2">
                              <ZapIcon />
                              <span className="btn-label max-[760px]:hidden">
                                {submitCtaLabel}
                              </span>
                              <div
                                className={cn(
                                  'hidden size-4 animate-spin rounded-full border-2 border-white/20 border-t-white',
                                  isSubmitting && 'block',
                                )}
                              />
                            </span>
                          </GlassPillButton>
                        </div>
                        <div
                          className={cn(
                            'relative flex max-w-full flex-wrap items-center gap-4 rounded-xl px-4 py-3 text-sm',
                            errorAction === 'sign-in' || errorAction === 'share'
                              ? 'border-cyan-300/25 bg-cyan-300/[0.07] text-cyan-100/90'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300',
                            !errorMessage && 'hidden',
                            errorMessage && 'mr-auto',
                          )}
                          id="prompt-policy-block"
                          role="alert"
                          aria-live="assertive"
                          hidden={!errorMessage || errorAction === 'upgrade'}
                        >
                          <span className="block leading-relaxed">
                            {errorAction === 'share' && errorMessage
                              ? `You're on a roll! ${errorMessage}`
                              : errorMessage}
                          </span>
                          {errorAction === 'sign-in' ? (
                            <GlassPillButton
                              className="min-h-10 px-5 py-0 font-sans text-[13px] font-bold text-[#00121a] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_0_24px_rgba(38,231,255,0.22),0_12px_28px_rgba(0,0,0,0.3)] bg-[linear-gradient(135deg,#6dfbff_0%,#25dff5_45%,#38a8ff_100%)]"
                              onClick={requestClerkSignIn}
                            >
                              Sign in for 2 more free generations
                            </GlassPillButton>
                          ) : null}
                        </div>
                        <div className="mt-1.5 flex w-full flex-wrap items-center justify-between gap-3">
                          <PromptCharCounter
                            count={prompt.length}
                            className="mr-auto self-center"
                          />
                        </div>
                      </form>

                      <ShareBonusPanel
                        visible={showSharePanel}
                        onShareClick={onShareClick}
                        referralCode={referralCode}
                        className="mt-3 w-full"
                        onDismiss={() => {
                          // Instant local hide — doesn't depend on the
                          // async banner-dismissal network call.
                          setSharePanelHidden(true)
                          void dismissSharePanel()
                          // Clear the 'share' error action so the panel
                          // doesn't re-trigger on the next render.
                          clearError()
                        }}
                      />
                    </div>
                  </div>
                </WaitlistGate>
              </div>
            </div>
          </section>

          <div
            className={cn(
              isMarketingHomeReturnNavigation &&
                'sf-marketing-home-return-gallery',
            )}
          >
            <HomeGallerySection />
          </div>
        </div>
      </main>

      <footer className="sf-home-footer relative z-[1] mx-auto mb-8 flex w-[min(1160px,calc(100%_-_48px))] flex-wrap items-center justify-between gap-5 rounded-[20px] border border-white/6 bg-[linear-gradient(145deg,rgba(255,255,255,0.06),rgba(255,255,255,0.015))] px-7 py-[22px] shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_24px_80px_rgba(0,0,0,0.2),0_0_60px_rgba(100,80,200,0.04)] backdrop-blur-[20px] max-[720px]:w-[min(100%,calc(100%_-_32px))] max-[720px]:flex-col max-[720px]:items-start max-[720px]:gap-4">
        <span className="font-mono text-[13px] tracking-[0.12em] text-[#97a0b0]">
          SHIP FAST © {footerYear ?? ''}
        </span>
        <nav
          className="flex flex-wrap items-center gap-5 [&_a]:text-[13px] [&_a]:text-[#97a0b0] [&_a]:transition-colors hover:[&_a]:text-[#EDEDEF]"
          aria-label="Footer links"
        >
          <a href="/" onClick={handleFooterHomeClick}>
            Home
          </a>
          <Link
            to="/pricing"
            viewTransition
            state={marketingHomeDepartureState}
          >
            Pricing
          </Link>
          <Link to="/about" viewTransition state={marketingHomeDepartureState}>
            About
          </Link>
          <Link
            to="/privacy"
            viewTransition
            state={marketingHomeDepartureState}
          >
            Privacy
          </Link>
          <Link to="/terms" viewTransition state={marketingHomeDepartureState}>
            Terms
          </Link>
        </nav>
      </footer>

      <noscript>
        <div className="fixed inset-x-4 bottom-4 z-[300] rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
          JavaScript is required for generation, but the homepage metadata is
          still rendered on the server.
        </div>
      </noscript>

      <PaywallDialog
        open={paywallOpen}
        onOpenChange={(open) => {
          if (!open) paywallUserClosedRef.current = true
          setPaywallOpen(open)
        }}
        featureLabel="Unlimited generations"
        onProActivated={() => {
          const pending = pendingSubmissionRef.current
          pendingSubmissionRef.current = null
          if (pending) void submitPrompt(pending)
        }}
      />
    </div>
  )
}
