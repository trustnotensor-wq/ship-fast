# Rating-triggered global prompt synthesis

This companion specification covers the missing connection between ordinary
feedback submission and Kimi synthesis. It does not change the public feedback
access contract in `PRODUCT-SPEC.md`.

## Required behavior

- Feedback submission keeps its existing public, bounded acceptance behavior.
  Eligibility for paid synthesis is a separate server-verified decision.
- Only a completed canonical generation session rated by its owner or a verified
  administrator contributes to paid synthesis. Anonymous ownership uses the
  existing session ownership secret. The session's stored brief is authoritative;
  submitted prompt text and preview HTML cannot establish eligibility or replace it.
- A rating includes a score and written rationale. Kimi synthesizes those written
  rationales; this workflow does not claim to visually inspect the submitted HTML.
- Durable storage admits a session at most once. A batch contains feedback from
  five distinct normalized briefs. Repeated requests and concurrent admissions
  cannot create duplicate paid batches. Feedback remains available for review.
- A committed rating transaction schedules work outside CI. Synthesis uses the
  same production core as the existing evaluation harness, edits only the five
  existing shared prompt blocks, retains evidence provenance, and enforces the
  immutable baseline character budgets.
- The scheduled production worker makes at most one provider request per batch.
  A claimed attempt is not automatically replayed after an ambiguous failure.
  Durable status makes pending, running, failed, keep, and review-needed
  outcomes inspectable by administrators without exposing the log publicly.
- A synthesis replacement remains a review proposal. Promotion is a reviewed
  source change to the common production prompt, recorded with evidence in Git;
  arbitrary feedback cannot silently rewrite all future websites.

## Reviewed source promotion

`scripts/art-director-loop/promote-feedback.ts` reads an operator proposal or the
admin `getBatch` result. Its default is a dry run. Only `--apply-reviewed` writes
source, after validating the complete before/after block hashes, feedback
evidence, change set, budgets, and current target files. Operator artifacts that
include synthesis source hashes must also match the current source hash set;
Convex batches use their mandatory five-block hashes instead.

The tool updates only the existing static prompt declarations. `PREVENT` is
derived from the `FAULTS` table, so proposals changing it require manual source
review that preserves that derivation. An apply containing that block fails
before any file is written; it must not partially apply the other changes or
freeze the computed prevention rules into a string. Promotion changes ordinary
source for the single generation path; it does not add an alternate prompt lane
or a runtime switch. Commit, review and deployment remain separate actions.

Observed offline promotion checks used temporary source copies: default dry-run
wrote zero files; explicit apply changed only the named design block and the
common prompt composition reflected it; stale block/source baselines and a mixed
computed-PREVENT proposal were rejected without writes. Existing double-quoted
and formatter-produced declarations also accepted a valid promotion. The final
rollback guards were source-reviewed; concurrent filesystem-failure recovery was
not exercised in that smoke check.

## Evidence boundary

The prior operator-only processor and retained paid cadence experiment establish
that Kimi can synthesize feedback. A five-brief batch is a provisional cost/cadence
choice, not a proven universal optimum. A fresh paid synthesis through the new
scheduled worker, production deployment, and a quality gain on future websites
remain **Not proven**.

No website generations or paid synthesis calls are required merely to install,
inspect, or typecheck this connection. Verification must report live provider
calls separately from offline or replay checks.

Observed offline verification established that the extracted portable core
preserves the existing synthesis interface and parses a retained Kimi response
against its original five feedback records. With the runtime attempt limit of
one, an intercepted transport failure produced exactly one attempt. Both probes
made zero network provider calls.

Dev deployment at `adventurous-mastiff-582` was observed. Its missing
`WAFER_API_KEY` was injected from the existing Infisical dev value; no other runtime
key was intentionally changed. A top-level audit-client initialization initially
prevented worker analysis. Moving that initialization inside the existing audit
functions preserved their behavior and allowed the shared prompt data to load
without the unrelated credential.

The actual feedback route handlers, real Request/Response objects, and live dev
Convex admission produced: public save `201`, ineligible unowned-session admission,
cross-origin rejection `403`, and anonymous production-log read rejection `404`.
The local log was isolated; ownership credentials were not persisted. A live
anonymous read of the batch query was denied, and the deployed worker returned
`no_ready_batch` against the empty queue.

A temporary internal dev probe called the actual admission, claim, load and
completion functions in one transaction. Thirteen checks passed: ownership and
deletion guards, duplicate suppression, four-versus-five distinct-brief threshold,
one scheduled action, one atomic claim, canonical brief loading, exact synthetic
proposal persistence and five processed ratings, and absence of a replay job.
The probe deliberately threw before commit. A subsequent read observed zero
rating, brief, batch, or pending synthesis records. The temporary module was
removed and dev redeployed. This proves transactional orchestration and result
storage; the completion payload was explicitly synthetic and did not call Kimi.

Evidence lives under
`~/.local/share/ship-fast/quality-loop/2026-10-17/rating-trigger-proof/`.
