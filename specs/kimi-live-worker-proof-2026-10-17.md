# Live proof of rating-triggered Kimi synthesis

This records new evidence for `kimi-rating-trigger-2026-10-17.md`. It does not
change approved product requirements or establish improved website quality.

## Observed runtime

On dev Convex `adventurous-mastiff-582`, the normal owner-authorized
`engineFeedback.submitRating` mutation admitted five distinct briefs. The fifth
rating automatically scheduled `engineFeedbackWorker.processPendingRatings`.
The worker claimed one batch, called Kimi once, and stored its structured proposal
and all five processed ratings. CI did not execute Kimi.

- Batch: `y573h0am65q3eqp5135dxygf0x8geq9r`.
- Scheduled action: `kc21aej7aj2rm8eyhdj43hnxs18getnn`.
- Provider/model: Wafer / Kimi-K3.
- Attempts: one; provider HTTP status 200.
- Elapsed time: 20,150 ms.
- Tokens: 8,601 input + 2,390 output = 10,991 total; usage complete.
- Result: `needs_review`, with proposed changes to design, prevention, and images.
- All five evidence IDs matched the five processed ratings. Before/after hashes
  for all five shared blocks were independently recomputed and matched.
- After completion: no active worker, no second batch or retry.

## Fixture boundary and cleanup

Inputs were clearly labeled **integration fixtures derived from retained
automated critiques, not human feedback**. Five temporary private session rows
were created solely to exercise canonical ownership and admission; no websites
were generated, and these rows did not represent real generated sessions.

Preflight required dev deployment, empty feedback tables, uncapped bounded scans,
and no active feedback worker. After archiving the result, guarded cleanup removed
only the five fixture sessions, five ratings, five brief groups, and one batch.
Subsequent queries observed empty feedback tables, zero fixture sessions, and no
active worker. Scheduler audit metadata was preserved.

The internal probe was archived, moved out of the repository, and removed from
the deployed dev API. Calling it afterward returned function-not-found; generated
API bindings also contain no probe reference. No permanent diagnostic API remains.

## Review and promotion boundary

The actual stored proposal passed the source-promotion tool's dry run with zero
files written. Its prevention block is computed from the fault catalog and
therefore requires manual source review rather than replacement by a static string.

Independent review supported the overlap/scrim guidance for consideration. It
held the design and image replacements as written: the former could suppress
intentional whitespace, while the latter needed to preserve supplied or authorized
exact-person portraits required by `PRODUCT-SPEC.md`. No proposal block was
promoted to production source by this proof run.

This proves a nonempty scheduled worker/provider/result-storage path. Actual
customer feedback, the reopened-preview interaction, release through PR/CI, and
better future website quality remain **Not proven** by this check. The five-brief
cadence remains provisional, based on the previously retained cadence experiment.

Evidence root:
`~/.local/share/ship-fast/quality-loop/2026-10-17/rating-trigger-proof/live-worker-proof/`.
Key artifacts: `seed-once.json`, `provider-proposal.json`,
`live-worker-verification.json`, `cleanup-once.json`,
`preflight-after-cleanup.json`, `status-after-cleanup.json`,
`probe-removal-verification.json`, and `proposal-review.json`.
