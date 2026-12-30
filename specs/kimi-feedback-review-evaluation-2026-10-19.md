# Reviewed feedback proposal evaluation and provenance

This companion to the rating-triggered global prompt synthesis specification records the evaluation-only path for a feedback proposal. It does not change PRODUCT-SPEC.md or ordinary site generation.

## Required behavior

- Feedback batches retain hashes of the source files used to synthesize them. Evaluation rejects stale or missing proposal provenance; reviewed source apply requires present, current synthesis source hashes. Hashless legacy proposals may be inspected in dry-run mode only.
- A proposal must remain in needs_review. The evaluation loader validates it through the promotion validator in its default dry-run mode and requires that it writes no source files.
- An operator may pass one reviewed proposal to the offline evaluation harness. This input is mutually exclusive with a raw prompt-block override. The harness uses the proposal afterBlocks for that run and records reviewedForThisEvaluation: true and globallyPromoted: false.
- This evaluation-only path does not inject proposal blocks into ordinary generation, promote them, or establish a quality gain. Global prompt changes still require the separately reviewed source-promotion process.

## Evidence boundary

The retained single matched-brief comparison used one sample in each arm. The baseline scored 6/10 and the feedback-derived candidate scored 5/10. The arms had the same brief and runner settings; only the universal prompt block changed. The candidate output changed, demonstrating that the override reached generation, but the judge reported different failure modes: the candidate reduced the placeholder finding from fail to warn while adding layout and text-legibility warnings. This sample does not establish that the proposal improved or degraded quality generally. The proposal remains unpromoted.
