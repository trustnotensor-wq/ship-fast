import {
  Crown,
  Download,
  Github,
  Languages,
  Package,
  Sparkles,
} from 'lucide-react'

import { cn } from '@/lib/utils'

export type GrowFeatureId =
  | 'commerce'
  | 'export'
  | 'github'
  | 'brand-localization'

export type GrowFeature = {
  id: GrowFeatureId
  icon: typeof Package
  label: string
  outcome: string
}

const growFeatures: readonly GrowFeature[] = [
  {
    id: 'commerce',
    icon: Package,
    label: 'Commerce',
    outcome: 'Accept payments',
  },
  {
    id: 'export',
    icon: Download,
    label: 'Export code',
    outcome: 'Own your project',
  },
  {
    id: 'github',
    icon: Github,
    label: 'GitHub sync',
    outcome: 'Ship with your team',
  },
  {
    id: 'brand-localization',
    icon: Languages,
    label: 'Brand & language',
    outcome: 'Make it yours',
  },
]

type GrowYourSitePanelProps = {
  tier: 'free' | 'pro' | 'admin' | 'checking'
  onOpenFeature: (feature: GrowFeature) => void
  onUpgrade: () => void
}

export const GrowYourSitePanel = ({
  tier,
  onOpenFeature,
  onUpgrade,
}: GrowYourSitePanelProps) => {
  const isLocked = tier === 'free'

  return (
    <section
      aria-labelledby="grow-your-site-title"
      className="overflow-hidden rounded-2xl border border-cyan-200/18 bg-[radial-gradient(circle_at_0%_0%,rgba(34,211,238,0.15),transparent_45%),linear-gradient(145deg,rgba(13,35,51,0.92),rgba(8,17,31,0.98))] shadow-[0_14px_40px_rgba(0,0,0,0.22)]"
    >
      <div className="flex items-start gap-3 px-4 pb-3 pt-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-cyan-200/25 bg-cyan-200/10 text-cyan-100">
          <Sparkles className="size-4" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="grow-your-site-title"
              className="text-sm font-bold text-white"
            >
              Grow your site
            </h2>
            {/* Always mounted and only faded, so resolving the Pro status
                asynchronously never shifts the heading row. */}
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[8px] font-bold tracking-[0.1em] text-white/72 transition-opacity',
                isLocked ? 'opacity-100' : 'opacity-0',
              )}
              aria-hidden={!isLocked}
            >
              <Crown className="size-2.5" strokeWidth={2.4} />
              PRO
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-white/52">
            Turn this preview into a site you can own, sell from, and ship.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px border-y border-white/10 bg-white/10">
        {growFeatures.map((feature) => {
          const Icon = feature.icon
          return (
            <button
              key={feature.label}
              type="button"
              onClick={() => onOpenFeature(feature)}
              className="group min-h-[92px] bg-[#0b1422] px-3 py-3 text-left transition-colors hover:bg-cyan-200/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-[-2px]"
            >
              <div className="flex items-start justify-between gap-2">
                <Icon className="size-4 text-cyan-200" strokeWidth={1.9} />
                {/* Always mounted, opacity-toggled — see the PRO badge above. */}
                <Crown
                  className={cn(
                    'size-3.5 text-amber-200 transition-opacity',
                    isLocked ? 'opacity-100' : 'opacity-0',
                  )}
                  strokeWidth={2.2}
                  aria-hidden={!isLocked}
                  aria-label={
                    isLocked ? 'Pro only - upgrade to unlock' : undefined
                  }
                />
              </div>
              <span className="mt-3 block text-xs font-semibold text-white/90">
                {feature.label}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-white/48">
                {feature.outcome}
              </span>
            </button>
          )
        })}
      </div>

      {isLocked ? (
        <div className="p-3">
          <button
            type="button"
            onClick={onUpgrade}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 text-sm font-bold text-[#03202a] shadow-[0_8px_22px_rgba(34,211,238,0.2)] transition-colors hover:bg-cyan-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-100 focus-visible:outline-offset-2"
          >
            <Crown className="size-4" strokeWidth={2.4} />
            Unlock Pro · ₹999/month
          </button>
        </div>
      ) : null}
    </section>
  )
}
