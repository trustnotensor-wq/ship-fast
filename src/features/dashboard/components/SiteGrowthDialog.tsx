import { lazy, Suspense } from 'react'

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { GeneratedCommerceProduct } from '@/features/commerce/services/generated-commerce-products'
import type { GrowFeatureId } from '@/features/dashboard/components/GrowYourSitePanel'

const CommercePanel = lazy(() =>
  import('@/features/commerce/components/CommercePanel').then((module) => ({
    default: module.CommercePanel,
  })),
)
const ExportPanel = lazy(() =>
  import('@/features/exports/components/ExportPanel').then((module) => ({
    default: module.ExportPanel,
  })),
)
const GitHubPanel = lazy(() =>
  import('@/features/github/components/GitHubPanel').then((module) => ({
    default: module.GitHubPanel,
  })),
)

type SiteGrowthDialogProps = {
  feature: Exclude<GrowFeatureId, 'brand-localization'> | null
  onOpenChange: (open: boolean) => void
  sessionId: string
  visualProductCount?: number
  visualProducts?: Array<GeneratedCommerceProduct>
  requiresPayment: boolean
  onPaywallOpen: () => void
}

const featureTitle = {
  commerce: 'Accept payments',
  export: 'Export your code',
  github: 'Sync with GitHub',
} as const

const GrowthFallback = () => (
  <div className="grid gap-2 p-4" aria-hidden="true">
    <div className="h-10 rounded-xl bg-white/[0.06]" />
    <div className="h-10 rounded-xl bg-white/[0.06]" />
  </div>
)

export const SiteGrowthDialog = ({
  feature,
  onOpenChange,
  sessionId,
  visualProductCount,
  visualProducts,
  requiresPayment,
  onPaywallOpen,
}: SiteGrowthDialogProps) => (
  <Dialog open={feature !== null} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[82vh] overflow-y-auto border-white/10 bg-[#081321]/96 p-0 text-white shadow-[0_32px_100px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:max-w-lg">
      {feature ? (
        <>
          <DialogTitle className="border-b border-white/10 px-5 py-4 text-sm font-semibold text-white/92">
            {featureTitle[feature]}
          </DialogTitle>
          <Suspense fallback={<GrowthFallback />}>
            {feature === 'commerce' ? (
              <CommercePanel
                sessionId={sessionId}
                visualProductCount={visualProductCount}
                visualProducts={visualProducts}
              />
            ) : feature === 'export' ? (
              <ExportPanel
                hideHeader
                sessionId={sessionId}
                requiresPayment={requiresPayment}
                onPaywallOpen={onPaywallOpen}
              />
            ) : (
              <GitHubPanel
                hideHeader
                sessionId={sessionId}
                requiresPayment={requiresPayment}
                onPaywallOpen={onPaywallOpen}
              />
            )}
          </Suspense>
        </>
      ) : null}
    </DialogContent>
  </Dialog>
)
