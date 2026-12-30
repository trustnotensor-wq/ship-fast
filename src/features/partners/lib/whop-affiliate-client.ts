import {
  normalizeWhopAffiliateCode,
  WHOP_AFFILIATE_QUERY_PARAM,
} from '../../../../convex/lib/whop_affiliate'
import { getReferralAuthToken } from '@/features/referrals/lib/referral-client'

export { WHOP_AFFILIATE_QUERY_PARAM }

export const WHOP_AFFILIATE_PENDING_KEY = 'shipfast_whop_aff_pending'
export const WHOP_AFFILIATE_PENDING_AT_KEY = 'shipfast_whop_aff_pending_at'
export const WHOP_AFFILIATE_DONE_KEY = 'shipfast_whop_aff_recorded'

function getStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function readPendingWhopAffiliate(): string | null {
  return getStorage()?.getItem(WHOP_AFFILIATE_PENDING_KEY) ?? null
}

export function readPendingWhopAffiliateCapturedAt(): number | null {
  const value = getStorage()?.getItem(WHOP_AFFILIATE_PENDING_AT_KEY)
  if (!value) return null
  const capturedAt = Number(value)
  return Number.isFinite(capturedAt) && capturedAt > 0 ? capturedAt : null
}

export function hasRecordedWhopAffiliate(): boolean {
  return Boolean(getStorage()?.getItem(WHOP_AFFILIATE_DONE_KEY))
}

/** First touch: a later `?a=` never replaces the first captured code. */
export function storePendingWhopAffiliate(
  code: string,
  capturedAt = Date.now(),
): void {
  const storage = getStorage()
  if (!storage || !code) return
  if (storage.getItem(WHOP_AFFILIATE_DONE_KEY)) return
  if (storage.getItem(WHOP_AFFILIATE_PENDING_KEY)) return
  storage.setItem(WHOP_AFFILIATE_PENDING_KEY, code)
  storage.setItem(WHOP_AFFILIATE_PENDING_AT_KEY, String(capturedAt))
}

export function markWhopAffiliateRecorded(): void {
  const storage = getStorage()
  if (!storage) return
  storage.setItem(WHOP_AFFILIATE_DONE_KEY, '1')
  storage.removeItem(WHOP_AFFILIATE_PENDING_KEY)
  storage.removeItem(WHOP_AFFILIATE_PENDING_AT_KEY)
}

export function clearPendingWhopAffiliate(): void {
  const storage = getStorage()
  storage?.removeItem(WHOP_AFFILIATE_PENDING_KEY)
  storage?.removeItem(WHOP_AFFILIATE_PENDING_AT_KEY)
}

/**
 * Capture `?a=<code>` from a URL. Returns the URL without the param when one
 * was present (valid or not), so the caller can clean the address bar.
 */
export function captureWhopAffiliateFromUrl(
  href: string,
  capturedAt = Date.now(),
): string | null {
  const url = new URL(href)
  if (!url.searchParams.has(WHOP_AFFILIATE_QUERY_PARAM)) return null
  const code = normalizeWhopAffiliateCode(
    url.searchParams.get(WHOP_AFFILIATE_QUERY_PARAM),
  )
  if (code) storePendingWhopAffiliate(code, capturedAt)
  url.searchParams.delete(WHOP_AFFILIATE_QUERY_PARAM)
  return url.toString()
}

export type WhopAffiliateClaimResult = {
  claimed: boolean
  reason: 'claimed' | 'already_attributed' | 'invalid_code'
}

function isClaimResult(value: unknown): value is WhopAffiliateClaimResult {
  if (value === null || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.claimed === 'boolean' && typeof record.reason === 'string'
  )
}

/** POST the captured code; null means "retry later" (no token / network). */
export async function postWhopAffiliateAttribution(
  code: string,
): Promise<WhopAffiliateClaimResult | null> {
  const token = await getReferralAuthToken()
  if (!token) return null
  try {
    const response = await fetch('/api/whop/affiliate-attribution', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code }),
    })
    if (response.status === 400) {
      return { claimed: false, reason: 'invalid_code' }
    }
    if (!response.ok) return null
    const data: unknown = await response.json()
    return isClaimResult(data) ? data : null
  } catch {
    return null
  }
}
