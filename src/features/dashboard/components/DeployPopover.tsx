import { useMutation } from 'convex/react'
import { Check, Crown, Eye, EyeOff, Rocket } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { useIsAdmin } from '@/shared/auth/use-optional-auth'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'
import { trackLogRocketEvent } from '@/features/logrocket/client/logrocket-init'
import { cn } from '#/lib/utils'

const DeploymentPanel = lazy(() =>
  import('@/features/deployments/components/DeploymentPanel').then((m) => ({
    default: m.DeploymentPanel,
  })),
)

const PanelFallback = () => (
  <div className="grid gap-1 p-2" aria-hidden="true">
    <div className="h-8 rounded-md border border-white/8 bg-white/[0.045]" />
    <div className="h-8 rounded-md border border-white/8 bg-white/[0.045]" />
  </div>
)

export type DeployPopoverProps = {
  disabled: boolean
  isDeploying: boolean
  isPrivate: boolean
  sessionId: string | undefined
  anonymousOwnerSecret?: string
  hasUnsavedChanges: boolean
  /** Persist the latest preview state immediately before explicit deployment. */
  onBeforeDeploy?: () => Promise<void> | void
  /** Mark the current preview as deployed after a target succeeds. */
  onDeploymentSuccess?: () => void
  /** Pro-gating for deployment targets. */
  requiresPayment?: boolean
  /** Open the paywall modal */
  onPaywallOpen?: () => void
}

/**
 * Deploy control — rocket icon button in the topbar.
 *
 * Lifecycle:
 * 1. Click → Popover opens.
 * 2. User adjusts visibility, clicks "Deploy now".
 * 3. Pending changes are applied (if any).
 * 4. The actual deploy executes.
 *
 * Default visibility:
 * - Free users → public (can upgrade to private via paywall).
 * - Pro users → private.
 * - Admins → private (can switch to public).
 */
export function DeployPopover({
  disabled,
  isDeploying,
  isPrivate,
  sessionId,
  anonymousOwnerSecret,
  hasUnsavedChanges,
  onBeforeDeploy,
  onDeploymentSuccess,
  requiresPayment,
  onPaywallOpen,
}: DeployPopoverProps) {
  const isAdmin = useIsAdmin()
  const { hasPro } = useProStatus()
  const setSessionVisibilityMutation = useMutation(
    api.sessions.setSessionVisibility,
  )

  const canMakePrivate = hasPro || isAdmin

  // Default visibility:
  // - If the server already has an explicit value, use it.
  // - Pro/admin → private by default.
  // - Free/anonymous → public by default.
  const defaultPrivate = isPrivate || canMakePrivate

  const [open, setOpen] = useState(false)
  const [localPrivate, setLocalPrivate] = useState(defaultPrivate)
  const [isToggling, setIsToggling] = useState(false)
  useEffect(() => {
    setLocalPrivate(isPrivate || canMakePrivate)
  }, [isPrivate, canMakePrivate])

  const applyVisibility = useCallback(
    async (nextPrivate: boolean) => {
      if (!sessionId) return
      setIsToggling(true)
      try {
        await setSessionVisibilityMutation({
          sessionId: sessionId as Id<'sessions'>,
          isPrivate: nextPrivate,
          anonymousOwnerSecret,
        })
        setLocalPrivate(nextPrivate)
        toast.success(
          nextPrivate
            ? 'Generation is now private'
            : 'Generation is now public',
        )
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Could not change visibility',
        )
        setLocalPrivate(!nextPrivate)
      } finally {
        setIsToggling(false)
      }
    },
    [sessionId, setSessionVisibilityMutation, anonymousOwnerSecret],
  )

  const handleVisibilityStripClick = useCallback(() => {
    if (!canMakePrivate) {
      window.dispatchEvent(new CustomEvent('ship-fast:open-paywall'))
      return
    }
    void applyVisibility(!localPrivate)
  }, [canMakePrivate, applyVisibility, localPrivate])

  return (
    <div className="flex h-full shrink-0 items-stretch">
      <Popover
        open={open}
        onOpenChange={(v) => {
          setOpen(v)
          if (v) trackLogRocketEvent('deploy_opened')
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            id="deploy-rocket-btn"
            data-rail-action="deploy-rocket"
            disabled={disabled || isDeploying}
            aria-label={
              isDeploying ? 'Preparing deployment...' : 'Deploy your site'
            }
            className={cn(
              'group relative flex h-full shrink-0 items-center gap-2 overflow-hidden px-8 transition-all disabled:cursor-not-allowed disabled:opacity-45',
              hasUnsavedChanges
                ? 'text-amber-100 hover:text-amber-50'
                : 'text-emerald-50 hover:text-white',
            )}
            style={{
              background: hasUnsavedChanges
                ? undefined
                : 'linear-gradient(135deg, rgba(52,211,153,0.4) 0%, rgba(52,211,153,0.22) 55%, rgba(16,185,129,0.15) 100%)',
              clipPath:
                'polygon(18px 0, 100% 0, calc(100% - 18px) 100%, 0 100%)',
            }}
          >
            {/* Shine sweep */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-emerald-100/25 to-transparent transition-transform duration-700 group-hover:translate-x-full"
            />
            {/* Continuous glow */}
            {!hasUnsavedChanges && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse at 60% 50%, rgba(52,211,153,0.2) 0%, transparent 75%)',
                }}
              />
            )}
            <Rocket
              className={cn(
                'relative size-5 shrink-0 transition-transform',
                isDeploying && 'animate-pulse',
                !disabled && !isDeploying && 'group-hover:scale-110',
              )}
              strokeWidth={2.2}
            />
            {hasUnsavedChanges ? (
              <span className="relative text-xs font-semibold">
                Changes not deployed
              </span>
            ) : null}
          </button>
        </PopoverTrigger>

        {/* Click-catcher overlay — the preview is a sandboxed iframe, so
            pointerdown inside it never reaches the parent document and
            Radix's outside-click detection can't fire. This transparent
            overlay sits above the iframe (z-[199]) but below the popover
            content (z-[200]) and closes the popover on outside pointerdown. */}
        {open && (
          <div
            className="fixed inset-0 z-[199]"
            onPointerDown={() => {
              setOpen(false)
            }}
          />
        )}

        <PopoverContent
          align="end"
          side="bottom"
          sideOffset={8}
          className="z-[200] w-[min(360px,calc(100vw-24px))] gap-0 rounded-2xl border border-white/12 !bg-[#0c1018]/95 !p-0 shadow-2xl backdrop-blur-xl"
        >
          {/* Visibility — always visible */}
          <button
            type="button"
            data-testid="deploy-action-visibility"
            onClick={handleVisibilityStripClick}
            disabled={isToggling}
            className={cn(
              'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-all',
              'cursor-pointer text-white/70 hover:bg-white/[0.06] hover:text-white',
              isToggling && 'opacity-50',
            )}
          >
            <span
              className={cn(
                'shrink-0',
                localPrivate ? 'text-cyan-200' : 'text-emerald-200',
              )}
            >
              {localPrivate ? (
                <EyeOff className="size-[18px]" strokeWidth={1.9} />
              ) : (
                <Eye className="size-[18px]" strokeWidth={1.9} />
              )}
            </span>
            <span className="flex-1">
              {canMakePrivate
                ? localPrivate
                  ? 'Private'
                  : 'Public'
                : 'Public'}
            </span>
            {!canMakePrivate && (
              <span className="flex items-center gap-0.5 rounded-full border border-amber-300/25 bg-amber-300/10 px-1.5 py-0.5 text-[7px] font-bold leading-none tracking-[0.06em] text-amber-200">
                <Crown className="size-2.5" strokeWidth={2.2} />
                PRO
              </span>
            )}
            {canMakePrivate && (
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-4 shrink-0 place-content-center rounded-[5px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-200',
                  localPrivate
                    ? 'border-cyan-300/70 bg-[linear-gradient(135deg,#6dfbff_0%,#25dff5_45%,#38a8ff_100%)] text-[#00121a] shadow-[0_0_0_1px_rgba(38,231,255,0.4)_inset,0_0_18px_rgba(38,231,255,0.32)]'
                    : 'border-white/20 bg-white/[0.04]',
                  isToggling && 'opacity-50',
                )}
              >
                {localPrivate && <Check className="size-3.5" strokeWidth={3} />}
              </span>
            )}
          </button>

          <Separator className="bg-white/10" />

          <div className="p-2">
            {sessionId ? (
              <Suspense fallback={<PanelFallback />}>
                <DeploymentPanel
                  hideHeader
                  sessionId={sessionId}
                  requiresPayment={requiresPayment}
                  onPaywallOpen={onPaywallOpen}
                  onBeforeDeploy={onBeforeDeploy}
                  onDeploymentSuccess={onDeploymentSuccess}
                />
              </Suspense>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
