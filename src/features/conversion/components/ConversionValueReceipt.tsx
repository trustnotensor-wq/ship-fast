import {
  ArrowRight,
  Globe,
  Maximize2,
  Rocket,
  ShoppingBag,
  Sparkles,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { MouseEvent, SyntheticEvent } from 'react'

import { buildConversionValueReceipt } from '@/features/conversion/conversion-journey'

type ConversionValueReceiptProps = {
  featureLabel?: string
  isSignedIn: boolean
  onClaim: () => void
  onKeepPreview: () => void
  onSignIn: () => void
  projectName?: string
  /** Number of Pro builders this month — shown as social proof when > 0. Never faked. */
  proBuilderCount?: number
}

type ReceiptData = ReturnType<typeof buildConversionValueReceipt>

type PerkChip = {
  icon: LucideIcon
  accent: string
  label: string
}

const cx = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(' ')

const parseMonthlyUsd = (priceLabel: string): number | null => {
  const match = priceLabel.match(/\$([\d,]+(?:\.\d+)?)/)
  if (!match) return null
  const monthly = Number.parseFloat(match[1]!.replace(/,/g, ''))
  return Number.isFinite(monthly) && monthly > 0 ? monthly : null
}

const formatWeeklyPrice = (monthly: number): string => {
  const weekly = Math.ceil((monthly / 4.33) * 100) / 100
  return weekly.toFixed(weekly % 1 === 0 ? 0 : 2)
}

const requestVideoFullscreen = (event: MouseEvent<HTMLButtonElement>) => {
  const video = event.currentTarget.closest('figure')?.querySelector('video')
  if (!video?.requestFullscreen) return
  void video.requestFullscreen().catch(() => undefined)
}

const startVideoPlayback = (video: HTMLVideoElement | null) => {
  if (!video) return
  video.muted = true
  void video.play().catch(() => undefined)
}

const handleVideoCanPlay = (event: SyntheticEvent<HTMLVideoElement>) =>
  startVideoPlayback(event.currentTarget)

const PERKS: readonly PerkChip[] = [
  {
    icon: ShoppingBag,
    accent: 'text-amber-300',
    label: 'Sell online — ecommerce included, no separate $39/mo Shopify bill',
  },
  {
    icon: Zap,
    accent: 'text-violet-300',
    label: 'Keep iterating — more generations to refine and evolve your site',
  },
  {
    icon: Globe,
    accent: 'text-cyan-300',
    label: 'Keep it live — custom domain + brand control',
  },
]

export const ConversionValueReceipt = ({
  isSignedIn,
  onClaim,
  onKeepPreview,
  onSignIn,
  projectName,
  proBuilderCount,
}: ConversionValueReceiptProps) => {
  const { priceLabel } = buildConversionValueReceipt(projectName) as ReceiptData

  const monthlyPrice = parseMonthlyUsd(priceLabel)
  const weeklyReframe = monthlyPrice ? formatWeeklyPrice(monthlyPrice) : null
  const hasSocialProof =
    typeof proBuilderCount === 'number' && proBuilderCount > 0

  const primaryAction = isSignedIn ? onClaim : onSignIn
  const primaryLabel = isSignedIn
    ? `Launch with Pro · ${priceLabel}`
    : 'Sign in to launch with Pro'
  const primaryAriaLabel = isSignedIn
    ? `Launch with Pro for ${priceLabel}`
    : 'Sign in to launch with Pro'

  return (
    <section
      aria-labelledby="conversion-value-receipt-title"
      data-testid="conversion-value-receipt"
      className="grid gap-4 p-4 text-white sm:gap-5 sm:p-5"
    >
      {/* Hero — tie to the actual project, not generic marketing fluff */}
      <div className="launch-enter text-center">
        <h2
          id="conversion-value-receipt-title"
          className="text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl"
        >
          {projectName ? (
            <>
              Ship <span className="text-cyan-300">{projectName}</span> today.
            </>
          ) : (
            <>Ship your site today.</>
          )}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-white/60">
          You've built it. Now own the domain, go live, and keep refining with
          AI.
        </p>
      </div>

      {/* Social proof — only when a real count is supplied */}
      {hasSocialProof ? (
        <p className="text-center text-xs text-white/50">
          <Sparkles
            className="mr-1 inline-block size-3.5 -translate-y-px text-amber-300"
            aria-hidden="true"
          />
          Join {proBuilderCount!.toLocaleString()} builders who launched with
          Pro this month
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-[minmax(0,0.72fr)_minmax(17rem,1.28fr)] sm:items-start sm:gap-5">
        {/* Perk chips — 3 outcome groups, scannable in <2s */}
        <div className="grid gap-2">
          {PERKS.map((perk) => {
            const Icon = perk.icon
            return (
              <div
                key={perk.label}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"
              >
                <span
                  className={cx(
                    'grid size-8 shrink-0 place-items-center rounded-lg bg-white/5',
                    perk.accent,
                  )}
                >
                  <Icon
                    className="size-4"
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                </span>
                <span className="text-sm font-medium text-white/85">
                  {perk.label}
                </span>
              </div>
            )
          })}
        </div>

        {/* Desktop proof point — hidden on mobile to keep the CTA immediate */}
        <figure className="relative hidden overflow-hidden rounded-2xl border border-cyan-200/20 bg-[#06111c] p-1 shadow-[0_0_0_1px_rgba(103,232,249,0.08)_inset,0_12px_30px_rgba(8,145,178,0.12)] ring-1 ring-white/5 sm:block">
          <video
            ref={startVideoPlayback}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            controls
            onCanPlay={handleVideoCanPlay}
            aria-label="Ship Fast Pro e-commerce demo"
            className="block aspect-video w-full rounded-xl object-cover"
          >
            <source src="/paywall/ecommercify.webm" type="video/webm" />
          </video>
          <button
            type="button"
            onClick={requestVideoFullscreen}
            aria-label="Open demo video fullscreen"
            className="absolute right-3 top-3 grid size-9 place-items-center rounded-full border border-white/20 bg-black/60 text-white shadow-lg backdrop-blur transition hover:scale-105 hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
          >
            <Maximize2 className="size-4" aria-hidden="true" />
          </button>
          <figcaption className="px-2 py-2 text-center text-xs font-medium text-white/60">
            A real storefront is included in Pro — skip a separate $39/mo
            Shopify bill.
          </figcaption>
        </figure>
      </div>

      {/* Price anchor + risk reversal */}
      <div className="text-center">
        <div className="inline-flex flex-col items-center gap-1">
          <span className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            {priceLabel}
          </span>
          {weeklyReframe ? (
            <span className="text-sm font-semibold text-emerald-300">
              Less than ${weeklyReframe}/week
            </span>
          ) : null}
        </div>
      </div>

      {/* Primary CTA — gradient glow, single dominant action */}
      <div className="relative grid gap-2">
        <div
          className="pointer-events-none absolute inset-x-4 -top-4 bottom-0 -z-10 rounded-full bg-emerald-400/12 blur-2xl"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={primaryAction}
          data-testid="conversion-value-receipt-primary"
          aria-label={primaryAriaLabel}
          className="group inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-cyan-300 to-emerald-300 px-6 py-3.5 text-sm font-extrabold text-[#03202a] shadow-[0_10px_30px_rgba(34,211,238,0.28)] transition-all hover:-translate-y-px hover:from-cyan-200 hover:to-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2"
        >
          <Rocket
            className="size-5 transition-transform duration-300 group-hover:-translate-y-0.5"
            strokeWidth={2.4}
            aria-hidden="true"
          />
          {primaryLabel}
          <ArrowRight
            className="size-4 transition-transform duration-300 group-hover:translate-x-0.5"
            strokeWidth={2.6}
            aria-hidden="true"
          />
        </button>
        <p className="text-center text-[11px] leading-relaxed text-white/40">
          Cancel anytime. Your free preview stays yours.
        </p>
      </div>

      {/* Secondary escape hatch — low-emphasis text link, not a co-equal button */}
      <div className="text-center">
        <button
          type="button"
          onClick={onKeepPreview}
          data-testid="conversion-value-receipt-secondary"
          aria-label="Keep the free preview and close this offer"
          className="text-xs font-medium text-white/45 underline-offset-2 transition-colors hover:text-white/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 focus-visible:outline-offset-2 focus-visible:underline"
        >
          Keep free preview
        </button>
      </div>
    </section>
  )
}
