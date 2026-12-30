/** Hard monthly cap for free (no subscription) users */
export const MAX_FREE_PER_MONTH = 10

/** Hard monthly cap for paid (subscribed) users */
export const MAX_PAID_PER_MONTH = 30

/** Hard monthly cap for anonymous (unauthenticated) users */
export const MAX_ANON_PER_MONTH = 10

/** Unlimited credits sentinel used for paywalled-free access */
export const UNLIMITED_CREDITS = 999

/** Per-day cap for anonymous (unauthenticated) users */
export const MAX_ANON_PER_DAY = 2

/** Per-day cap for anonymous users after claiming the share bonus (2 + 1) */
export const MAX_ANON_PER_DAY_WITH_BONUS = 3

/** Per-day cap for authenticated free users */
export const MAX_FREE_AUTH_PER_DAY = 5

/** +1 daily generation granted when anonymous user shares on social */
export const SHARE_BONUS_EXTRA = 1

/** Per 10-min window per authenticated user */
export const MAX_PER_USER = 5

/** Per 10-min window per IP */
export const MAX_PER_IP = 10

/** Per 10-min window per IP when authenticated */
export const MAX_PER_IP_AUTHED = 30

/** Max concurrent in-progress generations per user/IP */
export const MAX_CONCURRENT_PER_USER = 2

/**
 * Failed generations are free — that is the product contract. These bound how
 * many failures per window stay free before each additional failed generation
 * is charged like a successful one. See `countSessionsTowardQuota` in
 * `billing_quota_accounting.ts` for why a flat per-window allowance is a
 * sufficient bound against unbounded retries.
 *
 * Daily: 2 covers a transient failure plus one retry without materially
 * eroding MAX_ANON_PER_DAY (2) or MAX_FREE_AUTH_PER_DAY (5).
 *
 * Monthly: 5 covers infrastructure-level failures (provider outage, stall
 * reaper) for a paid user on MAX_PAID_PER_MONTH (30) — a ~17% failure budget —
 * while capping a repeat offender's free work at 5 full generations per month.
 */
export const FREE_FAILED_GENERATIONS_PER_DAY = 2
export const FREE_FAILED_GENERATIONS_PER_MONTH = 5

/** Rate limit sliding window (5 minutes) */
export const RATE_WINDOW_MS = 5 * 60 * 1000

/** Monthly window (30 days) */
export const MONTHLY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/** Daily window (24 hours) */
export const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000
