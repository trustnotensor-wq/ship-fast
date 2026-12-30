import { ArrowUpRight, Sparkles } from 'lucide-react'

import {
  MAX_ANON_PER_DAY,
  MAX_FREE_AUTH_PER_DAY,
} from '@/features/billing/server/billing-constants'

type SignUpBonusOptionProps = {
  onSignUp: () => void
}

const extraGenerations = Math.max(0, MAX_FREE_AUTH_PER_DAY - MAX_ANON_PER_DAY)

/**
 * "Hot" free sign-up CTA shown inside the paywall for anonymous users who have
 * exhausted their daily anonymous quota. Sits above the Pro value receipt so the
 * user sees a no-cost path to more generations before the paid offer.
 *
 * Sign-up moves them from MAX_ANON_PER_DAY → MAX_FREE_AUTH_PER_DAY daily
 * generations, so the headline is the delta ("N more generations").
 */
export function SignUpBonusOption({ onSignUp }: SignUpBonusOptionProps) {
  return (
    <div
      data-testid="signup-bonus-option"
      className="relative overflow-hidden rounded-2xl border border-amber-300/30 bg-[linear-gradient(135deg,rgba(251,191,36,0.14)_0%,rgba(244,114,182,0.08)_100%)] p-4"
    >
      <div
        className="pointer-events-none absolute -top-8 -right-6 size-28 rounded-full bg-amber-400/12 blur-2xl"
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-300/40 bg-amber-300/15 text-amber-200">
            <Sparkles className="size-5" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-200">
              Free · No card needed
            </p>
            <p className="mt-0.5 text-sm font-bold leading-snug text-white">
              Sign up to unlock {extraGenerations} more generations
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-white/55">
              Get {MAX_FREE_AUTH_PER_DAY} daily generations with a free account
              — up from {MAX_ANON_PER_DAY} as a guest.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignUp}
          data-testid="signup-bonus-option-cta"
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-amber-300 sm:w-auto px-4 py-2.5 text-sm font-extrabold text-[#2a1a03] shadow-[0_6px_20px_rgba(251,191,36,0.28)] transition-transform hover:-translate-y-px hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200 focus-visible:outline-offset-2"
        >
          Sign up free
          <ArrowUpRight className="size-4" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  )
}
