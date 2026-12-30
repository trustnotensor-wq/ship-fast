// Conservative affirmative sentence scope: contradictory/mixed separate-page
// instructions retain existing route planning. Ambiguous or negated clauses
// are not promoted to an explicit same-page directive.
const affirmativeClauses = (prompt: string): string[] =>
  prompt
    .toLowerCase()
    .split(/[.!?;\n]+/)
    .filter(
      (clause) => !/\b(?:not|never|avoid|without)\b|\bdon['’]t\b/.test(clause),
    )
export const explicitSectionNavigation = (prompt: string): boolean => {
  const clauses = affirmativeClauses(prompt)
  if (
    clauses.some((clause) =>
      /\b(?:separate|multiple|two|three|four|five|\d+) pages\b|\bmulti[- ]page\b|\b(?:plus|also)\b[^.!?;]*\bpage\b/.test(
        clause,
      ),
    )
  )
    return false
  return clauses.some(
    (clause) =>
      /\b(?:single|one)[- ]page\s+(?:site|website|app|experience|layout)\b|\bsame[- ]page\s+nav(?:igation)?\b|\bnav(?:igation)?\b[^.!?;]*\bsame[- ]page\b/.test(
        clause,
      ) ||
      /\b(?:nav(?:igation)? links?|navigation)\b[^.!?;]*\b(?:target|link to|scroll to)\b[^.!?;]*\b(?:existing |same[- ]page |page )?sections\b/.test(
        clause,
      ),
  )
}
export const sectionNavigationContract =
  'BRIEF-SPECIFIC NAVIGATION: Use links to existing sections in this document (href="#section-id" with an actual matching id). This overrides generic /slug navigation guidance. Do not invent separate page routes.'
export const navigationContext = (
  prompt: string,
  routes: readonly string[],
): string =>
  explicitSectionNavigation(prompt)
    ? sectionNavigationContract
    : routes.length
      ? `MULTIPAGE NAVIGATION CONTRACT: This homepage belongs to a multipage website. The exact separate page routes are ${JSON.stringify(routes)}. Include a visible, meaningfully labelled <a href="/exact-route"> link for EVERY listed route in the header or footer, accessible on mobile and desktop. Use these exact paths; do not substitute #section anchors or omit routes. Their complete matching pages are generated progressively after the homepage. You may also use section links for content within the current page. Preserve the brief's language for link labels.`
      : ''
