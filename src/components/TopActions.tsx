import { Link, useHydrated, useRouterState } from '@tanstack/react-router'
import { Menu } from 'lucide-react'
import { HomepageAuthControls } from '@/components/HomepageAuthControls'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { GlassPillButton } from '@/features/home/components/GlassPill'
import { isClerkClientEnabled } from '@/shared/auth/clerk-runtime'
import { useAuthUserStore } from '@/shared/auth/auth-user-store'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'
import { SsrAuthDetailsBoundary } from '@/shared/auth/SsrAuthDetailsBoundary'

const isClerkConfigured = isClerkClientEnabled()

const pillClass =
  'pill--top-actions min-h-9 px-4 py-0 font-sans text-[13px] font-medium text-[#f0f0f5] [&>span:last-child]:gap-1.5'

export const TopActions = () => {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  // Server-rendered: the request middleware verified the Clerk session
  // locally, so the first HTML chunk already has the signed-in/out links. The
  // Pro state is streamed later in the same response (the desktop Pricing
  // link is the only part that waits for it); clerk-js and the live Convex
  // subscription take over after hydration.
  const { isSignedIn } = useOptionalAuth()
  const { hasPro, isLoading: isProLoading } = useProStatus({
    enabled: isSignedIn,
  })
  // The quota lives in a localStorage-backed store the server cannot read;
  // render it only after hydration so the server HTML and first client
  // render agree.
  const hydrated = useHydrated()
  const user = useAuthUserStore()

  // Quota counter (anonymous users only). The counter reflects actual
  // generations used out of the live daily limit. The limit is 2 by default
  // and becomes 3 once the share bonus is claimed (server raises
  // quotaDailyLimit to MAX_ANON_PER_DAY_WITH_BONUS) — so the bonus generation
  // is visible in the counter (e.g. "2/3" after claiming, not stuck at "2/2").
  // The numerator is capped at limit+1 so the counter shows one overflow
  // state ("3/2" or "4/3") once at exhaustion instead of climbing further.
  const anonLimit = user.quotaDailyLimit.get()
  const rawAnonCount = Math.max(
    anonLimit - user.quotaRemaining.get(),
    user.quotaOptimisticCount.get(),
  )
  const displayLimit = anonLimit
  const anonCount = Math.min(rawAnonCount, displayLimit + 1)
  const showAnonQuota = hydrated && !isSignedIn && anonLimit > 0

  // Role-based menu visibility. Pricing shows for anonymous, loading, and
  // free users — only confirmed Pro users hide it.
  const showPricing = !isSignedIn || !hasPro
  const showHome = pathname !== '/'
  const pricingLink = (
    <Link
      className="font-sans text-[15px] font-medium text-[#c8cedb] transition-colors hover:text-white"
      to="/pricing"
      preload="render"
      viewTransition
    >
      Pricing
    </Link>
  )
  const showMySites = isSignedIn
  const showAbout = !isSignedIn

  return (
    <nav
      className="pointer-events-none fixed inset-x-0 top-0 z-[210] flex items-center justify-start gap-2 bg-transparent px-4 py-4 lg:px-10 lg:py-8"
      aria-label="Primary"
    >
      <div className="pointer-events-auto ml-auto flex items-center gap-2 lg:gap-8">
        {showAnonQuota ? (
          <span
            className="font-mono text-[11px] font-medium tabular-nums text-white/50 lg:text-[12px]"
            data-testid="anon-quota-counter"
            aria-label={`${anonCount} of ${displayLimit} free generations used today`}
          >
            {anonCount}/{displayLimit}
          </span>
        ) : null}
        <div className="hidden items-center gap-8 lg:flex">
          {showHome ? (
            <Link
              className="font-sans text-[15px] font-medium text-[#c8cedb] transition-colors hover:text-white"
              to="/"
              preload="render"
              viewTransition
            >
              Home
            </Link>
          ) : null}
          {isSignedIn ? (
            <SsrAuthDetailsBoundary fallback={pricingLink}>
              {(details) =>
                (isProLoading ? details?.hasPro === true : hasPro)
                  ? null
                  : pricingLink
              }
            </SsrAuthDetailsBoundary>
          ) : (
            pricingLink
          )}
          {showAbout ? (
            <Link
              className="font-sans text-[15px] font-medium text-[#c8cedb] transition-colors hover:text-white"
              to="/about"
              preload="render"
              viewTransition
            >
              About
            </Link>
          ) : null}
          {showMySites ? (
            <Link
              className="font-sans text-[15px] font-medium text-[#c8cedb] transition-colors hover:text-white"
              to="/my-sites"
              preload="render"
              viewTransition
            >
              My sites
            </Link>
          ) : null}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="grid size-11 place-items-center rounded-full border border-white/15 bg-[#0b0d14]/85 text-white shadow-[0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-sm transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="min-w-44 border-white/12 !bg-[#0b0d14]/95 p-2 text-white shadow-[0_18px_48px_rgba(0,0,0,0.45)] backdrop-blur-xl lg:hidden"
          >
            {showHome ? (
              <DropdownMenuItem asChild>
                <Link to="/" preload="render" viewTransition>
                  Home
                </Link>
              </DropdownMenuItem>
            ) : null}
            {showPricing ? (
              <DropdownMenuItem asChild>
                <Link to="/pricing" preload="render" viewTransition>
                  Pricing
                </Link>
              </DropdownMenuItem>
            ) : null}
            {showAbout ? (
              <DropdownMenuItem asChild>
                <Link to="/about" preload="render" viewTransition>
                  About
                </Link>
              </DropdownMenuItem>
            ) : null}
            {showMySites ? (
              <DropdownMenuItem asChild>
                <Link to="/my-sites" preload="render" viewTransition>
                  My sites
                </Link>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {isClerkConfigured ? (
          <HomepageAuthControls autoOpen={false} />
        ) : (
          <GlassPillButton className={pillClass}>Sign up</GlassPillButton>
        )}
      </div>
    </nav>
  )
}
