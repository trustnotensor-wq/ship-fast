import { useEffect } from 'react'

import { isClerkSignedIn } from '@/features/referrals/lib/referral-client'
import { getEarliestPendingAcquisition } from '@/features/partners/lib/acquisition-client'
import {
  captureWhopAffiliateFromUrl,
  clearPendingWhopAffiliate,
  markWhopAffiliateRecorded,
  postWhopAffiliateAttribution,
  readPendingWhopAffiliate,
  WHOP_AFFILIATE_QUERY_PARAM,
} from '@/features/partners/lib/whop-affiliate-client'

const POLL_INTERVAL_MS = 2000
const MAX_ATTEMPT_WINDOW_MS = 120000

/**
 * Whop creator links carry `?a=<code>`. Same pattern as `useReferralCapture`:
 *   1. Save the code first-touch in localStorage and clean the URL.
 *   2. Once signed in, claim it as `acquisitionAttributions{source:
 *      'whop_affiliate'}` — only while it is the earliest pending source, so
 *      first touch wins across referral, Dub and Whop links. The server also
 *      refuses to overwrite an existing attribution.
 */
/**
 * One immediate claim of a still-pending creator code, awaited right before
 * Pro checkout. The polling claim in `useWhopAffiliateCapture` stops 120 s
 * after page load and a modal Clerk sign-in does not reload the page, so a
 * buyer who browsed longer than that before signing in reached checkout with
 * the code still only in localStorage and the creator was never credited.
 * Never throws and never blocks checkout on failure.
 */
/** Once the code is stored server-side, the `?a=` in the URL has done its job. */
function removeWhopAffiliateParamFromAddressBar(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(WHOP_AFFILIATE_QUERY_PARAM)) return
  url.searchParams.delete(WHOP_AFFILIATE_QUERY_PARAM)
  window.history.replaceState(window.history.state, '', url.toString())
}

export async function claimPendingWhopAffiliateBeforeCheckout(): Promise<void> {
  try {
    if (typeof window === 'undefined' || !readPendingWhopAffiliate()) return
    const earliest = getEarliestPendingAcquisition()
    if (earliest === null || earliest.source !== 'whop_affiliate') return
    if (!isClerkSignedIn()) return
    const result = await postWhopAffiliateAttribution(earliest.sourceKey)
    if (result === null) return
    if (result.reason === 'invalid_code') clearPendingWhopAffiliate()
    else markWhopAffiliateRecorded()
    removeWhopAffiliateParamFromAddressBar()
  } catch {
    // Attribution is best-effort; checkout proceeds regardless.
  }
}

export function useWhopAffiliateCapture(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return
    // Keep `?a=` in the address bar until the code is on the account: an
    // Instagram/TikTok in-app browser often cannot sign in, and "Open in
    // Chrome" carries only the URL, not this browser's storage.
    captureWhopAffiliateFromUrl(window.location.href)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!readPendingWhopAffiliate()) return

    const startedAt = Date.now()
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | undefined

    const stop = () => {
      if (timer) clearInterval(timer)
      timer = undefined
    }

    const attempt = async () => {
      if (Date.now() - startedAt > MAX_ATTEMPT_WINDOW_MS) {
        stop()
        return
      }
      const earliest = getEarliestPendingAcquisition()
      if (earliest === null) {
        stop()
        return
      }
      if (earliest.source !== 'whop_affiliate' || !isClerkSignedIn()) return

      const result = await postWhopAffiliateAttribution(earliest.sourceKey)
      if (cancelled || result === null) return
      if (result.reason === 'invalid_code') clearPendingWhopAffiliate()
      else markWhopAffiliateRecorded()
      removeWhopAffiliateParamFromAddressBar()
      stop()
    }

    void attempt()
    timer = setInterval(() => void attempt(), POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      stop()
    }
  }, [])
}
