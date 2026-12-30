# Planned subpage navigation and selected typography context

Date: 2026-09-25. Scope: generated subpages after the homepage and final page manifest exist. This document records a narrow acceptance boundary, not a complete-site quality or availability guarantee.

## Observed defect

Retained Projects HTML linked to unplanned `/work` and four unplanned `/projects/...` detail pages. Studio also linked to `/work`. Projects omitted Studio from shared navigation; Studio omitted Projects. These artifacts had passed the existing HTML validation pipeline. Earlier homepage planning and persistence-count evidence therefore did not establish whole-site navigation correctness.

## Contract

- Each subpage request receives its current path and the exact known manifest, including `/`. The original full brief, scoped page requirements, homepage reference and retrieved media remain in context.
- Audit every static `a[href]` after existing media normalization, HTML repairs and final validation. Unknown local page destinations receive at most one model correction. The correction includes the original context, previous raw HTML and exact diagnostics. It does not automatically guess a replacement route.
- Run corrected HTML through the same media, syntax and HTML checks. A still-invalid page is not passed to the persistence callback. Valid siblings remain eligible independently.
- Valid pages incur no navigation correction call. The existing provider-level retries remain unchanged: two logical content attempts are not a two-HTTP-request guarantee. Correction adds provider latency; no total-time bound is established here.
- Check cancellation before each generation attempt, after its response and immediately before the persistence callback. No guarantee is made about canceling an already-started external write.
- Missing sibling links in shared header/navigation/footer are advisory only. A valid route manifest does not prove every listed page ultimately generates or persists.
- When the existing typography resolver recognizes an explicit selection, supply exact display/body/label font-family values from its local font registry. The request tells the model these roles override conflicting homepage fallback declarations. Unresolved/default briefs receive no selected-typography block. This is prompt context, not deterministic font repair or proof of rendered typography.

## Preview routing and audit boundaries

The audit passes the original href to the shared `normalizePreviewPageHref` helper. Relative `contact` resolves to `/contact` even on `/projects/detail`, matching current preview semantics rather than document-directory URL semantics. Query-only links are ignored; path query/hash suffixes follow that normalizer. Literal `.html` paths require an exact planned key; there is no guessed `.html` alias fallback. Normalizer-supported home aliases remain unchanged.

Hash-only links, inert template links, download links, external/action schemes and recognized non-page asset destinations are excluded. The audit does not validate local anchor existence. Same-origin absolute URLs require the supplied origin to identify them; orchestration currently uses the helper's synthetic origin, so arbitrary absolute URLs are not proven local. Inline or compiled handlers do not exempt an otherwise unknown static destination; their behavior remains unverified. Dynamic JavaScript route creation, click behavior, route availability and complete navigation coverage remain outside this static audit.

## Evidence

The architecture agent exercised the actual scratch helper and copied orchestration with retained four-page architecture HTML, the real brief, and eight retrieved Pexels/Unsplash assets. Only engine `generateText` was mocked. Controlled correction responses are fixture inputs, not evidence that a live model will repair successfully.

| Command                                                                                                              | Observed result                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-planned-site-navigation.ts`                  | Retained Projects diagnosed `/work` plus four nested detail paths; Studio diagnosed `/work`; Home/Contact clean. Exact `.html`, root-relative preview semantics, query/hash/external/mail/assets and arbitrary path-depth cases passed.                                                                                                         |
| `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-subpage-navigation-correction.ts`            | Recovery used five calls for three callbacks (Projects two, Studio two, Contact one). Persistent invalid pages were withheld; valid Contact persisted. Pre-abort: zero calls/writes. Abort on response: one call, zero writes. Invalid corrected JavaScript rejected. Swiss role values exact; default block absent; missing siblings advisory. |
| `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-subpage-navigation-correction-production.ts` | Parent independently ran the same behavior fixture against the promoted production orchestration and observed the same PASS results. Production helper and orchestration source were inspected by the architecture agent afterward.                                                                                                             |

Results: `/tmp/planned-site-navigation-result.json`, `/tmp/subpage-navigation-correction-result.json`, `/tmp/subpage-navigation-correction-production-result.json`. Scratch candidate/diff: `/tmp/subpage-navigation-correction-candidate.ts`, `/tmp/subpage-navigation-correction-candidate.diff`. Retained fixture outputs: `/tmp/navigation-corrected-{projects,studio,contact}.html`.

Live provider correction, native browser navigation after this change, Convex persistence, visual typography and premium design quality are **not proven** by these module fixtures. No previously approved specification was modified.

## Implementation

- [Static route contract and audit](../../src/features/generation/server/planned-site-navigation.ts)
- [Subpage orchestration](../../src/features/generation/server/subpage-orchestration.ts)
- [Shared preview URL normalizer](../../src/lib/preview-page-navigation.ts)
- [Selected typography resolver](../../src/features/generation/server/story-typography.ts)
