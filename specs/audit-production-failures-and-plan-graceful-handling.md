# Vision: Production Failure Audit & Graceful Degradation

## Problem Statement

Ship Fast (https://ship-fast.ai) is a single-operator product with a small number of
hard external dependencies. Today, if any one of them fails, the user-visible result
is unspecified: we do not know what the visitor sees, whether their work is lost,
whether they can retry, or whether the operator is even notified.

This is the launch blocker. Not features — knowing what happens when things break.

The goal of this work is to produce a **complete, enumerated inventory of production
failure modes for the core generation path**, and for each one, a specified
user-visible behaviour and operator signal. The output is a plan, not an
implementation.

## Outcome

When this work is complete:

1. Every external dependency in the core path has a named, enumerated set of failure
   modes.
2. Each failure mode has a specified, observable user-visible behaviour — what the
   visitor sees, whether their input survives, and whether/how they can retry.
3. Each failure mode has a specified operator signal — how the operator learns it
   happened.
4. Each failure mode is classified as: already handled, gap, or accepted risk.
5. Gaps are prioritised by (likelihood × user impact), so implementation work can be
   scheduled.

## Personas

**Visitor (unauthenticated first-time user).** Arrives at ship-fast.ai, types a
prompt, expects a generated site. Non-technical. Has no mental model of our
infrastructure. Will not retry more than once. Zero tolerance for a blank screen or
a raw error string. A visitor who sees an unexplained failure does not come back.

**Returning authenticated user.** Has existing generated sessions. Cares most about
not losing prior work. Will tolerate a degraded experience if told what is happening
and if their data is intact.

**Operator (solo founder, on call, terminal-first).** Runs the entire platform alone
via SSH and the Dokploy panel. Needs to learn about failures without a visitor
reporting them, and needs each alert to say what broke and what to do. Cannot
monitor dashboards continuously. An alert that does not name a remediation is noise.

## In Scope — the core path

Only the dependencies required for the product's core promise (visitor types a
prompt, receives a generated site). Everything here is launch-blocking.

- **Groq** — all LLM generation, including the homepage engine and translation.
  Account/billing state, rate limits, latency, model availability, malformed or
  truncated responses.
- **Convex** (self-hosted on the exodus VPS) — persistence and reads for sessions
  and generated artifacts. Availability, out-of-memory conditions, migration and
  deploy failures.
- **Clerk** — authentication. Availability, session/token validity, degraded sign-in.
- **Hosting: Dokploy on the exodus VPS** — the site itself. Host down, container
  down, reverse-proxy misrouting, TLS expiry, disk exhaustion.
- **Secrets/config: Doppler** — missing, stale, or unreadable configuration at
  runtime and at deploy time.

For each dependency, the audit must cover at minimum: total outage, partial/degraded
response, authentication or quota rejection, timeout, and malformed response.

## Out of Scope

Named explicitly so it is not absorbed:

- Payment, billing, and subscription providers — none are integrated today.
- Customer-management concerns: support workflows, refunds, account deletion, CRM.
- Analytics, marketing, and SEO tooling.
- Cost optimisation and provider price changes.
- Multi-region or high-availability redesign. The audit may _identify_ single points
  of failure; redesigning them is separate work.
- Implementing the fixes. This work produces the audit and the prioritised plan.

## Constraints

- Single operator, single VPS. Any proposed handling must be operable by one person
  from a terminal.
- Degradation is strongly preferred over hard failure. A partial or cached result
  with an honest message beats an error page.
- The visitor's typed prompt must never be silently lost, under any failure mode.

## Assumptions

- **ASM-000-1** (HIGH) — The core promise is prompt-to-generated-site. Anything not
  on that path is not launch-blocking.
- **ASM-000-2** (HIGH) — The operator is the only responder. There is no on-call
  rotation and no second pair of hands.
- **ASM-000-3** (MEDIUM) — Groq is the single LLM provider today; there is no
  configured fallback provider. The audit should treat provider loss as a real,
  unmitigated scenario rather than assuming failover exists.

## Open Questions

- **OQ-000-1** — What is the acceptable user-visible behaviour when generation is
  impossible for an extended period: a queued/notify-me flow, a static fallback, or
  an honest "unavailable, try later" page? This is a product decision.
- **OQ-000-2** — Is there an acceptable data-loss window for in-flight generations,
  or must every accepted prompt survive a backend restart?

## Completion Criteria

Falsifiable. This work is done when all of the following hold:

1. Every dependency named under **In Scope** has a written failure-mode inventory
   covering, at minimum, the five categories listed there.
2. No failure mode in any inventory is left without a specified user-visible
   behaviour and a specified operator signal.
3. Every failure mode carries exactly one classification: handled, gap, or accepted
   risk.
4. Every entry classified "handled" cites the specific code path or configuration
   that handles it.
5. Every entry classified "gap" carries a likelihood and user-impact rating, and the
   gaps are ordered into a prioritised list.
6. Both Open Questions above are either resolved by the operator or explicitly
   recorded as deferred with the consequence of deferral stated.

## Non-Goals for the Reviewer

The reviewer should reject on: unenumerated failure modes, "handled" claims without
a cited code path, unfalsifiable behaviour descriptions ("shows a friendly error"),
and any scope absorption from the Out of Scope list.
