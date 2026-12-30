import { Crown } from 'lucide-react'
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  requestClerkSignIn,
  useOptionalAuth,
} from '@/shared/auth/use-optional-auth'
import { ConversionValueReceipt } from '@/features/conversion/components/ConversionValueReceipt'
import { LaunchChecklist } from '@/features/conversion/components/LaunchChecklist'
import { SignUpBonusOption } from '@/features/conversion/components/SignUpBonusOption'
import { useResumePausedAction } from '@/features/conversion/use-resume-paused-action'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'

const BillingPanel = lazy(() =>
  import('@/features/billing/components/BillingPanel').then((module) => ({
    default: module.BillingPanel,
  })),
)

type PaywallDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId?: string
  /** Optional label for the feature that triggered the paywall. */
  featureLabel?: string
  projectName?: string
  /**
   * Optional alternative-recovery slot (e.g. the anonymous share-bonus offer)
   * rendered under the value receipt so the modal shows every way forward,
   * not just payment.
   */
  shareBonus?: ReactNode
  /**
   * Called when the user's Pro subscription is activated while the paywall
   * is open. The caller can use this to resume a paused submission.
   */
  onProActivated?: () => void
}

/**
 * Unified, central paywall modal shown when a non-subscriber clicks a Pro-only
 * feature in the dashboard rail. Replaces the old per-element popover approach
 * with a single beautiful dialog that encourages upgrading.
 *
 * The "Manage billing" link at the bottom opens the BillingPanel inside the
 * same dialog so the user can complete checkout without losing context.
 */
export function PaywallDialog({
  open,
  onOpenChange,
  sessionId,
  featureLabel,
  projectName,
  shareBonus,
  onProActivated,
}: PaywallDialogProps) {
  const { isSignedIn, isLoaded } = useOptionalAuth()
  const { hasPro } = useProStatus()
  const [showCheckout, setShowCheckout] = useState(false)
  const [showLaunchChecklist, setShowLaunchChecklist] = useState(false)
  const { pause, resume, clear } = useResumePausedAction()
  // One-shot guard: onProActivated is often an unstable parent callback, so it
  // cannot live in the dep array without re-firing on every parent render.
  const proActivatedRef = useRef(false)

  // When payment succeeds (hasPro flips to true), show the launch checklist,
  // resume the paused action, and notify the caller so it can retry the
  // blocked submission.
  useEffect(() => {
    if (hasPro && showCheckout && !proActivatedRef.current) {
      proActivatedRef.current = true
      setShowLaunchChecklist(true)
      resume()
      onProActivated?.()
    }
  }, [hasPro, showCheckout, resume, onProActivated])

  // When the dialog closes, clear any paused action that wasn't resumed.
  useEffect(() => {
    if (!open) {
      clear()
      setShowCheckout(false)
      setShowLaunchChecklist(false)
      proActivatedRef.current = false
    }
  }, [open, clear])

  return (
    <>
      <style>{`
        [data-slot="dialog-overlay"] { z-index: 300 !important; }
        [data-slot="dialog-content"] { z-index: 301 !important; }
      `}</style>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          showCloseButton
          // `cn` is plain concatenation here, not tailwind-merge, so DialogContent's
          // own `sm:max-w-lg` wins on CSS source order unless this is marked
          // important — without it the dialog silently stays 512px wide.
          // z-index: the SHIP FAST logo (top-left nav) uses z-index: 209 in
          // styles.css. The base DialogContent/overlay set z-50 (= 50), which is
          // lower — so the logo renders on top of the paywall. The scoped style
          // tag below raises both overlay and content above the logo without
          // touching the shared dialog component.
          className="max-h-[88vh] overflow-y-auto !border-0 !bg-[#081321] !gap-0 !rounded-[2rem] !p-0 text-white shadow-[0_32px_100px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:!max-w-3xl"
        >
          {/* Hero header with gradient */}
          <div className="relative overflow-hidden rounded-t-[2rem] bg-[linear-gradient(135deg,rgba(124,58,237,0.18)_0%,rgba(34,211,238,0.12)_50%,rgba(8,10,18,0)_100%)] px-8 pb-6 pt-8 sm:px-10">
            <div
              className="pointer-events-none absolute -top-12 -right-12 size-40 rounded-full bg-fuchsia-500/12 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-8 -left-8 size-32 rounded-full bg-cyan-500/10 blur-3xl"
              aria-hidden="true"
            />
            <DialogHeader className="relative gap-1">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-lg border border-cyan-300/30 bg-cyan-300/10 text-cyan-200">
                  <Crown className="size-4" strokeWidth={2} />
                </span>
                <DialogTitle className="text-base font-bold uppercase tracking-[0.08em] text-white">
                  Launch with Ship Fast Pro
                </DialogTitle>
              </div>
              {featureLabel ? (
                <span className="inline-flex w-fit items-center rounded-full border border-cyan-300/30 bg-cyan-300/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-cyan-200">
                  {featureLabel}
                </span>
              ) : null}
              <DialogDescription className="text-sm text-white/56">
                {featureLabel
                  ? `${featureLabel} is included when you launch this site with Pro.`
                  : 'Own the domain, keep the project private, and continue making changes with AI.'}
              </DialogDescription>
            </DialogHeader>
          </div>

          {/* Subtle hairline separates the header block from the body so the
            two no longer read as glued together. */}
          <div className="px-8 sm:px-10">
            <div className="h-px bg-gradient-to-r from-transparent via-white/12 to-transparent" />
          </div>

          {showLaunchChecklist && hasPro ? (
            <div className="grid gap-4 px-8 pt-6 pb-8 sm:px-10">
              <div className="grid gap-2">
                <p className="text-sm font-bold text-white">
                  Pro activated. Your launch checklist:
                </p>
                <p className="text-xs text-white/50">
                  Three steps to ship {projectName ?? 'your site'}.
                </p>
              </div>
              <LaunchChecklist
                onComplete={() => {
                  setShowLaunchChecklist(false)
                  onOpenChange(false)
                }}
              />
            </div>
          ) : showCheckout && isSignedIn ? (
            <div className="grid gap-4 px-8 pt-6 pb-8 sm:px-10">
              <p className="text-sm leading-relaxed text-white/60">
                Claiming {projectName ?? 'your site'} now. Checkout will return
                you to this exact project.
              </p>
              <Suspense
                fallback={
                  <div className="grid place-items-center py-6 text-white/42">
                    <span className="text-sm">Loading billing…</span>
                  </div>
                }
              >
                <BillingPanel sessionId={sessionId ?? ''} />
              </Suspense>
            </div>
          ) : (
            <div className="grid gap-4 px-8 pt-6 pb-8 sm:px-10">
              {/* Hot free sign-up option for anonymous users — gives them a
                no-cost path to more generations above the Pro upgrade offer.
                Guarded on `isLoaded` so signed-in users never see a flash of
                the "Free · No card needed" offer while Clerk is resolving. */}
              {isLoaded && !isSignedIn ? (
                <SignUpBonusOption onSignUp={() => requestClerkSignIn()} />
              ) : null}
              <ConversionValueReceipt
                featureLabel={featureLabel}
                isSignedIn={isSignedIn}
                onClaim={() => {
                  // Pause the current action so it can be resumed after checkout.
                  pause({
                    type: 'paid-intent',
                    sessionId,
                    paidIntent: featureLabel,
                    timestamp: Date.now(),
                  })
                  setShowCheckout(true)
                }}
                onKeepPreview={() => onOpenChange(false)}
                onSignIn={() => requestClerkSignIn()}
                projectName={projectName}
              />
              {shareBonus}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
