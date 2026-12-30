# Human ratings and shared-prompt clarification

The existing `/api/feedback` route stores human `rating`, `rationale`, and
prompt/session context in `.forge/engine-feedback.json`. These records were
not compatible with the synthesis processor's separate Kimi-judgment format.
The processor now accepts that existing ratings log directly through its
`--feedback` argument. Human ratings retain their score and free-text
rationale with explicit `human-rating` provenance and no invented judge
findings. Missing prompt or rationale is recorded as a skipped input with a
reason instead of breaking ingestion of the remaining records.

Kimi judgments with substantive findings remain eligible even when their
separate suggestion is empty; no recommendation is fabricated. Offline
checks of the real synthesis entry point confirmed that human rationale and
judge findings each satisfy evidence validation, while an entry with neither
is rejected. These checks removed the provider credential only inside the
short-lived verification process, so all three made zero provider calls.

This uses the existing five-distinct-case buffer, explicit synthesis command,
transaction lock, and reviewed proposal workflow. It adds no automatic paid
callback to the feedback API. The operator invokes synthesis against saved
ratings; production prompt promotion remains a reviewed source commit.
The existing rating route has no durable background-job abstraction; adding
a model call to its response path would impose synthesis latency on rating
submission. An automatic post-rating synthesis trigger is not implemented or
claimed by this change.

Observed ingestion verification: no local human-rating log was present, so a
three-row fixture matching the real `FeedbackEntry` schema was used. One
informative rating retained its exact ID, score, rationale, session, and
timestamp; two incomplete rows retained explicit skip reasons. The existing
118-row judgment export retained 113 records and excluded five flagged image
mismatches, including preservation of the meaningful blank-suggestion row.
A historical synthesis replay was rejected because its prompt baseline
predates the image-contract clarification. No stale proposal was promoted.
These checks made zero provider calls. A live user-rating-to-production
round trip remains **Not proven**.

## Shared image contract

The shared image contract requires photo-free data tools, dashboards, docs,
and app-like surfaces. Its following sentence allowed a text-only hero only
when the media inventory was empty, without limiting that restriction to the
preceding media-centric site kinds. This ambiguous scope could contradict the
photo-free instruction when assets were supplied for an app brief.

The clarification scopes that restriction to media-centric kinds. It changes
one sentence in `IMG_CONTRACT`, preserving the existing requirement in
`specs/generation-prompt-language-spec.md`: landing pages use appropriate
photography and apps/tools use interface elements. It adds no site-specific
branch, runtime toggle, repair, or additional provider call.

Feedback context: the retained personal-finance baseline includes a judgment
that fails a stock-laptop hero on a dashboard. This establishes relevance,
not causality. The broader product-UI candidate had mixed five-brief results
and is not promoted.

This source clarification supersedes the unchanged-production-prompt
observation recorded for commit `b7ee6a39` in
`specs/kimi-quality-loop-proof-2026-10-17.md`. The synthesized replacements
remain reviewable proposals; this is a separately reviewed contract fix.

Acceptance: the default shared prompt contains the scoped restriction and
retains the photo-free app instruction; both normal and fan-out writers use
that shared prompt. Evidence: runtime composition inspection and source
review. Generated-site quality improvement and deployment remain **Not
proven**. Verification uses existing files and no provider calls.
