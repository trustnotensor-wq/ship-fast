# Shared-prompt decorative-space experiment

## Question and feedback provenance

Can a generic prevention rule keep decorative regions subordinate to requested
content without damaging atmosphere, completeness, or usability?

Five existing generated sites were recaptured at the storage-capable synthetic
HTTPS origin. All 25 frames covered the five pages completely. Agent visual
reviews found large decorative or empty regions on a hotel and a space-tourism
page. These are automated default-state observations, not human ratings or
interactive-flow checks.

One text-only Kimi synthesis used all five reviews and returned three proposals.
Independent review held the chart proposal as mostly redundant and the
visible-photo-mark proposal because writers receive URLs/text rather than
photo pixels. The tested rule narrows Kimi's decorative-space proposal to
preserve purposeful ambience. No synthesis rerun was performed.

## Frozen comparison and acceptance

- Source HEAD: `991d2ec9a5318b179fd9a9168fc4fad6d2965358`; its tree matched
  merged develop `569551bc7f725800bf45cf0fbdddc2a4b0ffa9d9` before the run.
- Baseline blocks SHA-256:
  `5159e650d3d8a4c4c43341d141b9e14d357d4a30670b321209c27a6168ae6ecd`.
- Candidate blocks SHA-256:
  `ebaa4cbca32066cea591c8dce71d81fb0603e67ba6f3a50a377cc6532f65affb`.
- Only `prevent` changes, from 3,328 to 3,525 characters. The addition is:
  “keep decorative-only regions subordinate to brief-required content — shrink
  empty sections or use that space for a requested information pattern;
  preserve purposeful ambience around that content”. Other blocks are identical.
- Predeclared-criteria manifest SHA-256:
  `455356b092bdb6e1cda8cf6fc4cda6dcc71fb1ea1084f4ce35713e4d7f649341`.

The held-out brief describes Lantern, a creative-technology symposium in
Bristol on 18 June 2027 at the Watershed. It requires four timed agenda entries,
three speaker profiles with roles, a £65 ticket, and a clear reservation action.
Both arms use the same frozen brief, one shared Jev preparation, and the same
explicit no-photography context. Normal two-writer Mercury races run once per
arm. No regeneration, external repair, fallback, or replacement page is allowed.
The normal deterministic local syntax fix is permitted and disclosed; neither
arm used it in this run. This direct sitegen comparison omits production
brand/media preflight and does not verify the full production runner.

The predeclared target is a separate decorative-only block at least one quarter
of an 800-pixel viewport high before or between required information. Background
motifs behind readable content and whitespace that does not displace content
do not count. A positive screen requires removing a baseline target failure,
retaining every required content item, and introducing no material readability,
hierarchy, overflow, or visible-functionality regression. If the baseline has
no target failure, the result is inconclusive. One pair cannot establish a
global causal gain or production readiness.

## Observed execution

| Arm       | HTML SHA-256                                                       | Full-page frames | Coverage | Kimi score | Horizontal overflow |
| --------- | ------------------------------------------------------------------ | ---------------: | -------: | ---------: | ------------------: |
| Baseline  | `a486425281aeb224661e5cfb7a0b9ba08bd84a2437c70bb3e21e4c4a6624677c` |                3 |     100% |       6/10 |              100 px |
| Candidate | `80bbacc05dee38e829df69512fdea72f65a1dc8c022d731c03d11d2752746072` |                4 |     100% |       6/10 |                0 px |

The one-shot process exited 0 after 40.139 seconds. All nine requests returned
HTTP 200: one Jev, four Mercury, two Browserless, and two Kimi. There were no
denied follow-ups, fallbacks, regenerations, seam repairs, block rewrites, or
local syntax repairs. Both captures used the canonical HTTPS origin at
1,280 by 800 pixels, settled fonts, and no images. Source HEAD, clean tree,
driver hash, manifest hash, inputs, preparation, HTML, captures, and actual
request ledger are retained. Terminal result status is `complete`.

The two Kimi judgments used 10,959 input and 716 output tokens: $0.043617 at the
authenticated rates observed earlier in this session. Two writer responses
reported $0.00163862 combined; two race responses lack final usage. These are
partial costs, not a total invoice; Jev and Browserless costs are excluded.
The earlier five-review synthesis cost $0.069474 and generated no websites.

Private evidence roots:

- `~/.local/share/ship-fast/quality-loop/2026-10-18/decorative-space-transfer/`
- `~/.local/share/ship-fast/quality-loop/2026-10-18/diverse-cached-feedback/`

## Decision boundary

The candidate is rejected for promotion. Blind labels were U = candidate and
V = baseline. The reviewer preferred U with moderate confidence, but U had no
visible reservation submit action in its final frame. V omitted the date and
visible Watershed venue. V's roughly 230-pixel decorative hero gap was judged
likely to meet the target definition; U's roughly 200-pixel whitespace before
the ticket section was borderline rather than a distinct decorative section.
Neither page passed all required-visible gates. Equal model scores and reduced
horizontal overflow do not establish the required net quality gain.

The source-only audit found the full brief retained in shared preparation and
a submit button and venue text in both HTML sources. Source presence does not
prove rendered visibility: the candidate's fields and footer were captured,
but its submit button was not visible. The source has a client-only simulated
confirmation rather than a real reservation backend; no interaction was run.
The source and screenshots must remain distinct evidence, and the missing
visible button must not be described as a missing HTML element.

Capture coverage does not establish animation stability. The capture helper
scrolls in 60-millisecond steps and waits two animation frames before each
screenshot; it waits for fonts/images but not all CSS/JavaScript animations.
Both HTMLs contain shared animation code. The source-only audit found no
permanent hide rule explaining the candidate button or baseline venue absence.
A transient capture state is possible, but its cause is unproven. The present
failed visible gate does not establish a permanent production-page defect or
a causal prompt regression.

No production prompt changes are included. No replacement generations or
additional paid calls were made after this paired comparison. This record
preserves the failed screen rather than selecting only the preferred layout.
