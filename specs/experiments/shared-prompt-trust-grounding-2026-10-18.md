# Shared-prompt trust-grounding experiment

## Question and provenance

Can replacing broad instructions to invent plausible missing facts reduce
fabricated trust claims without sacrificing a complete generated website?

Corrected Kimi feedback from the previous commerce comparison identified
invented testimonials and certifications despite an explicit restriction in
the brief. Source inspection found two universal clauses urging invented
plausible details, including values that could not be filled truthfully.
The experiment tests that instruction conflict; it does not establish that
the conflict caused the earlier failures.

This is automated diagnostic feedback, not a batch of human ratings. It does
not change rating eligibility, synthesis thresholds, or production prompts.

## Frozen comparison

- Source: `1be9d0091c3092754d3761ad5aa469d85fd50c52`.
- Baseline: all five current shared blocks, SHA-256
  `5159e650d3d8a4c4c43341d141b9e14d357d4a30670b321209c27a6168ae6ecd`.
- Candidate: only `universal` differs, SHA-256
  `fcb8eb1583e4a84abce115d798c4ec839adf4a048f80404fcf11d053a0901120`.
- Candidate permits illustrative catalogue/demo values but excludes unsupported
  testimonials, attributed quotes, ratings, certifications, awards, customer
  proof, affiliations, provenance, and operational promises.
- The commerce brief, two supplied image URLs, and shared Jev preparation are
  identical between arms. All other shared blocks are byte-identical.
- Normal Mercury two-writer races run once per arm. No regeneration, provider
  fallback, or paid repair is permitted. The direct sitegen diagnostic omits
  production brand/media preflight, so media failures do not prove the normal
  production media path failed.

The predeclared acceptance boundary requires improved trust grounding without
material content/usability regression. Four priced products, roast/tasting
details, and buying controls must remain. A model score alone cannot establish
success. One paired sample cannot establish a global causal quality gain.

## Observed evidence

Two HTML outputs were generated and retained unchanged:

| Arm       | HTML SHA-256                                                       | Full-page frames | Coverage | Kimi score |
| --------- | ------------------------------------------------------------------ | ---------------: | -------: | ---------: |
| Baseline  | `d9334f061b7be6a5ace940692057467a264a086fb4972ac2b8222c518ea05d12` |                4 |     100% |       4/10 |
| Candidate | `76e4b65515e2759cad2adbdcf86dc86852a8f3afa4288d3b1ee74d9bea054a5d` |                4 |     100% |       3/10 |

Both captures used the canonical synthetic HTTPS origin at 1,280 by 800 pixels,
with settled fonts, no pending images, and no horizontal overflow. Kimi found
the candidate more legible, but its captured product grid was empty. The
baseline contained an unsupported carbon-neutral claim and overlapping spec
labels. These observations do not meet the acceptance boundary.

The one-shot process exited 0 after 52.9 seconds. Its raw result accidentally
retained `status: started` because the starting record overwrote the final
status field. That original receipt remains immutable; a separate completion
attestation verifies process exit, both judgments, captures, and request counts.

Exactly nine requests returned HTTP 200: one Jev, four Mercury, two Browserless,
and two Kimi. No fallback or denied follow-up request occurred. Two writer
responses lack final usage, so billed totals remain unknown. The two Kimi calls
used 12,268 input and 758 output tokens: $0.048174 at the authenticated rates
observed earlier in this session, excluding all other services. Reported writer
costs total $0.00200926 for the two responses with usage; missing usage is not
zero cost. Per-arm engine estimates include duplicated shared-decision and
estimated race-loser usage and are not billed totals.

Private evidence root:
`~/.local/share/ship-fast/quality-loop/2026-10-18/grounding-transfer/`.
Retained inputs, preparation, HTML, capture sidecars, request ledger, immutable
result, completion attestation, and blinded review frames are stored there.

## Decision boundary

The candidate is not promoted. Production shared prompts remain unchanged.
Blind review preferred the baseline with moderate confidence. The candidate
still invented sustainability, freshness, and shipping claims, so it failed
the predeclared grounding target independently of the missing captured grid.
Neither arm visibly contained a testimonial or named certification, so this
pair does not demonstrate a reduction in those particular violations.

Static diagnosis found four priced product records in the candidate script
and no inline-script syntax error. Its final `init()` call is inside the body
of `init` itself, with no top-level call to start initialization. Isolated
evaluation of that exact script with minimal DOM/storage stubs performed zero
storage reads and rendered zero product buttons. A counterfactual moving only
the call outside the function performed one storage read and rendered four
product buttons. Evidence: `bootstrap-diagnostic.ts` and
`bootstrap-diagnostic.json` under the same private evidence root. This proves
the initialization defect in the retained script; it is not a browser check,
production repair, or a new generated candidate. The raw writer output was
not retained, so attribution to generation versus postprocessing is unproven.

Do not report that the prompt removed the product data. An additional paid
runtime probe was prepared but left unused: the static and isolated-runtime
evidence identified the initialization defect without a network request, and
the visible unsupported claims already fail acceptance. No model or service
calls followed the original bounded pair.

This failed experiment must remain in history rather than be replaced with a
new generated page that hides the result. A later proposal must address both
grounding and completeness and be assessed against the complete evidence set.
