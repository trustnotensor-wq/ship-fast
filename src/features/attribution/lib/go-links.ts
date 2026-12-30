/**
 * Tracked per-platform links: /go/<platform>. The plain link is the one in a
 * profile bio; the comment-to-DM bot sends `?via=dm`, so the two are counted
 * apart instead of every bio click looking like DM traffic.
 */

export const GO_PLATFORM_SOURCES = {
  ig: 'instagram',
  fb: 'facebook',
  tt: 'tiktok',
  yt: 'youtube',
} as const

/**
 * Attribution params a /go link carries through to the landing page: the
 * Whop creator code (`a`) and the native referral code (`ref`). Dropping
 * them meant a creator's "Comment SITE" DM link credited nobody.
 */
const FORWARDED_PARAMS = ['a', 'ref'] as const
const SAFE_CODE = /^[A-Za-z0-9_-]{1,64}$/

/** Redirect target (always a relative URL) for a /go/<platform> hit. */
export const resolveGoRedirect = (
  platform: string | undefined,
  incomingSearch = '',
): string => {
  const source = Object.hasOwn(GO_PLATFORM_SOURCES, platform ?? '')
    ? GO_PLATFORM_SOURCES[platform as keyof typeof GO_PLATFORM_SOURCES]
    : null
  const incoming = new URLSearchParams(incomingSearch)
  const campaign = incoming.get('via') === 'dm' ? 'comment_dm' : 'bio'
  const params = new URLSearchParams(
    source
      ? { utm_source: source, utm_medium: 'social', utm_campaign: campaign }
      : {},
  )
  for (const key of FORWARDED_PARAMS) {
    const value = incoming.get(key)?.trim()
    if (value && SAFE_CODE.test(value)) params.set(key, value)
  }
  const query = params.toString()
  return query ? `/?${query}` : '/'
}

export const createGoRedirectResponse = (
  platform: string | undefined,
  incomingSearch = '',
) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: resolveGoRedirect(platform, incomingSearch),
      'Cache-Control': 'no-store',
    },
  })
