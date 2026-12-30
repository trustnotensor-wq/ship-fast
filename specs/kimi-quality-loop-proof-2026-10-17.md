# Kimi Feedback Synthesis — Evidence and Scope

The user's clarified goal is to discover how and when Kimi feedback should
improve the shared generation prompt used for all future websites, including
whether synthesis should happen after individual feedback items or after
batches. A category-specific tuner and reliable screenshots alone do not
fulfil that goal. Five distinct feedback cases is the provisional cadence
from the pilot below; website-quality improvement remains unproven.

Observed source mapping: the live writer includes `UNIVERSAL`, `DESIGN`,
`MOBILE`, `PREVENT`, and `IMG_CONTRACT` in both standard and fan-out generation.
The existing feedback distiller edits only one selected category's rubric,
and its output is not automatically applied to those shared blocks.

The local feedback export contains 118 rows and 78 exact distinct prompts;
25 prompts repeat, including 15 represented in multiple sources. Historical
findings use inconsistent labels, so they support qualitative synthesis
exploration rather than calibrated current-judge rate comparisons.

## Global synthesis observations

The cadence pilot used the same ten distinct feedback cases and the same
committed shared blocks for batch sizes 1, 5, and 10. Each ran in forward and
reverse feedback order. All six arms completed; raw responses, exact prompt
states, source hashes, evidence IDs, retries, and actual reported token usage
remain in `global-synthesis/cadence-r2` under the retained evidence root.

| Cadence             | Provider attempts, both orders | Prompt revisions by order | Total tokens, both orders |
| ------------------- | -----------------------------: | ------------------------- | ------------------------: |
| One feedback item   |                             20 | 1 / 5                     |                   151,218 |
| Five feedback items |                              4 | 2 / 2                     |                    39,455 |
| Ten feedback items  |         3, including one retry | 1 / 1                     |                    36,067 |

Five is the provisional operational cadence: approximately 9.4% more tokens
than ten in this pilot, with half the number of new distinct cases required
before a synthesis decision. This is a cost/feedback-latency choice, not a
claim of optimal website quality. Single-item synthesis was sensitive to
feedback order and often correctly chose not to alter existing guidance.

Review found a material unsupported portrait rule in two proposals. A
synthesis result therefore remains a reviewable candidate; it never
automatically replaces the production prompt. Shared changes must retain
valid site-kind variation and the existing image-role contract.

The shared override path reaches the standard writer, regeneration, and
fan-out writer. It replaces existing `UNIVERSAL`, `DESIGN`, `MOBILE`,
`PREVENT`, and `IMG_CONTRACT` blocks rather than appending a detached rule.
The default production block text remains unchanged.

The operational processor defaults to dry run. Explicit synthesis handles at
most one five-distinct-brief batch per invocation. It groups normalized
briefs, aggregates pending judgments within each case, retains original
event provenance, skips feedback explicitly marked
`imageMayDifferFromJudged=true`, and records processed events only after persisting
a `needs_review` or `keep` proposal. Block and source-version guards prevent
silently persisting a proposal against a changed baseline.

An exclusive transaction lock covers ingestion through persistence so concurrent
commands cannot both pay for the same batch. A durable in-flight marker blocks
blind paid retries after an ambiguous failure. A matching validated recorded
response can recover that batch without another provider call.

A zero-provider-call replay of a real five-case Kimi result produced
`needs_review`; the identical replay then returned `no_pending_feedback`
with five processed events. Adding the remaining five cases returned `ready`
in dry run without invoking Kimi. Evidence: `global-synthesis/buffer-proof-five`.

## Operating the feedback processor

This is an operator-invoked feedback-to-proposal workflow, separate from
GitHub CI and from customer generation. It consumes the existing judgment
export; it does not generate websites to fill its buffer. The existing runtime
judge and its export remain the feedback source. No background synthesis
trigger or production prompt updater is claimed.

Inspect a saved export without a provider call:

```sh
rtk timeout 5 bun scripts/art-director-loop/synthesize-feedback.ts --feedback=scripts/art-director-loop/data/judgments.jsonl --state="$HOME/.local/share/ship-fast/kimi-feedback"
```

`buffering` means fewer than five distinct pending briefs; `ready` identifies
the eligible batch without calling Kimi. Explicit `--synthesize` requests
one batch, with at most two provider attempts. It needs the existing
`WAFER_API_KEY` supplied through Infisical. A paid invocation must run as a
tracked background job rather than inside the five-second inspection command.
`--replay=<recorded-result.json>` exercises the same persistence path using
a matching saved response without a provider call.

Review `proposals/<batch-id>.json`: compare complete `beforeBlocks` and
`afterBlocks`, inspect cited feedback and per-block rationale, and reject
unsupported rules or changes that conflict with the generation contract.
Accepted text is promoted by editing its existing shared source constant in
`rubric.ts`, `faults.ts`, or `contracts.ts`, through a normal reviewed commit.
The next processor invocation reads that committed/live source baseline.
Candidate overrides are for evaluation only; no runtime behavior flag or
second production lane is introduced. Website-quality claims still require
observed future-site evidence; a valid proposal alone is insufficient.

Before the user stopped additional website iterations, a complete ten-site
baseline scored 4.1 and five sites using one per-item candidate scored 4.0.
The unequal small samples do not establish improvement or a reliable
regression. Batch-five and batch-ten future-site quality remain unproven.
All queued generation jobs were stopped; fifteen generated pages were
retained for reuse. The user explicitly requested credit conservation and
Browserless instead of operating their personal Comet session.

The capture implementation now uses the existing Browserless HTTP service and
contains no Comet/agent-browser lifecycle. One live Browserless render of an
already retained yoga page succeeded: three 1280×800 PNGs, source/page identity
matched, fonts settled, four images loaded, no pending images or horizontal
overflow. No website-generation model was called. Evidence:
`global-synthesis/browserless-existing-page/result.json` and `frame-0.png`
through `frame-2.png`. No further page-generation sweep was resumed.

## Supporting category-harness safeguards

This contract is declared before the controlled evaluation. The art-director
loop runs as a local evaluation when requested; Kimi is not a GitHub CI job.
Only a complete, matched holdout can make a generated rubric override
promotion-ready.

## Selection and evidence

- Training selects at most one final override set through the existing
  candidate screen and fresh confirmation flow. Existing train thresholds
  remain unchanged: target directive failure rate must improve by at least
  `0.15`, and mean judge score may regress by at most `0.25`.
- CLI threshold overrides may make these limits stricter only: `target-drop`
  must be finite and in `[0.15, 1]`; `mean-tolerance` must be finite and in
  `[0, 0.25]`. Invalid or weaker values are rejected before generation starts.
- An optional `--overrides` file is the incumbent baseline. Candidate and
  baseline holdout runs both start from that exact file.
- Holdout briefs are evaluated only after training selection, once for the
  baseline and once for the selected candidate, with the same declared brief
  and sample pairs. Holdout evidence is never fed back into candidate proposal
  or selection.
- Every declared training and holdout brief/sample pair must have exactly one
  judged result in each corresponding evaluation. A judgment counts only if it
  contains exactly one valid `pass`, `warn`, or `fail` finding for each of the
  eight canonical judge directives. Generation, capture, judge,
  category-routing, missing, duplicate, partial-directive, or extra results
  make coverage incomplete; partial evidence cannot be called a pass.
- Incomplete incumbent, candidate screen, or fresh-confirmation coverage stops
  later candidate rounds and marks training incomplete. An incomplete sample
  is not treated as evidence that its prompt edit was bad.
- Promotion requires full training coverage and full matched holdout coverage,
  at least `0.15` improvement on the accepted edit's target directive, and mean
  score no worse than `0.25` below the matched baseline.
- The report lists changes in all judge directives. Regressions outside the
  selected target remain visible and prevent a claim that overall quality
  improved without qualification.

## Result states

- `promotion_ready`: complete training and matched holdout evidence passed all
  promotion thresholds; `best-overrides.json` contains the selected candidate.
- `holdout_rejected`: complete holdout evidence failed one or more thresholds;
  `best-overrides.json` retains the starting baseline, while
  `experiment-overrides.json` preserves the rejected candidate for review.
- `incomplete`: required training or holdout coverage is missing or a partial
  training subset was requested; the candidate cannot be promoted.
- `no_accepted_edit`: complete training found no candidate that passed the
  existing training gates.
- `not_evaluated`: a training candidate exists, but holdout evaluation was not
  requested; the candidate cannot be promoted.

## Evidence boundary

The evaluator can establish that the selected rubric override improved the
configured judge measurements on this fixed holdout set. This alone does not
establish a broad quality improvement across arbitrary production prompts;
the report must retain per-directive deltas and the tested brief/sample
coverage.

## Observed recovery evidence — 2026-10-17

- The first retained landing baseline generated all 16 declared HTML pages,
  all routed to `landing`, but only seven were judged; nine captures failed.
  Its partial mean is not a valid quality baseline.
- Capture calibration now records exact source hashes, page URL identity,
  viewport geometry, physical screenshot dimensions, and canonical PNG hashes.
  The judge receives 1280×800 viewport frames; physical device pixels are not
  mistaken for CSS pixels when slicing a page.
- Two consecutive captures in an existing task session and one capture in a
  new default task session each produced three verified 1280×800 frames.
  A subsequent full replay failed during pinned-tab cleanup and could not
  continue. These smoke successes do not establish full-run reliability.
- After explicit task-tab activation, bounded animation waits, and exact
  ownership cleanup were added, `capture-lifecycle-proof-r3` completed four
  consecutive default-session captures: 4/4 captured, 12 canonical frames,
  zero cleanup errors, and settled fonts/images in every sidecar. This proves
  that cohort's capture lifecycle; full training coverage remains required.
- The failed replay and its dependent retained-artifact judge were stopped;
  original HTML and failure artifacts remain under
  `~/.local/share/ship-fast/quality-loop/2026-10-17/baseline-r1/`.
- Retained-artifact scoring binds cached judgments to the HTML, brief, frame
  hashes, judge configuration, and evaluator implementation hashes captured
  at process startup. Changed evaluator code invalidates cached judgments.
- Threshold validation rejects non-finite or weakened settings before any
  evaluation: target drop must be within `[0.15, 1]`, and mean tolerance within
  `[0, 0.25]`. Focused review confirmed the threshold and cache-provenance
  fixes. Missing-input scoring produced `complete=false`, `judged=0/16`, and
  exit code 1 without provider calls.

Engine quality improvement, candidate confirmation, matched holdout, and
production promotion are **not proven**. No candidate has been promoted.
