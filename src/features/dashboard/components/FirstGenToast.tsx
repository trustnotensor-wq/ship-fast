import { Dices, Share2, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { RailPromptBox } from '@/features/dashboard/components/RailPromptBox'
import { useCompactViewport } from '@/features/dashboard/hooks/useCompactViewport'
import { ShareBonusPanel } from '@/features/home/components/ShareBonusPanel'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { cn } from '#/lib/utils'

const SEEN_STORAGE_KEY = 'ship-fast:first-gen-toast-seen'
const SHARE_MESSAGE =
  'I just launched my new website with Ship Fast — take a look.'
/**
 * The new site comes first: the share sheet never lands until the visitor
 * has had this long to look at it after the preview reveal.
 */
const SHARE_MIN_DWELL_MS = 6_000
/**
 * Every first-generation surface sits above the dashboard's bottom toolbar
 * row (Edit with AI / Select / Ship) and, on phones, above the docked rail
 * bar (3.5rem + safe area) as well — it never covers those primary actions.
 * On phones that row is lifted 4rem above the rail bar to clear the preview's
 * "Built with Ship Fast" badge.
 * On wider screens it anchors bottom-left of the preview, clear of the side
 * rail on the right.
 */
const SURFACE_POSITION =
  'fixed z-[9998] left-3 bottom-[calc(10.75rem+env(safe-area-inset-bottom))] sm:left-4 sm:bottom-[5.5rem]'

type FirstGenStep = 'hidden' | 'share' | 'generate' | 'collapsed'

const readSeen = (): boolean => {
  try {
    return window.localStorage.getItem(SEEN_STORAGE_KEY) === '1'
  } catch {
    // Storage blocked — show anyway, can't persist dismissal.
    return false
  }
}

const markSeen = (): void => {
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, '1')
  } catch {
    // Storage blocked — non-critical.
  }
}

/**
 * Claims the anonymous +1 share bonus, mirroring the homepage share flow
 * (`claimShareBonus` in usePromptHomeController). Fire-and-forget: the live
 * quota query picks up the new allowance reactively.
 */
const claimAnonymousShareBonus = (platform: string): void => {
  void fetch('/api/share-bonus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform }),
  }).catch(() => undefined)
}

const shareGeneratedSite = async (platform: string, publicUrl: string) => {
  const encodedUrl = encodeURIComponent(publicUrl)
  const encodedMessage = encodeURIComponent(SHARE_MESSAGE)
  const shareUrls: Record<string, string> = {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${SHARE_MESSAGE} ${publicUrl}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    x: `https://twitter.com/intent/tweet?text=${encodedMessage}&url=${encodedUrl}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedMessage}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
  }

  if (platform === 'native' && typeof navigator.share === 'function') {
    await navigator
      .share({ title: 'My new website', text: SHARE_MESSAGE, url: publicUrl })
      .catch(() => undefined)
    return
  }

  const shareUrl = shareUrls[platform]
  if (shareUrl) window.open(shareUrl, '_blank', 'noopener,noreferrer')
}

/**
 * Anonymous first-generation completion flow.
 *
 * - Share: once the deployment is `ready` with a public URL (spec: never
 *   before readiness; no social action shares the Ship Fast homepage), and
 *   never before the visitor has had SHARE_MIN_DWELL_MS with the new site.
 *   Shown at most once per browser (localStorage seen-guard). Sharing claims
 *   the anonymous +1 share bonus. Share, "Skip for now", X, backdrop or
 *   Escape simply close it — nothing else appears over the site. On phones
 *   it arrives collapsed to a small pill (icon + Share + X) so the new site
 *   stays ≥ 60% visible; tapping the pill expands the full sheet.
 * - Go again ("Think that was luck? Go again."): only after the visitor has
 *   refined or edited the site (`siteEdited`, from the server's preview
 *   version), once per page. Its X, backdrop or Escape collapse it to a small
 *   "Go again" pill that reopens it; the pill has its own X.
 * - At most one dashboard overlay at a time: while `suppressed` (the
 *   Edit-with-AI composer, paywall or newsletter dialog is open) nothing
 *   renders; the step resumes once that overlay closes.
 * - Every surface sits above the dashboard's bottom toolbar row (Edit with
 *   AI / Select / Ship) and the phone rail bar, never on top of them.
 */
export function FirstGenToast({
  visible,
  deployReady = false,
  siteEdited = false,
  publicUrl,
  suppressed = false,
}: {
  /** Generation flow completed and the preview reveal finished. */
  visible: boolean
  /** deploymentStatus.status === 'ready' */
  deployReady?: boolean
  /**
   * A refinement or saved edit produced a new preview version of the site
   * (server-backed: the session's latest preview version moved past 1).
   */
  siteEdited?: boolean
  /** Preferred subdomain URL, falling back to the published URL. */
  publicUrl?: string
  /** Another dashboard overlay is open; render nothing until it closes. */
  suppressed?: boolean
}) {
  const { isSignedIn } = useOptionalAuth()
  const [step, setStep] = useState<FirstGenStep>('hidden')
  const [hasDwelled, setHasDwelled] = useState(false)
  const [hasOfferedGoAgain, setHasOfferedGoAgain] = useState(false)
  // Phones open the share prompt collapsed to a pill so the fresh site is
  // never covered on arrival; tapping the pill expands the full sheet.
  const isCompact = useCompactViewport()
  const [shareExpanded, setShareExpanded] = useState(false)

  // The site comes first: the share sheet waits until the visitor has had a
  // moment with their new site instead of landing on top of its first paint.
  useEffect(() => {
    if (!visible || isSignedIn) return
    const timer = window.setTimeout(
      () => setHasDwelled(true),
      SHARE_MIN_DWELL_MS,
    )
    return () => window.clearTimeout(timer)
  }, [visible, isSignedIn])

  useEffect(() => {
    if (!visible || isSignedIn) {
      setStep('hidden')
      return
    }
    // Go again only once the site has been refined or edited, once per page.
    if (siteEdited && !hasOfferedGoAgain) {
      setHasOfferedGoAgain(true)
      setStep('generate')
      return
    }
    // Seen-guard: the share sheet shows at most once per browser, and never
    // replaces a surface that is already up.
    if (step !== 'hidden' || hasOfferedGoAgain || readSeen()) return
    if (hasDwelled && deployReady && publicUrl) {
      markSeen()
      setShareExpanded(!isCompact)
      setStep('share')
    }
  }, [
    visible,
    isSignedIn,
    siteEdited,
    hasOfferedGoAgain,
    step,
    hasDwelled,
    deployReady,
    publicUrl,
    isCompact,
  ])

  const isShown = step !== 'hidden' && !suppressed
  // The collapsed phone pill is not a blocking dialog (no backdrop, the
  // site stays fully interactive), so only the expanded sheet captures
  // Escape.
  const isBlocking =
    isShown && (step === 'generate' || (step === 'share' && shareExpanded))

  // Escape closes the open surface (desktop keyboards; phones use the X or
  // the backdrop).
  useEffect(() => {
    if (!isBlocking) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setStep((current) => (current === 'share' ? 'hidden' : 'collapsed'))
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isBlocking])

  if (!isShown) return null

  const onShareClick = (platform: string) => {
    if (publicUrl) void shareGeneratedSite(platform, publicUrl)
    claimAnonymousShareBonus(platform)
    setStep('hidden')
  }

  if (step === 'collapsed') {
    return (
      <div
        data-testid="first-gen-go-again-pill"
        className={cn(
          SURFACE_POSITION,
          'flex w-auto items-center gap-1 rounded-full border border-white/12 bg-[#0d111b]/92 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl',
        )}
      >
        <button
          type="button"
          onClick={() => setStep('generate')}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
        >
          <Dices className="size-3.5 text-cyan-200" strokeWidth={2.2} />
          Go again
        </button>
        <button
          type="button"
          onClick={() => setStep('hidden')}
          aria-label="Dismiss go again"
          className="grid size-9 place-items-center rounded-full text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
        >
          <X className="size-3.5" strokeWidth={2.2} />
        </button>
      </div>
    )
  }

  // Phones: the share prompt arrives as a compact pill so the new site is
  // never covered on arrival; tapping the pill expands the full sheet.
  if (step === 'share' && !shareExpanded) {
    return (
      <div
        data-testid="first-gen-share-pill"
        className={cn(
          SURFACE_POSITION,
          'flex w-auto items-center gap-1 rounded-full border border-white/12 bg-[#0d111b]/92 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl',
        )}
      >
        <button
          type="button"
          onClick={() => setShareExpanded(true)}
          aria-label="Open share options"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
        >
          <Share2 className="size-3.5 text-cyan-200" strokeWidth={2.2} />
          Share
        </button>
        <button
          type="button"
          onClick={() => setStep('hidden')}
          aria-label="Dismiss share"
          className="grid size-9 place-items-center rounded-full text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
        >
          <X className="size-3.5" strokeWidth={2.2} />
        </button>
      </div>
    )
  }

  // Closing the share sheet ends it; closing go-again leaves its pill.
  const close = () => setStep(step === 'share' ? 'hidden' : 'collapsed')
  const closeButton = (label: string) => (
    <button
      type="button"
      onClick={close}
      aria-label={label}
      className="absolute right-2 top-2 grid size-9 place-items-center rounded-full text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
    >
      <X className="size-4" strokeWidth={2.2} />
    </button>
  )
  // A real element under the sheet: taps on the site happen inside the
  // preview iframe and never reach a document listener in this window.
  const backdrop = (
    <div
      aria-hidden="true"
      data-testid="first-gen-backdrop"
      onClick={close}
      className="fixed inset-0 z-[9997] bg-black/25"
    />
  )

  if (step === 'generate') {
    return (
      <>
        {backdrop}
        <div
          data-testid="first-gen-generate-another"
          role="dialog"
          aria-labelledby="first-gen-generate-title"
          className={cn(
            SURFACE_POSITION,
            'w-[min(420px,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-[#0d111b]/95 p-2 shadow-[0_16px_40px_rgba(0,0,0,0.5)] backdrop-blur-xl',
          )}
        >
          {closeButton('Close go again')}
          <div className="px-3 pb-1 pr-10 pt-2">
            <p
              id="first-gen-generate-title"
              className="text-sm font-semibold text-white"
            >
              Think that was luck? Go again.
            </p>
            <p className="mt-0.5 text-xs text-white/50">
              Your first site is live. Roll the dice on your next idea.
            </p>
          </div>
          <RailPromptBox />
        </div>
      </>
    )
  }

  return (
    <>
      {backdrop}
      <div
        data-testid="first-gen-toast"
        className={cn(
          SURFACE_POSITION,
          'w-[min(460px,calc(100vw-1.5rem))] rounded-2xl border border-cyan-200/20 bg-[#0d111b]/95 p-4 shadow-[0_16px_40px_rgba(0,0,0,0.5),0_0_32px_rgba(34,211,238,0.08)] backdrop-blur-xl max-sm:p-3',
        )}
        role="dialog"
        aria-labelledby="first-gen-share-title"
      >
        {closeButton('Close share')}
        <div className="mb-3 pr-9 max-sm:mb-2">
          <p
            id="first-gen-share-title"
            className="text-base font-semibold text-white max-sm:text-sm"
          >
            You just built a website in seconds. Share the amazement.
          </p>
          <p className="mt-1 text-sm leading-relaxed text-white/55 max-sm:hidden">
            Your site is live — show the world what you just pulled off.
          </p>
        </div>
        <ShareBonusPanel
          visible
          onShareClick={onShareClick}
          label="Share your new website"
          className="border-cyan-200/15 bg-cyan-200/[0.05]"
        />
        <button
          type="button"
          onClick={() => setStep('hidden')}
          className="mt-3 w-full rounded-xl px-3 py-2 text-xs font-semibold text-white/45 transition-colors hover:bg-white/5 hover:text-white/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2 max-sm:mt-1"
        >
          Skip for now
        </button>
      </div>
    </>
  )
}
