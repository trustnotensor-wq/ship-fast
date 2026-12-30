/**
 * The single source of truth for what Pro costs and what the referral reward
 * is worth, on every payment provider (Razorpay in India, Whop elsewhere).
 *
 * Dependency-free so the Convex backend, the web server, the pricing UI and
 * the price-drift check (`scripts/verify/verify-price-book.ts`) all read the
 * same numbers. Provider plans are configuration that must MATCH this book;
 * the drift check fails when a live plan disagrees.
 *
 * Referral rule (PRODUCT-SPEC "Referral reward"): a referral counts once the
 * referred user has paid for Pro and is still subscribed `holdDays` later.
 * `holdDays: 0` (owner decision 2026-11-05) counts it right after payment.
 * `threshold` counted referrals unlock `discountPercent` off the referrer's
 * own Pro for life. Unlock and the discount are permanent: Whop cannot remove
 * a promo from a membership, so a revocable rule could not be kept there.
 */
export const PRO_PRICE_BOOK = {
  /** ISO 4217, lower case as both providers expect it. */
  currency: 'inr',
  /** Pro price per billing period, in rupees, before tax. */
  monthlyPrice: 999,
  billingPeriodDays: 30,
  referral: {
    threshold: 2,
    holdDays: 0,
    discountPercent: 50,
  },
} as const

/** The referrer's discounted Pro price per period, in rupees (₹499.50). */
export const PRO_REFERRAL_MONTHLY_PRICE =
  (PRO_PRICE_BOOK.monthlyPrice *
    (100 - PRO_PRICE_BOOK.referral.discountPercent)) /
  100

/** Rupees → paise (Razorpay amounts are integer paise). */
export const rupeesToPaise = (rupees: number): number =>
  Math.round(rupees * 100)

export const REFERRAL_HOLD_MS =
  PRO_PRICE_BOOK.referral.holdDays * 24 * 60 * 60 * 1000
