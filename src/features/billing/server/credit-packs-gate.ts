/**
 * Credit packs are a sellable product that has not yet been through
 * reconciliation and acceptance evidence, so the launch contract keeps their
 * checkout closed. Pricing envs (`RAZORPAY_CREDITS_*_PAISE`) are already
 * populated in production, which means "configured" is *not* a safe proxy for
 * "should be sellable" — this gate is the switch, and it is closed unless the
 * operator opens it explicitly.
 *
 * Fail-closed by construction: absent, blank, malformed, and every value other
 * than the exact string `true` all mean disabled. There is no value an
 * accidental deploy can carry that silently opens the checkout.
 */

export const CREDIT_PACKS_ENABLED_ENV = 'BILLING_CREDIT_PACKS_ENABLED'

export const CREDIT_PACKS_DISABLED_MESSAGE =
  'Credit packs are not available for purchase.'

/** Stable code so a client can branch on this without string matching. */
export const CREDIT_PACKS_DISABLED_CODE = 'CREDIT_PACKS_DISABLED'

type CreditPacksEnv = { BILLING_CREDIT_PACKS_ENABLED?: string }

export const areCreditPacksEnabled = (
  env: CreditPacksEnv = process.env as CreditPacksEnv,
): boolean => (env.BILLING_CREDIT_PACKS_ENABLED ?? '').trim() === 'true'
