import { lookupIpCountry } from '@/lib/ip-country'
import { resolveTrustedClientIp } from '@/lib/trusted-client-ip'

export type PaymentGateway = 'razorpay' | 'whop'
export type PaymentCurrency = 'inr'

/**
 * Pro subscriptions are routed by the buyer's IP country: India pays through
 * Razorpay, every other country (and an unknown country) through Whop. A buyer
 * referred by a Whop affiliate pays through Whop whatever their country, so
 * Whop can credit the creator (PRODUCT-SPEC "India payment provider").
 * Credit packs exist only on Razorpay, so they always go there.
 */
export const resolvePaymentGateway = (
  countryCode?: string | null,
  mode: 'subscription' | 'credit_pack' = 'subscription',
  affiliateReferred = false,
): PaymentGateway => {
  if (mode === 'credit_pack') return 'razorpay'
  if (affiliateReferred) return 'whop'
  return countryCode?.trim().toUpperCase() === 'IN' ? 'razorpay' : 'whop'
}

/**
 * The country of the connecting client IP, from the local GeoLite2-Country
 * database. Client-sent country headers and Accept-Language are never read;
 * `X-Forwarded-For` counts only when the TCP peer is the local reverse proxy
 * (see `resolveTrustedClientIp`). `null` means unknown, which routes to Whop.
 */
export const resolveRequestCountry = (
  request: Request,
  lookup: (ip: string | null) => Promise<string | null> = lookupIpCountry,
): Promise<string | null> => lookup(resolveTrustedClientIp(request))

// The Whop Pro plan (plan_ueKsapmWJuoN9) is also priced in INR; Whop shows
// local currency to non-INR buyers (adaptive pricing).
export const resolvePaymentCurrency = (
  _gateway: PaymentGateway,
): PaymentCurrency => 'inr'

export const isGatewayConfigured = (
  gateway: PaymentGateway,
  env: Record<string, string | undefined> = process.env as Record<
    string,
    string | undefined
  >,
): boolean => {
  if (gateway === 'whop') {
    return Boolean(env.WHOP_API_KEY?.trim() && env.WHOP_PRO_PLAN_ID?.trim())
  }
  return Boolean(
    env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_PRO_PLAN_ID,
  )
}
