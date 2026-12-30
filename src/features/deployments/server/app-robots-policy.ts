/**
 * Crawler policy for the Ship Fast **application** itself.
 *
 * This is deliberately separate from `createRobotsTxt`, which produces the
 * `robots.txt` shipped inside every generated customer site. Those two policies
 * must never converge: adding `Disallow: /generate/` to the shared builder
 * would write a Ship Fast routing rule into a customer's exported site, and
 * making the app policy as permissive as the customer one leaves private
 * dashboards crawlable. Public generated sites stay fully indexable.
 */

/**
 * Application paths that must never be indexed.
 *
 * `/generate/` is the authenticated generation dashboard — it renders paid and
 * private sessions. `/api/` is a machine surface with no crawlable content.
 * `/my-sites` and `/referrals` are auth-gated. `/preview/` and `/deployed/` are
 * transient preview renderings of generated sites on the main origin — the
 * canonical customer site lives on its own subdomain, so the main-origin
 * preview path is a duplicate-content source. `/export/` is a machine download
 * surface. `/gallery-preview` is a headless screenshot target. `/playground`,
 * `/eval`, `/feedback`, and `/health` are internal app/dev surfaces with no
 * crawlable marketing content.
 *
 * Paths are listed without a trailing slash so the prefix rule covers both the
 * exact route (`/my-sites`) and everything beneath it (`/my-sites/...`) — the
 * old trailing-slash form left the page itself crawlable.
 */
export const APP_DISALLOWED_CRAWL_PATHS = [
  '/api',
  '/generate',
  '/my-sites',
  '/referrals',
  '/preview',
  '/deployed',
  '/export',
  '/gallery-preview',
  '/playground',
  '/eval',
  '/feedback',
  '/health',
] as const

/** The `X-Robots-Tag` value for a private or non-existent application route. */
export const NOINDEX_ROBOTS_TAG = 'noindex, nofollow'

/**
 * Header map marking a response as non-indexable.
 *
 * A header is required in addition to the `robots.txt` rule and the `<meta>`
 * tag: `robots.txt` only asks well-behaved crawlers not to *fetch*, and a
 * `<meta>` tag is invisible to a crawler that reads only headers or that
 * receives a non-HTML response.
 */
export const noindexHeaders = (): Record<string, string> => ({
  'X-Robots-Tag': NOINDEX_ROBOTS_TAG,
})

/** `<meta name="robots">` descriptor for a private application route head. */
export const noindexMeta = () => ({
  name: 'robots',
  content: NOINDEX_ROBOTS_TAG,
})

/**
 * `robots.txt` body for the Ship Fast application origin.
 *
 * Public marketing, gallery, and pricing pages stay allowed; private
 * application surfaces are disallowed explicitly.
 */
export function createAppRobotsTxt(siteUrl: string): string {
  const disallow = APP_DISALLOWED_CRAWL_PATHS.map(
    (path) => `Disallow: ${path}`,
  ).join('\n')
  return `User-agent: *\nAllow: /\n${disallow}\n\nSitemap: ${siteUrl}/sitemap.xml\n`
}
