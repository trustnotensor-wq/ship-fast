/**
 * Oracles for the release smoke gate.
 *
 * Each check is a pure verdict over one observation, so the rules can be tested
 * without a deployed service. The gate distinguishes three outcomes, and the
 * distinction is the point:
 *
 *   pass    — the oracle was evaluated and held
 *   fail    — the oracle was evaluated and did not hold; the release stops
 *   skipped — the oracle could not be evaluated (no credential, no test card)
 *
 * A skipped check is never counted as a pass. A gate that silently downgrades
 * "could not check" to "fine" is worse than no gate, because it produces
 * confidence that was never earned.
 */

export const PASS = 'pass'
export const FAIL = 'fail'
export const SKIPPED = 'skipped'

export const verdict = (name, status, detail) => ({ name, status, detail })

const bodyOf = (response) =>
  typeof response?.body === 'string'
    ? response.body
    : JSON.stringify(response?.body ?? '')

/** The service is up and can reach its database. */
export const checkHealth = (response, options = {}) => {
  if (response?.status !== 200) {
    return verdict(
      'health',
      FAIL,
      `status ${response?.status ?? 'unreachable'}`,
    )
  }
  if (response.body?.ok !== true) {
    return verdict('health', FAIL, `body ${bodyOf(response)}`)
  }
  if (response.body?.convex !== 'reachable') {
    return verdict('health', FAIL, `convex ${response.body?.convex}`)
  }
  if (
    options.requireRelease === true &&
    (!response.body.release || response.body.release === 'unknown')
  ) {
    return verdict('health', FAIL, 'release identifier is unknown')
  }
  return verdict(
    'health',
    PASS,
    `convex reachable, release ${response.body?.release ?? 'unknown'}`,
  )
}

/** A forged, unsigned billing event must not be accepted on any alias. */
export const checkUnsignedWebhookRejected = (name, response) => {
  if (response?.status === undefined) {
    return verdict(name, FAIL, 'no response')
  }
  if (response.status >= 200 && response.status < 300) {
    return verdict(
      name,
      FAIL,
      `accepted an unsigned event (${response.status})`,
    )
  }
  if (response.status < 400 || response.status >= 500) {
    return verdict(name, FAIL, `expected a 4xx refusal, got ${response.status}`)
  }
  return verdict(name, PASS, `refused with ${response.status}`)
}

/** Checkout must require an identity before it will talk to a payment provider. */
export const checkCheckoutRequiresAuth = (response) =>
  response?.status === 401
    ? verdict('checkout requires sign-in', PASS, '401')
    : verdict(
        'checkout requires sign-in',
        FAIL,
        `expected 401, got ${response?.status ?? 'no response'}`,
      )

/** Credit packs stay closed for launch. 401 means we never got far enough to tell. */
export const checkCreditPacksClosed = (response) => {
  if (response?.status === 403) {
    return verdict('credit packs closed', PASS, '403')
  }
  if (response?.status === 401) {
    return verdict(
      'credit packs closed',
      SKIPPED,
      'needs an authenticated caller to reach the gate',
    )
  }
  return verdict(
    'credit packs closed',
    FAIL,
    `expected 403, got ${response?.status ?? 'no response'}`,
  )
}

/** A public session is readable by an anonymous visitor. */
export const checkPublicSessionReadable = (response) =>
  response?.status === 200
    ? verdict('public session readable', PASS, '200')
    : verdict(
        'public session readable',
        FAIL,
        `status ${response?.status ?? 'unreachable'}`,
      )

/** A missing session must be a clean not-found, never a 500. */
export const checkMissingSessionNotFound = (response) =>
  response?.status === 404
    ? verdict('missing session is 404', PASS, '404')
    : verdict(
        'missing session is 404',
        FAIL,
        `expected 404, got ${response?.status ?? 'no response'}`,
      )

/**
 * The event stream an anonymous visitor receives must not carry unit economics,
 * vendor routing, or raw engine error text.
 */
export const PRIVILEGED_STREAM_MARKERS = ['"cost"', '"provider"']

export const checkStreamRedacted = (streamText) => {
  if (typeof streamText !== 'string' || streamText.length === 0) {
    return verdict('public stream is redacted', FAIL, 'no stream body')
  }
  const leaked = PRIVILEGED_STREAM_MARKERS.filter((marker) =>
    streamText.includes(marker),
  )
  return leaked.length === 0
    ? verdict('public stream is redacted', PASS, 'no privileged fields')
    : verdict('public stream is redacted', FAIL, `leaked ${leaked.join(', ')}`)
}

/** Private application routes must be kept out of the crawl. */
export const checkCrawlerBoundary = (robotsText) => {
  if (typeof robotsText !== 'string' || robotsText.length === 0) {
    return verdict('crawler boundary', FAIL, 'no robots.txt')
  }
  const missing = ['Disallow: /api/', 'Disallow: /generate/'].filter(
    (rule) => !robotsText.includes(rule),
  )
  return missing.length === 0
    ? verdict('crawler boundary', PASS, 'api and dashboard disallowed')
    : verdict('crawler boundary', FAIL, `missing ${missing.join(', ')}`)
}

/**
 * robots.txt and sitemap.xml must name the origin actually being released.
 *
 * Agreement between the two files is not sufficient on its own: they can agree
 * on a *different* host, which is exactly how production came to publish two
 * crawlable copies of the marketing site. The canonical origin is therefore
 * part of the oracle, not inferred from the files under test.
 */
export const checkSitemapAgreement = (
  robotsText,
  sitemapText,
  canonicalOrigin,
) => {
  const advertised = robotsText?.match(/Sitemap:\s*(https?:\/\/[^\s/]+)/)?.[1]
  if (advertised === undefined) {
    return verdict(
      'sitemap agrees with robots',
      FAIL,
      'robots names no sitemap',
    )
  }
  if (canonicalOrigin !== undefined && advertised !== canonicalOrigin) {
    return verdict(
      'sitemap agrees with robots',
      FAIL,
      `robots advertises ${advertised}, not the released origin ${canonicalOrigin}`,
    )
  }
  const locations = [
    ...(sitemapText ?? '').matchAll(/<loc>([^<]+)<\/loc>/g),
  ].map((match) => match[1])
  if (locations.length === 0) {
    return verdict('sitemap agrees with robots', FAIL, 'sitemap has no urls')
  }
  const foreign = locations.filter((url) => !url.startsWith(`${advertised}/`))
  return foreign.length === 0
    ? verdict(
        'sitemap agrees with robots',
        PASS,
        `${locations.length} urls on ${advertised}`,
      )
    : verdict(
        'sitemap agrees with robots',
        FAIL,
        `${foreign.length} urls on another origin, e.g. ${foreign[0]}`,
      )
}

/** Self-hosted Plausible must be serving, and the tag must be on the page. */
export const checkAnalytics = (scriptResponse, homeHtml) => {
  if (scriptResponse?.status !== 200) {
    return verdict(
      'analytics delivered',
      FAIL,
      `plausible script status ${scriptResponse?.status ?? 'unreachable'}`,
    )
  }
  if (typeof homeHtml !== 'string' || !homeHtml.includes('data-domain=')) {
    return verdict('analytics delivered', FAIL, 'no analytics tag on the page')
  }
  return verdict('analytics delivered', PASS, 'script 200 and tag present')
}

/** LogRocket must load from our own origin, never the vendor CDN. */
export const checkReplayProxied = (proxyResponse, homeHtml) => {
  if (proxyResponse?.status !== 200) {
    return verdict(
      'replay is first-party',
      FAIL,
      `proxy status ${proxyResponse?.status ?? 'unreachable'}`,
    )
  }
  if (typeof homeHtml === 'string' && homeHtml.includes('cdn.logrocket.com')) {
    return verdict(
      'replay is first-party',
      FAIL,
      'page references the vendor CDN',
    )
  }
  return verdict('replay is first-party', PASS, 'served from our origin')
}

/** No consent prompt was introduced. */
export const checkNoConsentPrompt = (homeHtml) => {
  const found = /accept all cookies|cookie consent|consent banner/i.test(
    homeHtml ?? '',
  )
  return found
    ? verdict('no consent prompt', FAIL, 'a consent prompt is rendered')
    : verdict('no consent prompt', PASS, 'none rendered')
}

export const summarize = (verdicts, options = {}) => {
  const counts = { pass: 0, fail: 0, skipped: 0 }
  for (const entry of verdicts) counts[entry.status] += 1
  return {
    ...counts,
    total: verdicts.length,
    // Diagnostic smoke may report skipped checks without stopping. Release
    // candidate mode requires every requested check to have an observation.
    ok:
      counts.fail === 0 &&
      (options.requireComplete !== true || counts.skipped === 0),
  }
}
