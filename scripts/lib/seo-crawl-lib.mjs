/**
 * Validation rules for a crawled page.
 *
 * Pure over already-fetched HTML so the rules can be tested without a server,
 * and so a failure names the page and the rule rather than a network error.
 */

/** Routes a crawler must never be pointed at from a public page. */
export const PRIVATE_ROUTE_MARKERS = ['/generate/', '/api/']

export const check = (name, ok, detail) => ({ name, ok, detail })

const attr = (tag, name) =>
  tag?.match(new RegExp(`${name}=["']([^"']*)["']`, 'i'))?.[1] ?? ''

const meta = (html, key, kind = 'name') =>
  attr(
    html.match(new RegExp(`<meta[^>]*${kind}=["']${key}["'][^>]*>`, 'i'))?.[0],
    'content',
  )

export const extractPageFacts = (html) => ({
  title: html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '',
  description: meta(html, 'description'),
  robots: meta(html, 'robots'),
  canonical: attr(
    html.match(/<link[^>]*rel=["']canonical["'][^>]*>/i)?.[0],
    'href',
  ),
  ogTitle: meta(html, 'og:title', 'property'),
  ogDescription: meta(html, 'og:description', 'property'),
  jsonLd: [
    ...html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ].map((match) => match[1]),
})

/**
 * @param page.path      route under test
 * @param page.origin    expected canonical origin
 * @param page.indexable whether this route should be crawlable
 */
export const validateCrawledPage = (html, page) => {
  const facts = extractPageFacts(html ?? '')
  const checks = []

  checks.push(
    check(
      'has a title',
      facts.title.length > 0 && facts.title.length <= 70,
      `${facts.title.length} chars`,
    ),
  )
  checks.push(
    check(
      'has a description',
      facts.description.length > 0,
      `${facts.description.length} chars`,
    ),
  )

  const noindex = /noindex/i.test(facts.robots)
  checks.push(
    page.indexable
      ? check('is indexable', !noindex, facts.robots || '(default)')
      : // A private route must say so itself. robots.txt only asks a
        // well-behaved crawler not to fetch, and says nothing about a URL
        // reached from a share link or a referrer.
        check('is marked noindex', noindex, facts.robots || '(none)'),
  )

  if (facts.canonical !== '') {
    checks.push(
      check(
        'canonical is on the expected origin',
        facts.canonical.startsWith(page.origin),
        facts.canonical,
      ),
    )
    checks.push(
      check(
        'canonical points at no private route',
        !PRIVATE_ROUTE_MARKERS.some((marker) =>
          facts.canonical.includes(marker),
        ),
        facts.canonical,
      ),
    )
  } else if (page.indexable) {
    checks.push(check('has a canonical', false, '(absent)'))
  }

  for (const block of facts.jsonLd) {
    let parsed
    try {
      parsed = JSON.parse(block)
    } catch {
      checks.push(check('json-ld parses', false, 'invalid JSON'))
      continue
    }
    checks.push(check('json-ld parses', true, ''))

    const serialized = JSON.stringify(parsed)
    // Claims a search engine renders as fact. On our own marketing pages we
    // publish none of them, so any appearance is fabricated.
    const fabricated = ['aggregateRating', 'ratingValue', 'reviewCount'].filter(
      (claim) => serialized.includes(claim),
    )
    checks.push(
      check(
        'json-ld invents no rating',
        fabricated.length === 0,
        fabricated.join(', '),
      ),
    )
  }

  return { path: page.path, checks, ok: checks.every((entry) => entry.ok) }
}

export const summarizeCrawl = (pages) => ({
  pages: pages.length,
  failed: pages.filter((page) => !page.ok).length,
  ok: pages.every((page) => page.ok),
})
