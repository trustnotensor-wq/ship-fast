/**
 * Thresholds and structural accessibility rules for the quality report.
 *
 * Two separate jobs, deliberately in one place because they share a contract:
 * a check either **fails the release** or it merely **records a number**. Only
 * a broken customer-critical path does the former. Turning a slow p95 into a
 * release blocker is how a quality gate stops being run at all.
 *
 * Pure over already-collected observations, so every guard can be proven to
 * fail on a deliberately bad fixture. A guard nobody has watched fail is not
 * known to work.
 */

export const BLOCKING = 'blocking'
export const ADVISORY = 'advisory'

/**
 * @param severity BLOCKING breaks the release; ADVISORY is recorded and
 *                 reported but does not.
 */
export const metric = (name, value, threshold, comparison, severity) => {
  // A metric nobody collected is `unmeasured`: never a pass, and never a
  // blocking failure either. Reporting it as broken makes the gate permanently
  // red, which is how a gate stops being run; reporting it as fine claims a
  // guarantee the run did not establish.
  const measured = value !== null && value !== undefined
  const ok = measured
    ? comparison === 'max'
      ? value <= threshold
      : value >= threshold
    : false
  return { name, value, threshold, comparison, severity, ok, measured }
}

/** Generation timings and error rates. Advisory: slow is not broken. */
export const evaluateGenerationMetrics = (observed) => [
  metric('generation p50 (ms)', observed.p50Ms, 45_000, 'max', ADVISORY),
  metric('generation p95 (ms)', observed.p95Ms, 120_000, 'max', ADVISORY),
  // A failure rate above this is not slowness, it is the product not working.
  metric('generation failure rate', observed.failureRate, 0.1, 'max', BLOCKING),
  metric(
    'provider error rate',
    observed.providerErrorRate,
    0.2,
    'max',
    ADVISORY,
  ),
  metric('cache hit ratio', observed.cacheHitRatio, 0, 'min', ADVISORY),
]

/**
 * Structural accessibility rules checkable from served HTML alone.
 *
 * Deliberately not "an axe run": contrast, focus order and anything requiring
 * layout need a real browser. What is here is the subset that can be decided
 * from markup, and each rule says which it is — a report that implied full
 * WCAG coverage from a markup scan would be worse than no report.
 */
export const A11Y_RULES = [
  {
    id: 'html-has-lang',
    severity: BLOCKING,
    description: 'the document declares a language',
    check: (html) => /<html[^>]+lang=["'][a-z]{2}/i.test(html),
  },
  {
    id: 'has-title',
    severity: BLOCKING,
    description: 'the document has a non-empty title',
    check: (html) => {
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
      return title.trim().length > 0
    },
  },
  {
    id: 'images-have-alt',
    severity: BLOCKING,
    description: 'every img carries an alt attribute',
    check: (html) =>
      [...html.matchAll(/<img\b[^>]*>/gi)].every((match) =>
        /\balt=/.test(match[0]),
      ),
  },
  {
    id: 'no-positive-tabindex',
    severity: BLOCKING,
    description: 'nothing overrides the natural focus order',
    check: (html) => !/tabindex=["']\s*[1-9]/i.test(html),
  },
  {
    id: 'has-main-landmark',
    severity: ADVISORY,
    description: 'the page exposes a main landmark',
    check: (html) => /<main\b/i.test(html) || /role=["']main["']/i.test(html),
  },
  {
    id: 'has-h1',
    severity: ADVISORY,
    description: 'the page has a top-level heading',
    check: (html) => /<h1\b/i.test(html),
  },
  {
    id: 'buttons-have-type',
    severity: ADVISORY,
    description: 'buttons declare a type so none submits a form by accident',
    check: (html) =>
      [...html.matchAll(/<button\b[^>]*>/gi)].every((match) =>
        /\btype=/.test(match[0]),
      ),
  },
]

export const evaluateAccessibility = (html) =>
  A11Y_RULES.map((rule) => ({
    name: rule.id,
    description: rule.description,
    severity: rule.severity,
    ok: rule.check(html ?? ''),
  }))

/**
 * A release stops only on a blocking failure. Advisory failures are counted and
 * printed so a regression is visible without holding a release hostage to a
 * number that drifts.
 */
export const summarizeQuality = (entries) => {
  const unmeasured = entries.filter((entry) => entry.measured === false)
  const evaluated = entries.filter((entry) => entry.measured !== false)
  const blockingFailures = evaluated.filter(
    (entry) => !entry.ok && entry.severity === BLOCKING,
  )
  const advisoryFailures = evaluated.filter(
    (entry) => !entry.ok && entry.severity === ADVISORY,
  )
  return {
    total: entries.length,
    passed: evaluated.filter((entry) => entry.ok).length,
    unmeasured,
    blockingFailures,
    advisoryFailures,
    ok: blockingFailures.length === 0,
  }
}

/** Everything needed to reproduce a report, recorded alongside it. */
export const reportProvenance = (input) => ({
  release: input.release ?? 'unknown',
  environment: input.environment ?? 'unknown',
  sampleSize: input.sampleSize ?? 0,
  collectedAt: input.collectedAt ?? null,
  node: input.node ?? null,
})
