import { useHydrated } from '@tanstack/react-router'

import {
  type QuotaPeriod,
  useAuthUserStore,
} from '@/shared/auth/auth-user-store'

/** Paid / admin / pioneer quota reads report this as "no daily cap". */
const UNLIMITED_DAILY_LIMIT = 999

type DailyAllowance = {
  used: number
  dailyLimit: number
  remaining: number
  isAnonymous: boolean
  period: QuotaPeriod
}

/**
 * The spec's per-day counter ("1 of 2 free today" anonymous, "2 of 5 today"
 * signed in). At exhaustion it states which limit was hit. `null` when there
 * is no cap to show (Pro, admin) or nothing has loaded yet.
 */
export const formatDailyAllowance = ({
  used,
  dailyLimit,
  remaining,
  isAnonymous,
  period,
}: DailyAllowance): string | null => {
  if (dailyLimit <= 0 || dailyLimit >= UNLIMITED_DAILY_LIMIT) return null
  if (remaining <= 0) {
    return period === 'this month'
      ? 'Monthly limit reached'
      : 'Daily limit reached'
  }
  const shown = Math.min(Math.max(used, 0), dailyLimit)
  return isAnonymous
    ? `${shown} of ${dailyLimit} free today`
    : `${shown} of ${dailyLimit} today`
}

/**
 * The live per-day generation allowance from the backend quota status
 * (`useQuotaSync` → `getQuotaStatusLive` / `getQuotaStatusLiveAnon`). AI
 * refinements do not spend it. Nothing is counted on the client beyond the
 * store's own optimistic bump after a launch.
 */
export function useDailyAllowanceLabel(): string | null {
  const hydrated = useHydrated()
  const user = useAuthUserStore()
  const dailyLimit = user.quotaDailyLimit.get()
  const remaining = user.quotaRemaining.get()
  const loading = user.quotaLoading.get()
  const label = formatDailyAllowance({
    used: Math.max(dailyLimit - remaining, user.quotaOptimisticCount.get()),
    dailyLimit,
    remaining,
    isAnonymous: user.quotaIsAnonymous.get(),
    period: user.quotaPeriod.get(),
  })
  // The store is hydrated from localStorage only in the browser.
  return hydrated && !loading ? label : null
}

export function DailyAllowanceLabel() {
  const label = useDailyAllowanceLabel()
  if (label === null) return null
  return (
    <span
      data-testid="daily-allowance-label"
      className="text-[11px] font-semibold uppercase tracking-[0.08em] text-cyan-200/70"
    >
      {label}
    </span>
  )
}
