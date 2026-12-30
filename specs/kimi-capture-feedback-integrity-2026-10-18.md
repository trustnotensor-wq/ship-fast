# Capture integrity for shared-prompt feedback

Scope: correct the rendered evidence used by the existing Kimi evaluation
tools. Generation, production prompt selection, and the durable five-brief
rating trigger retain their existing behavior. Existing approved product
requirements are unchanged.

## Confirmed false feedback

The capture helper used `page.setContent` on `about:blank`. A generated
storefront reads `localStorage` before it creates its product cards. On that
opaque origin, storage access throws and prevents the catalogue from rendering.
This made a capture-environment failure look like a generated-site failure.

One Browserless request replayed the identical 55,621-byte HTML at both origins:

| Environment                                              | Storage                                             | Product cards |
| -------------------------------------------------------- | --------------------------------------------------- | ------------: |
| `about:blank`                                            | `SecurityError: Access is denied for this document` |             0 |
| Intercepted synthetic HTTPS document                     | Available                                           |             4 |
| Same HTTPS document after clearing storage and reloading | Available                                           |             4 |

Input SHA-256:
`39678c477fce5582942e6b22ee77b37974a8586bb4d0264f8ebab8f829195977`.
The HTML was not edited between observations. Evidence is retained at
`~/.local/share/ship-fast/quality-loop/2026-10-18/capture-origin-proof/result.json`.

The previous three-frame pilot also captured at most the first 2,400 pixels of
a 3,061-pixel page. Its remaining 661 pixels were unseen even though the judge
was instructed to assess the whole page. Absence findings about content outside
those frames were therefore unverified.

## Required capture behavior

- Serve the original HTML through intercepted navigation to the fixed
  `https://ship-fast-quality-preview.invalid/` document. No server or DNS lookup
  for that reserved hostname is required.
- Clear storage only for that owned synthetic origin before author scripts run.
  Preserve the source HTML and its existing source-hash checks.
- Require exact expected and actual document URLs in capture evidence.
- Record observed screenshot scroll positions and qualify complete coverage
  from actual viewport intervals, including the bottom of the document.
- Reject incomplete coverage before sending it to a whole-page judge. An
  insufficient explicit frame budget is an evidence failure, not a reason to
  retry another Browserless provider or regenerate the website.
- Use a shared finite default budget of 20 frames (12 until 2026-10-25, raised by
  user decision after 1–3 tall pages per breadth run failed capture). An explicit
  smaller replay budget remains supported and must fail closed when insufficient.
- Consecutive frames overlap by the height of a top-pinned fixed/sticky bar (at
  most a quarter of the viewport), so content under a sticky header is shown in the
  next frame (user decision, 2026-10-25).
- A frame never cuts through an `h1`–`h3`: when one straddles the line where the
  next frame's visible area starts, that frame starts just above the heading. Each
  frame still advances at most one viewport minus the bar, so coverage has no gaps
  (user decision, 2026-10-25, after run 30's sticky-nav false fails).
- Assets count as settled only after the document's `load` event, then fonts and
  images: a font stylesheet still loading declares no faces, so `fonts.status` reads
  `loaded` before the face arrives and the page height changes mid-capture.

## Bounded quality experiment and evidence boundary

Four pages were generated: prior and reviewed prevention guidance on one
retained publication brief, then the same two variants on a newly authored
commerce brief. The other four shared blocks, the brief within each pair,
supplied image context, and shared decision were held fixed. These were direct
sitegen diagnostics, not full production-runner or mobile verification.

The initial partial captures scored publication 3 versus 5 and commerce 3
versus 3. Blind review preferred the reviewed variant's hierarchy/shopping flow,
but also found weak contrast, unsupported claims, and inappropriate product
photos. Because the capture defects above affect those observations, these
scores do not establish a general website-quality improvement. They must not
be used to justify broader prompt changes.

Generation stopped at four pages. The physical request ledgers show two shared
decision requests, eight writer requests, and four initial judge requests.
Per-arm usage summaries additionally include copied decision usage and estimated
race-loser usage; those summaries are not actual billed totals. Three writer
responses lack final usage, so their billed amounts remain unknown.

## Verification status

The two-origin storage counterfactual above is observed. The updated source
helper replayed all four unchanged HTML files successfully on 2026-10-18:

| Retained page                  | Document height | Frames | Coverage |
| ------------------------------ | --------------: | -----: | -------: |
| Publication, prior guidance    |        3,529 px |      5 |     100% |
| Publication, reviewed guidance |        3,747 px |      5 |     100% |
| Commerce, prior guidance       |        3,532 px |      5 |     100% |
| Commerce, reviewed guidance    |        2,541 px |      4 |     100% |

All four used the canonical HTTPS URL, loaded their recorded fonts and images,
and had zero horizontal overflow at the 1,280 by 800 desktop viewport. The
commerce prior-guidance replay with an explicit one-frame budget was rejected
after exactly one Browserless request. The five verification requests returned
HTTP 200; no fallback, model request, or additional generation occurred.
Evidence: `corrected-capture-proof/run-syntaxfix1/capture-replay-result.json`
under the private evidence root above. An earlier syntax-invalid function was
rejected with HTTP 400 after one request; that failed attempt remains in `run/`
and was not counted as a successful capture.

Four corrected whole-page judgments completed with four HTTP 200 responses,
one per retained HTML file, with no retry or generation request:

| Brief                | Prior guidance | Reviewed guidance | Interpretation                                                             |
| -------------------- | -------------: | ----------------: | -------------------------------------------------------------------------- |
| Retained publication |           4/10 |              5/10 | Small observed improvement; contrast and layout defects remain.            |
| Unseen commerce      |           5/10 |              3/10 | Regression; unrelated product photos and forbidden invented claims remain. |

These two pairs do not prove causality or a general gain: generation is
stochastic, there is one generated result per arm per brief, and the direct
diagnostic does not include production media preflight. The reviewed guidance
must not be described as a demonstrated global improvement on this evidence.
The commerce prior-guidance page now visibly contains its products, correcting
the original false absence finding.

A separate blind review of all corrected frames preferred reviewed guidance
for publication and prior guidance for commerce. It independently identified
the publication headline collision and the commerce candidate's unrelated
photos and invented testimonial/certification claims. It also found unsupported
marketing claims in the commerce baseline; neither arm is production-ready.
The review used randomized R/S labels, with arm mapping stored outside the
reviewer's permitted directory. Its evidence is in
`corrected-capture-proof/blind-corrected/`; the mapping is retained separately.

Corrected judging used 28,495 input and 1,535 output tokens. At the previously
observed authenticated Wafer rates of $3 and $15 per million respectively,
this is $0.10851 for these four judge calls only, excluding Browserless,
generation, and shared-decision costs. Evidence is retained in
`corrected-judgments/run/result.json` and `request-ledger.json` under the same
private evidence root. CI and landing of this fix are not yet proven. Mobile
and the full production generation journey remain outside this replay.
