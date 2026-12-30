/**
 * Baseline post / video call to action. When the site-link flag is off,
 * viewers comment the keyword and get the link by DM.
 * Hindi-targeted sessions (language 'hi') get Hinglish copy.
 */
export const CTA_KEYWORD = 'SITE'

/**
 * The only domain a video or post ever shows. A generated site's own
 * subdomain (e.g. `create-an-agentic-os-f978.ship-fast.ai`) is unreadable
 * and nobody types it, so the site-link CTA names the brand domain instead:
 * `VIDEO_SITE_DOMAIN` on screen, `SITE_LINK` in captions/descriptions.
 */
export const VIDEO_SITE_DOMAIN = 'ship-fast.ai'
export const SITE_LINK = `https://${VIDEO_SITE_DOMAIN}`

/** Sub-line under the on-video site-link pill. */
export const SITE_LINK_SUB = 'Make yours in seconds'

export type SiteCta = {
  /** Main line, e.g. `Comment "SITE" 👇`. */
  line: string
  /** Sub-line under it. */
  sub: string
}

export const siteCta = (language?: string): SiteCta =>
  language === 'hi'
    ? { line: `Comment karo "${CTA_KEYWORD}" 👇`, sub: 'link DM mein milega' }
    : { line: `Comment "${CTA_KEYWORD}" 👇`, sub: "we'll DM you the link" }

/** Two-line text block for captions and descriptions. */
export const siteCtaLines = (language?: string): string[] => {
  const { line, sub } = siteCta(language)
  return [line, sub]
}

/** On-video variant: same copy without the emoji (render hosts may lack an emoji font). */
export const siteCtaVideo = (language?: string): SiteCta => {
  const c = siteCta(language)
  return { ...c, line: c.line.replace(/\s*👇$/u, '') }
}

/** On-video site link: the URL without scheme or trailing slash, e.g. `my-site.ship-fast.ai`. */
export const siteLinkVideo = (url: string): string =>
  url
    .trim()
    .replace(/^https?:\/\//iu, '')
    .replace(/\/+$/u, '')
