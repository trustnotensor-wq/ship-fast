/**
 * Whop affiliate code carried on creator links as `?a=<code>`.
 *
 * Not verified: whether Whop's `affiliate_code` checkout field takes the
 * creator's Whop username or a separate code
 * (docs/marketing/whop-diwali-2026/plan/whop-api-facts.md §4). The value is
 * stored and forwarded exactly as captured (trimmed, case preserved) so
 * whichever form the owner hands to creators reaches Whop unchanged.
 */
export const WHOP_AFFILIATE_QUERY_PARAM = 'a'

const WHOP_AFFILIATE_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function normalizeWhopAffiliateCode(
  value: string | null | undefined,
): string | null {
  const code = (value ?? '').trim()
  return WHOP_AFFILIATE_CODE_PATTERN.test(code) ? code : null
}
