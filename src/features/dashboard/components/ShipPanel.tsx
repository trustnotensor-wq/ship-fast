import {
  ChevronRight,
  Crown,
  Download,
  Github,
  Globe2,
  type LucideIcon,
} from 'lucide-react'
import { lazy, Suspense, type MouseEventHandler } from 'react'

import {
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'

const ShipFallback = () => (
  <div className="grid gap-1.5 p-2" aria-hidden="true">
    <div className="h-8 rounded-md border border-white/8 bg-white/[0.045]" />
    <div className="h-8 rounded-md border border-white/8 bg-white/[0.045]" />
  </div>
)

const ExportPanel = lazy(() =>
  import('@/features/exports/components/ExportPanel').then((m) => ({
    default: m.ExportPanel,
  })),
)
const GitHubPanel = lazy(() =>
  import('@/features/github/components/GitHubPanel').then((m) => ({
    default: m.GitHubPanel,
  })),
)
const DeploymentPanel = lazy(() =>
  import('@/features/deployments/components/DeploymentPanel').then((m) => ({
    default: m.DeploymentPanel,
  })),
)

type ShipPanelProps = {
  sessionId: string
  requiresPayment?: boolean
  onPaywallOpen?: () => void
  deployMenuOpen?: boolean
  onDeployMenuOpenChange?: (open: boolean) => void
  onDeployClick?: () => void
}

type MenuEntry = {
  view: 'download' | 'github' | 'deploy'
  label: string
  icon: LucideIcon
  proOnly?: boolean
}

const menuEntries: MenuEntry[] = [
  {
    view: 'download',
    label: 'Download',
    icon: Download,
    proOnly: true,
  },
  {
    view: 'github',
    label: 'GitHub',
    icon: Github,
    proOnly: true,
  },
  {
    view: 'deploy',
    label: 'Deploy',
    icon: Globe2,
  },
]

export function ShipPanel({
  sessionId,
  requiresPayment,
  onPaywallOpen,
  deployMenuOpen,
  onDeployMenuOpenChange,
  onDeployClick,
}: ShipPanelProps) {
  // Intercept clicks on pro-only items when payment is required — opens the
  // unified paywall modal immediately instead of expanding the sub-menu.
  const interceptProOnly: MouseEventHandler<HTMLElement> = (event) => {
    if (requiresPayment && onPaywallOpen) {
      event.preventDefault()
      event.stopPropagation()
      onPaywallOpen()
    }
  }

  return (
    <div className="grid gap-1" data-ship-view="menu" role="menu">
      {menuEntries.map((entry) => {
        const Icon = entry.icon
        return (
          <DropdownMenuSub
            key={entry.view}
            open={entry.view === 'deploy' ? deployMenuOpen : undefined}
            onOpenChange={
              entry.view === 'deploy' ? onDeployMenuOpenChange : undefined
            }
          >
            <DropdownMenuSubTrigger
              className="group/ship-row flex min-h-11 w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2 transition-colors hover:border-cyan-300/15 hover:bg-cyan-300/[0.08]"
              data-ship-action={entry.view}
              role="menuitem"
              onClick={entry.view === 'deploy' ? onDeployClick : undefined}
              onClickCapture={entry.proOnly ? interceptProOnly : undefined}
            >
              <Icon
                aria-hidden="true"
                className="size-4 shrink-0 text-cyan-200/75 transition-colors group-hover/ship-row:text-cyan-100"
                strokeWidth={1.8}
              />
              <span className="truncate text-xs font-medium text-white">
                <span>{entry.label}</span>
                {entry.view === 'deploy' ? (
                  <span className="hidden text-[9px] font-medium text-white/40 sm:inline">
                    Go live
                  </span>
                ) : null}
              </span>
              {entry.proOnly && requiresPayment ? (
                <span
                  className="ml-auto flex shrink-0 items-center gap-0.5 rounded-full border border-cyan-200/20 bg-cyan-200/10 px-1.5 py-0.5 text-[8px] font-bold leading-none tracking-[0.06em] text-cyan-200"
                  aria-label="Pro only"
                >
                  <Crown className="size-2.5" strokeWidth={2.2} />
                  PRO
                </span>
              ) : (
                <ChevronRight
                  aria-hidden="true"
                  className="ml-auto size-3 shrink-0 text-white/30 transition-transform group-hover/ship-row:translate-x-0.5 group-hover/ship-row:text-white/50"
                  strokeWidth={1.8}
                />
              )}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent
              align="start"
              sideOffset={4}
              className="z-[150] p-2"
            >
              <Suspense fallback={<ShipFallback />}>
                {entry.view === 'download' && (
                  <ExportPanel
                    hideHeader
                    sessionId={sessionId}
                    requiresPayment={requiresPayment}
                    onPaywallOpen={onPaywallOpen}
                  />
                )}
                {entry.view === 'github' && (
                  <GitHubPanel
                    hideHeader
                    sessionId={sessionId}
                    requiresPayment={requiresPayment}
                    onPaywallOpen={onPaywallOpen}
                  />
                )}
                {entry.view === 'deploy' && (
                  <DeploymentPanel
                    hideHeader
                    sessionId={sessionId}
                    requiresPayment={requiresPayment}
                    onPaywallOpen={onPaywallOpen}
                  />
                )}
              </Suspense>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )
      })}
    </div>
  )
}
