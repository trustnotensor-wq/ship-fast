import { useCanGoBack, useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect } from 'react'
import { Crown, Eye, EyeOff } from 'lucide-react'
import { startViewTransition } from '@/lib/view-transition'
import {
  captureLogRocketException,
  trackLogRocketEvent,
} from '@/features/logrocket/client/logrocket-init'
import { cn } from '#/lib/utils'
import { useMissingProjectActions } from '@/features/dashboard/hooks/useMissingProjectActions'

export const railRowClass =
  'group relative flex w-full items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-white/8 bg-white/[0.04] px-3 py-[11px] text-left text-[13px] font-medium text-[#ededf0] transition-[background,border-color,transform,box-shadow] duration-150 hover:-translate-y-px hover:border-white/15 hover:bg-white/[0.075] hover:text-white'

export const railIconClass =
  'grid size-[22px] shrink-0 place-items-center rounded-[7px] border border-white/8 bg-white/[0.05] text-white/72 transition-[background,border-color,color,transform] duration-150 group-hover:-translate-y-0.5 group-hover:border-white/16 group-hover:bg-white/10 group-hover:text-white'

export const premiumBadgeClass =
  'grid size-5 shrink-0 place-items-center rounded-md bg-[linear-gradient(135deg,#f5d0a8_0%,#e8b86d_100%)] text-[#0a0a0b] outline-none focus-visible:shadow-[0_0_0_2px_rgba(232,184,109,0.45)]'

export const stateBadgeClass =
  'shrink-0 rounded-md border border-white/12 bg-black/30 px-1.5 py-[3px] font-mono text-[9px] font-bold leading-none tracking-[0.04em] text-white/60'

/**
 * Single section-heading style for the site-tools rail. Every group in the rail
 * ("Edit", "Publish", "Visibility") uses it so the rail reads as one ladder of
 * sections instead of a stack of unrelated widgets.
 */
export const railSectionLabelClass =
  'px-1 font-mono text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-white/42'

type VisibilityToggleProps = {
  isPrivate: boolean
  isPro: boolean
  isAdmin: boolean
  disabled: boolean
  onToggle: (nextPrivate: boolean) => void
}

/**
 * Siderail row that toggles a session between private and public
 * (PRODUCT-SPEC.md item #5: Public/private session toggle). Setting to
 * private requires Pro (or admin); the row shows a "Pro" badge when the
 * current user cannot set private.
 */
export function VisibilityToggle({
  isPrivate,
  isPro,
  isAdmin,
  disabled,
  onToggle,
}: VisibilityToggleProps) {
  const canMakePrivate = isPro || isAdmin
  return (
    <div className="grid gap-2">
      <div className={railSectionLabelClass}>Visibility</div>
      <button
        type="button"
        className={railRowClass}
        disabled={disabled}
        data-rail-action="visibility"
        aria-pressed={isPrivate}
        aria-label={
          isPrivate ? 'Generation is private' : 'Generation is public'
        }
        onClick={() => onToggle(!isPrivate)}
      >
        <span className={railIconClass} aria-hidden="true">
          {isPrivate ? (
            <EyeOff className="size-3.5" strokeWidth={1.9} />
          ) : (
            <Eye className="size-3.5" strokeWidth={1.9} />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {isPrivate ? 'Private' : 'Public'}
        </span>
        {isPrivate ? null : (
          <span className={cn(stateBadgeClass, 'text-emerald-300/70')}>
            LIVE
          </span>
        )}
        {!canMakePrivate && !isPrivate ? (
          <span className={cn(premiumBadgeClass)}>
            <Crown className="size-3" strokeWidth={2.2} />
          </span>
        ) : null}
      </button>
    </div>
  )
}

export function MissingProjectState() {
  const { copy, goBack, retry, signIn, startNew } = useMissingProjectActions()

  return (
    <div
      className="grid h-full min-h-[480px] place-items-center bg-[#05070c] px-6 text-center"
      role="status"
      aria-live="polite"
      data-missing-project={copy.offerSignIn ? 'sign-in' : 'unavailable'}
    >
      <div className="max-w-md rounded-3xl border border-white/10 bg-white/[0.045] p-8 shadow-[0_22px_80px_rgba(0,0,0,0.35)]">
        <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-200/70">
          {copy.eyebrow}
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          {copy.title}
        </h1>
        <p className="mt-3 text-sm leading-6 text-white/56">{copy.body}</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {copy.offerSignIn ? (
            <button
              type="button"
              onClick={signIn}
              className={missingPrimaryButtonClass}
            >
              Sign in
            </button>
          ) : null}
          <button
            type="button"
            onClick={retry}
            className={
              copy.offerSignIn
                ? missingSecondaryButtonClass
                : missingPrimaryButtonClass
            }
          >
            Try again
          </button>
          <button
            type="button"
            onClick={startNew}
            className={missingSecondaryButtonClass}
          >
            New website
          </button>
          <button
            type="button"
            onClick={goBack}
            className={missingSecondaryButtonClass}
          >
            Back
          </button>
        </div>
      </div>
    </div>
  )
}

const missingPrimaryButtonClass =
  'inline-flex h-10 items-center justify-center rounded-full bg-cyan-300 px-5 text-sm font-bold text-slate-950 transition-transform hover:-translate-y-px'

const missingSecondaryButtonClass =
  'inline-flex h-10 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] px-5 text-sm font-bold text-white/86 transition-transform hover:-translate-y-px hover:bg-white/[0.1]'

export function GenerationFailureState({
  errorMessage,
  sessionId,
  errorCode,
}: {
  errorMessage: string
  sessionId: string
  errorCode: string | null | undefined
}) {
  const canGoBack = useCanGoBack()
  const navigate = useNavigate()
  const router = useRouter()
  const handleBackClick = useCallback(() => {
    startViewTransition(() => {
      if (canGoBack) {
        router.history.back()
        return
      }
      void navigate({ to: '/' })
    })
  }, [canGoBack, navigate, router])

  // Log the generation failure to LogRocket once when this state mounts.
  // Without this, the "We couldn't finish building this website" screen
  // produces zero observability — the error is server-side (errorCode on
  // the session) and the client just renders a static fallback.
  useEffect(() => {
    trackLogRocketEvent('generation_failed', {
      sessionId,
      errorCode: errorCode ?? 'unknown',
      errorMessage: errorMessage.slice(0, 500),
    })
    captureLogRocketException(
      new Error(
        `generation_failed: ${errorCode ?? 'unknown'} — ${errorMessage.slice(0, 200)}`,
      ),
      {
        tags: {
          sessionId,
          errorCode: errorCode ?? 'unknown',
          stage: 'generation_failed',
        },
      },
    )
  }, [errorCode, errorMessage, sessionId])

  return (
    <div
      // A failed generation is terminal: this card is the authoritative surface
      // and must outrank anything the dashboard still has mounted over the
      // preview area. Those overlays are siblings inside the same stacking
      // context (.dashboard-shell, z-[1]) and none of them observe the failure,
      // so they keep painting a second status on top of this card — the
      // save/regenerate error toasts (z-20), the subpage "GENERATING …" scrim
      // (z-30) and the composer dock (z-40). `relative z-50` gives this state
      // its own stacking context above all of them.
      className="relative z-50 grid h-full min-h-[480px] place-items-center bg-[#05070c] px-6 text-center"
      role="alert"
      aria-live="assertive"
    >
      {/* min-w-0 stops the automatic minimum size from being min-content, and
          break-words lets long unbroken tokens in the error message (paths,
          URLs, ids) wrap instead of spilling out past the card edge. */}
      <div className="min-w-0 max-w-md break-words rounded-3xl border border-rose-500/20 bg-white/[0.045] p-8 shadow-[0_22px_80px_rgba(0,0,0,0.35)]">
        <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-rose-300/80">
          Generation failed
        </p>
        <h1 className="break-words text-2xl font-bold tracking-tight text-white">
          We couldn&apos;t finish building this website.
        </h1>
        <p className="mt-3 break-words text-sm leading-6 text-white/56">
          {errorMessage}
        </p>
        <button
          type="button"
          onClick={handleBackClick}
          className="mt-6 inline-flex h-10 items-center justify-center rounded-full bg-cyan-300 px-5 text-sm font-bold text-slate-950 transition-transform hover:-translate-y-px"
        >
          Back
        </button>
      </div>
    </div>
  )
}

/**
 * Terminal state for a run that finished (status `preview_ready`) but whose
 * paintable source never arrived. The preview stage previously rendered
 * nothing at all here while the badge overlay still claimed a build time.
 * Offers the existing regenerate path as recovery.
 */
export function PreviewUnavailableState({
  sessionId,
  onRegenerate,
  isRegenerating,
}: {
  sessionId: string
  onRegenerate: () => void
  isRegenerating: boolean
}) {
  const canGoBack = useCanGoBack()
  const navigate = useNavigate()
  const router = useRouter()
  const handleBackClick = useCallback(() => {
    startViewTransition(() => {
      if (canGoBack) {
        router.history.back()
        return
      }
      void navigate({ to: '/' })
    })
  }, [canGoBack, navigate, router])

  // Without an explicit event this state is indistinguishable from a blank
  // frame in replays — the exact defect it exists to fix.
  useEffect(() => {
    trackLogRocketEvent('preview_unavailable', { sessionId })
    captureLogRocketException(
      new Error(
        `preview_unavailable: session ${sessionId} completed with no paintable source`,
      ),
      {
        tags: {
          sessionId,
          stage: 'preview_unavailable',
        },
      },
    )
  }, [sessionId])

  return (
    <div
      className="grid h-full min-h-[480px] place-items-center bg-[#05070c] px-6 text-center"
      role="alert"
      aria-live="assertive"
    >
      <div className="max-w-md rounded-3xl border border-amber-300/20 bg-white/[0.045] p-8 shadow-[0_22px_80px_rgba(0,0,0,0.35)]">
        <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-amber-200/80">
          Preview unavailable
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          We built your site, but the preview never loaded.
        </h1>
        <p className="mt-3 text-sm leading-6 text-white/56">
          The generated files did not reach the preview stage. Regenerating
          usually resolves it.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onRegenerate}
            disabled={isRegenerating}
            className="inline-flex h-10 items-center justify-center rounded-full bg-cyan-300 px-5 text-sm font-bold text-slate-950 transition-transform hover:-translate-y-px disabled:opacity-50"
          >
            {isRegenerating ? 'Regenerating…' : 'Regenerate'}
          </button>
          <button
            type="button"
            onClick={handleBackClick}
            className="inline-flex h-10 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-white/80 transition-colors hover:bg-white/[0.06]"
          >
            Back
          </button>
        </div>
      </div>
    </div>
  )
}
