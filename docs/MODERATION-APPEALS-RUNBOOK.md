# Moderation appeal and audit runbook

This runbook covers an appeal after Ship Fast returns the stable
`CONTENT_POLICY` response. It does not apply when the response is
`CONTENT_MODERATION_UNAVAILABLE` or `SAFETY_REVIEW_INCOMPLETE`; those are
service incidents, not a finding about the customer.

## Customer channel and deadline

The customer contact published in the privacy policy is
`hello@ship-fast.ai`. Treat the time that an appeal reaches that mailbox as
the start of a **48-hour** review deadline. A reply must state one of these
outcomes before the deadline:

1. the block remains in place, with a non-sensitive explanation;
2. the block is withdrawn and the customer receives a safe next step; or
3. the appeal is escalated to the designated policy owner, including a named
   follow-up time.

Do not ask a customer to resend the rejected text in an email reply. The
application deliberately does not retain blocked text in its moderation
records, and a mail thread is not an approved replacement data store.

## Evidence available to the reviewer

For a new blocked request, `contentModerationFlags` stores the following
review metadata:

- flag ID, creation and expiry time;
- decision source, category, rule ID, matched field, and input surface;
- classifier model when a semantic decision used one;
- authenticated user identity where available, or hashed anonymous/client
  identifiers; and
- an HMAC-based prompt fingerprint, never the raw blocked prompt.

The record expires 90 days after creation. Slack notification metadata includes
the flag ID and decision metadata but no prompt text. Record the flag ID in
the appeal case; it is the only stable correlation key available to operators.

## Safe triage procedure

1. Confirm the customer received `CONTENT_POLICY`, rather than an unavailable
   or incomplete-review response.
2. Record the email receipt time, requester account email if any, request
   surface, and flag ID when it is available from the operator Slack alert.
3. Confirm the metadata record has not expired. Do not reconstruct, copy, or
   request the blocked prompt.
4. Compare source, category, matched field, rule ID, and model identifier with
   the moderation policy. A decision can be audited from this metadata, but a
   fingerprint cannot reveal or semantically review the original text.
5. Send the deadline-bound outcome. Keep the appeal correspondence and any
   reviewer rationale in the approved support system, not in Convex moderation
   records or Slack.

## Launch blockers this runbook does not remove

The current repository has no appeal table/state, operator-only review query,
SLA timer, customer-visible flag ID, or operator action that can withdraw a
block. Therefore an operator cannot complete the review procedure end to end
from the product alone. Before public launch, the designated policy owner must
provide all of the following outside this repository:

- a monitored `hello@ship-fast.ai` mailbox and named primary/backup reviewer;
- a ticketing or incident system that timestamps intake, assignment, outcome,
  and the 48-hour deadline;
- an access-controlled way to correlate a support case to a moderation flag
  without exposing prompt text; and
- an approved, audited procedure for any exceptional unblock decision.

After these are in place, run one controlled blocked-request appeal using a
non-sensitive test phrase. Preserve the case timestamp, flag ID, response
deadline, reviewer, and final outcome as launch evidence. Do not use customer
content for that drill.

## Code evidence

| Concern                        | Current implementation                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| New-record redaction           | `convex/moderation.ts` fingerprints `prompt` before insert.                              |
| Legacy redaction and retention | `convex/moderation_retention.ts` removes legacy raw prompts and purges expired metadata. |
| Daily retention trigger        | `convex/crons.ts` schedules the purge at `04:00` daily.                                  |
| Slack redaction                | `convex/lib/slack_notifications_shared.ts` emits decision metadata and flag ID only.     |
| Published contact              | `src/routes/privacy/-PrivacyPage.tsx` publishes `hello@ship-fast.ai`.                    |
