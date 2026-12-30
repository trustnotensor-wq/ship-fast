import { getReferralAuthToken } from '@/features/referrals/lib/referral-client'

/**
 * GET `/api/random-prompt` with the signed-in admin's Clerk token. The route
 * spends model budget and is admin-only (#311); without the token it answers
 * 404, which callers already treat as a failed fetch.
 */
export const fetchRandomPrompts = async (query: string): Promise<Response> => {
  const token = await getReferralAuthToken()
  return fetch(`/api/random-prompt?${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
}
