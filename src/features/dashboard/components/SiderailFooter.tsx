import { AccountMenu } from '@/features/dashboard/components/AccountMenu'
import { cn } from '@/lib/utils'

export type SiderailFooterProps = {
  sessionId: string
  isPreviewReady?: boolean
  placement?: 'footer' | 'header'
  showPlanBadge?: boolean
  className?: string
}

/**
 * Account control for the siderail header or compact rail, with an online
 * indicator overlaid on the avatar.
 */
export function SiderailFooter({
  sessionId,
  isPreviewReady = false,
  placement = 'footer',
  showPlanBadge = true,
  className,
}: SiderailFooterProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-center',
        placement === 'footer' ? 'py-2.5' : 'py-0.5',
        className,
      )}
    >
      <div className="relative">
        <AccountMenu
          sessionId={sessionId}
          menuSide={placement === 'header' ? 'bottom' : 'top'}
          showPlanBadge={showPlanBadge}
        />
        {/* Online/offline badge dot overlaid on the avatar */}
        <span
          className={cn(
            'absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-[#0c1018]',
            isPreviewReady ? 'bg-emerald-400' : 'bg-white/30',
          )}
          aria-label={isPreviewReady ? 'Online' : 'Generating'}
        />
      </div>
    </div>
  )
}
