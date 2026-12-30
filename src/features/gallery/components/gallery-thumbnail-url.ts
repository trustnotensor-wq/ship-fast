/**
 * Build a wsrv.nl-proxied, CDN-cached thumbnail URL for a gallery card.
 *
 * The origin image is the session's preview PNG at
 * `/api/images/$sessionId?v=$updatedAt` — a versioned, immutable URL (a new
 * edit mints a new `updatedAt`, so a given versioned URL never changes
 * content). wsrv.nl fetches it once, resizes/re-encodes it, and caches the
 * result at 300+ Cloudflare edge locations with a far-future (1-year) browser
 * cache header. This makes the thumbnail load essentially instantly on
 * repeat views from anywhere in the world.
 *
 * Returns `null` when:
 * - the session has no valid `updatedAt` (no versioned URL to proxy), or
 * - the current origin is not publicly reachable (localhost dev — wsrv.nl
 *   cannot fetch a local server, so the placeholder is skipped and the
 *   iframe-only render path takes over).
 *
 * @see https://wsrv.nl/docs/
 */
export function buildGalleryThumbnailWsrvUrl(
  session: { sessionId: string; updatedAt?: number | null },
  origin: string,
): string | null {
  if (
    typeof session.updatedAt !== 'number' ||
    !Number.isFinite(session.updatedAt)
  ) {
    return null
  }
  // wsrv.nl can only fetch publicly reachable origins. On localhost / private
  // hosts the proxy would error — skip the placeholder there and let the
  // iframe render on its own.
  if (!isPubliclyReachableOrigin(origin)) return null

  const originImageUrl = `${origin}/api/images/${encodeURIComponent(session.sessionId)}?v=${encodeURIComponent(String(session.updatedAt))}`

  // Small + low-quality is fine: this image is shown blurred as a placeholder,
  // so resolution is invisible. Keeps the payload tiny for instant loads.
  // `maxage=1y` sets the browser Cache-Control max-age to 1 year; the wsrv.nl
  // CDN edge cache is independent and also long-lived.
  const params = new URLSearchParams({
    url: originImageUrl,
    w: '320',
    h: '200',
    fit: 'cover',
    output: 'webp',
    q: '70',
    maxage: '1y',
  })

  return `https://wsrv.nl/?${params.toString()}`
}

const isPubliclyReachableOrigin = (origin: string): boolean => {
  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  const host = parsed.hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
    return false
  }
  // IPv6 loopback (with or without brackets).
  if (host === '[::1]' || host === '::1') return false
  // Common dev-only hostnames.
  if (host.endsWith('.local') || host.endsWith('.test')) return false
  return true
}
