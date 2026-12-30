# Architecture Plan: Value-First Conversion Journey

Status: draft for human review

## Goal

Turn a visitor's first personalized Ship Fast site into a compelling paid launch decision after two genuinely useful free value events, without deceptive urgency, data hostage-taking, or surprise billing.

## Bottom Line

The recommended strategy is not a conventional generous freemium credit loop. It is a finite proof-of-value journey:

1. **Proof 1 — “It can build my idea.”** Generate one complete, high-quality site anonymously.
2. **Proof 2 — “It understands my feedback.”** Let the user apply one meaningful, visible refinement to that site.
3. **Value receipt — “This is already mine.”** Show the completed result, the work performed, and the exact professional-launch gaps.
4. **Claim and launch — ₹999/month.** Preserve the artifact, require identity to claim it, and make payment the direct route to continued iteration and professional use.
5. **Immediate payoff.** Return to the same project after checkout and unlock launch actions immediately.

The pressure comes from earned ownership, visible readiness, and a real exhausted allowance. It must never come from fake countdowns, hidden terms, threatened deletion, or deliberately crippled output.

## Conversion Change Summary

| Journey area        | Current experience                                                         | Proposed change                                                                                                                       | Conversion purpose                                                            |
| ------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Free allowance      | Anonymous: 2/day and 10/month. Signed-in Free: 5/day and 10/month.         | Two valuable events: one complete site plus one meaningful refinement.                                                                | Prevent indefinite free use while proving both generation and responsiveness. |
| Signup timing       | Signup appears through navigation, quotas, editing, shipping, or checkout. | Request signup after the improved result is visible.                                                                                  | Capture identity at peak ownership.                                           |
| First experience    | User submits a prompt and receives a preview.                              | Preserve full-quality anonymous generation.                                                                                           | Demonstrate value before asking for commitment.                               |
| Second experience   | Another general generation or edit.                                        | Guide one high-impact refinement of the existing site.                                                                                | Make the site feel personally owned.                                          |
| Limit messaging     | Quota state can appear inconsistently.                                     | Disclose “Build and refine one site free” before generation.                                                                          | Create a firm boundary without surprise.                                      |
| Paywall             | Generic Pro upgrade prompts.                                               | Personalized “Claim and launch [project]” value receipt.                                                                              | Connect payment directly to the finished artifact.                            |
| Free remainder      | Recurring generations and public projects.                                 | Preserve the branded public preview, but stop further costly AI work.                                                                 | Avoid data hostage-taking while maintaining pressure.                         |
| Paid offer          | Feature-oriented ₹999 Pro plan.                                            | One professional-launch package at ₹999/month.                                                                                        | Sell the outcome instead of credits.                                          |
| Paid unlocks        | Features appear across separate surfaces.                                  | Present domain, privacy, editing, localization, exports, GitHub, deployment, commerce, analytics, SEO, and branding removal together. | Make the upgrade's immediate value unmistakable.                              |
| Checkout            | Authentication, pricing, and payment can create context switches.          | Continuous claim → Razorpay → entitlement → resume flow.                                                                              | Prevent momentum loss.                                                        |
| After payment       | User returns to the normal dashboard.                                      | Resume the blocked action and open a three-step launch checklist.                                                                     | Make purchase visibly useful within seconds.                                  |
| Non-buyers          | Users repeatedly encounter quota and paywall surfaces.                     | Keep the preview accessible; re-present payment only at new paid-intent actions.                                                      | Preserve trust and later conversion.                                          |
| Retention           | Primarily more generations and paid features.                              | Provide monthly evidence of launches, improvements, leads, SEO, and site health.                                                      | Give customers an outcome-based reason to renew.                              |
| Measurement         | No complete preview-to-paid funnel.                                        | Instrument every stage from prompt through 60-day retention.                                                                          | Optimize retained revenue rather than accidental checkout.                    |
| Persuasion boundary | Not centrally defined.                                                     | Ban fake urgency, hidden renewal, deletion threats, and cancellation friction.                                                        | Reduce churn, refunds, regulatory risk, and distrust.                         |

## Context

Ship Fast currently has a broader recurring free allowance:

- Anonymous visitors: 2 generations/day, 10/month, plus one share-based daily generation.
- Signed-in Free users: 5 generations/day, 10/month.
- Pro: ₹999/month and 30 generations/month.
- Free projects are public, indexed, gallery-visible, and branded.
- Pro unlocks privacy, editing, localization, export, GitHub, deployment, commerce, and unbranded output.

The current funnel already supports anonymous generation, session claiming, dashboard activation, entitlement gates, and Razorpay. The redesign should compose these existing boundaries, not create a second conversion system.

### Why This Can Beat Competitors

| Market pattern          | Competitor behavior                                                                                                                          | Ship Fast advantage                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Recurring free credits  | Lovable grants 5/day with a 30/month free cap; Bolt grants 300K tokens/day and 1M/month; v0 grants monthly credits and daily message limits. | Give fewer but richer free actions and explain them as outcomes, not tokens. Optimize for builders with intent, not indefinite hobby usage. |
| Token/credit complexity | Bolt, Lovable, v0, and Framer expose variable usage units and top-ups.                                                                       | Keep the buyer decision simple: one ₹999 Pro plan, 30 generations/month, clear per-action allowance, no hidden multipliers.                 |
| Professional-use gates  | Competitors monetize custom domains, branding removal, privacy, export, integrations, and production scale.                                  | Bundle every professional-launch capability behind one contextual “Launch this site” decision at the moment the user's site is ready.       |
| Work preservation       | Leading products pause new AI work when allowance ends and preserve projects.                                                                | Preserve the completed preview indefinitely; stop new costly actions but never threaten deletion.                                           |
| Generic upgrade pages   | Competitors often route to plan tables detached from the artifact.                                                                           | Make the paywall a personalized value receipt containing the user's brand, preview, completed milestones, and exact unlocks.                |
| Post-launch value       | Framer and Durable increasingly sell analytics, SEO, maintenance, and ongoing business outcomes.                                             | Make Pro feel like an operating system for the live site, not merely another bundle of generations.                                         |

Primary market references: [Lovable plans](https://docs.lovable.dev/introduction/subscription-plans), [Bolt pricing](https://bolt.new/pricing), [v0 pricing](https://v0.app/docs/pricing), [Replit Starter](https://docs.replit.com/billing/plans/starter-plan), [Framer AI credits](https://www.framer.com/help/articles/how-ai-credits-and-agents-pricing-work/), and [Wix plans](https://www.wix.com/plans).

### References

- Goal spec: `specs/PRODUCT-SPEC.md`
- Repository map: explore the directory structure
- Current journey: `src/features/home/`, `src/features/dashboard/`, `src/features/billing/`, `src/features/session/`, and `convex/`
- Current implementation baseline: commit `a0eaf4501288bafea244c0e5f6eab825bf7920ca`
- Behavioral evidence: [IKEA effect](https://www.sciencedirect.com/science/article/pii/S1057740811000829), [goal-gradient effect](https://journals.sagepub.com/doi/10.1509/jmkr.43.1.39), [endowed progress](https://academic.oup.com/jcr/article-abstract/32/4/504/1787425), and [trial-length field experiment](https://pmc.ncbi.nlm.nih.gov/articles/PMC12217587/)
- Consumer-protection boundary: [FTC dark-pattern report](https://www.ftc.gov/reports/bringing-dark-patterns-light)

### Constraints

- Preserve the low-friction anonymous first generation.
- Do not open authentication merely because of a generic error or unrelated rate limit.
- Keep the authoritative ₹999/month Pro decision unless the product spec is explicitly amended.
- Use Razorpay for the launch subscription.
- Preserve free projects as public and branded unless the product contract changes.
- Preserve projects and previews when allowance or subscription ends.
- Do not implement annual pricing, credit packs, or discounts until explicitly approved and specified.
- Do not implement code from this plan until the plan and required product-contract changes are approved.

### Ethical and Regulatory Boundary

“Diabolical” means relentlessly optimized around genuine value—not trickery.

Allowed pressure:

- A completed artifact the user helped create.
- Truthful progress toward a professional launch.
- A real, disclosed two-action free allowance.
- A hard stop on the next costly action.
- A clear consequence comparison: what remains free and what Pro unlocks.
- Transparent price, renewal, cancellation, and downgrade behavior.
- Personalized copy based on the user's project—not inferred vulnerability.

Forbidden pressure:

- Fake urgency, resettable countdowns, fake popularity, or invented scarcity.
- Hiding the free allowance until after work begins.
- Preselected paid terms, hidden annual billing, or unexpected renewal.
- Confirm-shaming, suppressed decline actions, or repeated blocking prompts.
- Threatening deletion, blocking access to the preview, or holding user data hostage.
- Obscuring total price with credits, multipliers, or late fees.
- Making cancellation harder than purchase.

### Assumptions

- **ASM-001:** “Two tests” means one initial full generation plus one meaningful refinement—not two arbitrary prompts. — _Why:_ these prove distinct capabilities and maximize earned ownership. — Confidence: HIGH
- **ASM-002:** The free artifact remains viewable and shareable as a branded public preview after allowance exhaustion. — _Why:_ preservation supports trust, referrals, and later conversion. — Confidence: HIGH
- **ASM-003:** Identity is requested only after value is visible or when required to preserve/claim the project. — _Why:_ this preserves the existing low-friction product principle. — Confidence: HIGH
- **ASM-004:** The main optimization target is 60-day retained paid revenue per eligible visitor, not raw checkout conversion. — _Why:_ refunds, accidental purchases, and rapid churn are false wins. — Confidence: HIGH
- **ASM-005:** Current quota behavior is a baseline to test against, not an invariant. Replacing recurring free resets requires explicit product-spec approval. — Confidence: HIGH

### Open Questions

- **OQ-001:** Should the two-action allowance be lifetime per account, per project, or recover slowly? — _Recommendation:_ one proof journey per account, with referral rewards granted after a referred user activates or pays—not daily replenishment.
- **OQ-002:** Can a free preview be publicly published on a Ship Fast subdomain, or only shared as a preview? — _Recommendation:_ allow a branded public subdomain because it creates acquisition inventory while preserving the professional-domain gate.
- **OQ-003:** Should account creation occur immediately after Proof 1 or after Proof 2? — _Recommendation:_ after Proof 2, unless session-loss risk data proves earlier claiming materially improves completion.
- **OQ-004:** What refund promise can be offered with Razorpay? — _Recommendation:_ a clearly stated first-purchase guarantee, subject to legal and payment-operations review.
- **OQ-005:** Should signed-in Free retain any monthly generation allowance after the proof journey? — _Recommendation:_ no recurring full generations; retain non-costly editing/viewing and occasional earned referral value.
- **OQ-006:** Which current source/spec contradictions represent intended product changes? They must be resolved before funnel experiments receive authoritative interpretation.

---

## Recommended User Journey

### Stage 0 — Acquisition: “Show, Don't Explain”

The homepage opens with the prompt, examples, and a compact disclosure:

> Build and refine one site free. No card. Professional launch requires Pro.

Do not lead with pricing tables or account creation. Gallery Remix remains a parallel acquisition path and enters the same allowance state machine.

Success condition: visitor submits a substantive prompt.

### Stage 1 — Proof 1: Complete First Site

Generate a complete site with normal quality. Never reduce quality to manufacture upgrade pressure.

During generation:

- Show real progress tied to actual generation stages.
- State “Free build 1 of 2” without alarming language.
- Preserve the session through the existing anonymous owner mechanism.

After completion:

- Put the preview first.
- Let the user explore pages and interactions.
- Show one primary action: “Make it feel like mine.”
- Offer three project-specific refinement suggestions and free-form feedback.

Success condition: preview renders and the user meaningfully interacts with it.

### Stage 2 — Proof 2: One High-Impact Refinement

The second free action must demonstrate responsiveness, not merely produce another random site.

Eligible refinements:

- Rewrite the hero around the user's audience.
- Change the visual direction.
- Add or transform one important section.
- Apply a selected-element edit.

Before submission, display “Last free refinement” and what happens afterward. The user should never discover the limit only after clicking.

After completion:

- Keep the improved site fully visible.
- Mark both proof milestones complete.
- Remove generic generation CTAs and replace them with the personalized launch decision.

Success condition: revised artifact renders and differs meaningfully from Proof 1.

### Stage 3 — Value Receipt: Peak Conversion Moment

Present a focused, project-specific surface—not a generic pricing page.

Content:

- Project thumbnail, name, and live preview.
- “Your site is ready to become real.”
- Completed receipt: pages generated, refinement applied, theme, localization readiness, and launch checks.
- “Keep free” column: branded public preview, view/share access, no more AI generation.
- “Launch with Pro” column: custom domain, private project, continued AI iteration, editing, localization, export, GitHub, deployment, commerce, analytics/SEO, and branding removal.
- One price: ₹999/month, 30 generations/month.
- Clear renewal and cancellation text beside the CTA.
- Primary CTA: “Claim and launch [project name].”
- Secondary action: “Keep public preview.”

The secondary action must be visible and honest, but the primary path receives stronger visual hierarchy because it advances the user's stated goal.

### Stage 4 — Claim and Checkout: One Continuous Commitment

Combine identity and purchase into one uninterrupted flow:

1. Claim the existing anonymous project.
2. Confirm the single Pro offer and billing terms.
3. Complete Razorpay checkout.
4. Reconcile entitlement.
5. Resume the exact paused project.

Do not send the user through homepage, account dashboard, then pricing, then checkout. Every extra context switch destroys momentum.

If checkout fails, preserve the project and return a precise recovery action. Do not consume another generation.

### Stage 5 — Immediate Paid Payoff

Within the first post-payment screen:

- Confirm the project is claimed and Pro is active.
- Restore the blocked action.
- Open a three-step professional launch checklist:
  1. Choose privacy and branding.
  2. Connect domain or deployment target.
  3. Publish and verify.
- Show remaining monthly generations in plain language.
- Offer the most relevant next action for the site kind.

The purchase must visibly change the product within seconds.

### Stage 6 — Non-Buyer Recovery

For users who create an account but decline payment:

- Keep the branded preview accessible.
- Send only consented lifecycle messages.
- Email a preview image and direct resume link immediately after project claiming.
- Follow up based on real project state: “Your custom domain is the remaining launch step,” not generic urgency.
- Stop repeated paywall prompts after explicit dismissal; re-present only at a new paid-intent action.

### Stage 7 — Retention and Expansion

Pro retention should be tied to operating a live site:

- Conversion and SEO recommendations.
- Content/localization refreshes.
- Lead and commerce health.
- Deployment, uptime, and performance status.
- Monthly outcome receipt: what Ship Fast created, improved, published, or protected.

Do not make “more generations” the sole renewal reason.

---

## Product-Contract Reconciliation Required Before Implementation

The read-only audit found eight conflicts that would corrupt funnel experiments if left unresolved:

1. Pricing spec hides Free for signed-in Free users; source/tests keep it visible.
2. Anonymous quota exists server-side but homepage reads it only after sign-in.
3. Onboarding spec promises coach marks removed from the current product.
4. Paywall advertises benefits not present in the authoritative Pro contract.
5. Deferred credit packs remain visible/clickable while checkout is disabled.
6. A hard 15-character prompt minimum conflicts with the non-blocking prompt contract.
7. Product contract implies paid projects are private; source permits Pro users to make them public.
8. Analytics documentation and source disagree on production/staging enablement.

These are product decisions, not cleanup details. No spec should be silently changed to match code.

---

## Components

### Conversion Journey Policy (`src/features/conversion/`)

**Responsibility:** Own the user-visible journey states and decide the next conversion moment from authoritative allowance, identity, project, and entitlement facts.

**Boundaries:**

- Exposes: journey state, remaining proof actions, permitted next actions, and conversion reason.
- Depends on: quota/entitlement service, session ownership, project readiness, and experiment assignment.

**Key decisions:**

- Use an explicit state machine rather than scattered modal conditions.
- Distinguish authentication need, quota exhaustion, entitlement need, and recoverable errors.
- Keep copy and policy outcomes project-aware but site-kind generic.

### Allowance and Entitlement Ledger (`convex/` and existing billing/session services)

**Responsibility:** Authoritatively record consumed proof actions, paid allowance, referrals, and entitlement transitions.

**Boundaries:**

- Exposes: admission decision with stable reason codes and remaining allowance.
- Depends on: anonymous owner secret, claimed account identity, billing status, and idempotent action IDs.

**Key decisions:**

- Count completed value events, not clicks or failed attempts.
- Never charge allowance for failed generation, failed repair, or checkout recovery.
- Avoid invasive device fingerprinting; use existing ownership/account boundaries plus proportionate abuse controls.

### Activation Experience (`src/features/home/`, `src/features/dashboard/`)

**Responsibility:** Deliver Proof 1 and Proof 2, display real progress, and surface the personalized value receipt.

**Boundaries:**

- Exposes: prompt/refinement interactions and rendered project state.
- Depends on: conversion policy and generation/session services.

**Key decisions:**

- Preview remains the dominant visual object.
- The second action is an adaptation proof against the existing artifact.
- Paywall appears only after success or at a clearly paid-intent action.

### Claim and Purchase Orchestrator (`src/features/billing/`, authentication, Razorpay)

**Responsibility:** Preserve context across claim, checkout, entitlement reconciliation, and resume.

**Boundaries:**

- Exposes: resumable purchase state and stable checkout outcomes.
- Depends on: session claiming, Razorpay, billing mutations, and conversion policy.

**Key decisions:**

- One plan and one primary CTA at launch.
- Identity and checkout form one continuous journey.
- Entitlement updates are idempotent and never lose the paused action.

### Funnel Telemetry and Experimentation (analytics/attribution boundaries)

**Responsibility:** Produce a trustworthy end-to-end funnel and deterministic experiment assignments.

**Boundaries:**

- Exposes: privacy-safe events and weekly cohort reports.
- Depends on: Plausible/LogRocket where appropriate, server-side generation/billing facts, and referral attribution.

**Key decisions:**

- Server-confirmed events are authoritative for completion, claim, checkout, payment, refund, and cancellation.
- Client events cover impressions and interactions.
- Experiments cannot vary disclosure, consent, cancellation ease, or other trust/compliance invariants.

### Post-Purchase Launch and Retention (`src/features/deployments/`, exports, SEO/AEO, commerce)

**Responsibility:** Deliver immediate professional value after payment and recurring proof before renewal.

**Boundaries:**

- Exposes: launch checklist, outcome receipts, and relevant ongoing recommendations.
- Depends on: entitlement, deployment/export state, analytics, SEO/AEO, and commerce status.

**Key decisions:**

- First paid screen completes the action that caused the paywall.
- Retention is outcome-based, not credit-consumption-based.

---

## Interfaces

### Activation Experience → Conversion Journey Policy

**Contract:** Sends current identity, project readiness, successful value-event count, requested action, and experiment assignment; receives allowed/blocked plus stable reason and presentation state.

**Direction:** UI asks before generation-affecting or paid-intent actions.

**Invariants:** Generic failures and unrelated 429 responses never trigger authentication or purchase.

### Conversion Journey Policy → Allowance and Entitlement Ledger

**Contract:** Idempotent admission and completion records keyed by action ID, owner/account, project, action class, and result.

**Direction:** Policy queries before work and records only after a verified successful outcome.

**Invariants:** Failed work consumes no proof action; retries remain within the same action ID.

### Value Receipt → Claim and Purchase Orchestrator

**Contract:** Project identity, paused action, selected plan, attribution, and journey state.

**Direction:** Personalized paywall initiates claim/checkout; orchestrator returns success, recoverable failure, or cancellation.

**Invariants:** Project context survives every result; total price and renewal terms are visible before payment.

### Purchase Orchestrator → Post-Purchase Launch

**Contract:** Confirmed entitlement, claimed project, and paused action.

**Direction:** Successful payment atomically activates Pro and resumes the journey.

**Invariants:** No success state before server-confirmed entitlement.

### All Journey Components → Funnel Telemetry

**Contract:** Stable event schema with journey version, experiment arm, account/anonymous cohort, project/site kind, acquisition source, timestamp, and server/client evidence class.

**Direction:** Components emit; telemetry never controls entitlement.

**Invariants:** No raw prompts, secrets, or unnecessary personal data in analytics.

---

## Data Flow

```text
Visitor prompt
  → anonymous admission
  → Proof 1 generation completes
  → preview interaction
  → Proof 2 refinement admission
  → refinement completes
  → personalized value receipt
  → project claim
  → Razorpay checkout
  → server-confirmed entitlement
  → paused action resumes
  → professional launch checklist
  → recurring outcome loop
```

Every transition emits a funnel event. Failed generation returns to the same proof state. Declined payment returns to the preserved public preview. Expired Pro returns to viewable/live project state with editing blocked, matching the existing grace-period contract.

---

## Metrics and Experiments

### North-Star Metric

**60-day retained paid revenue per visitor who receives a successful Proof 1 artifact.**

This combines conversion, price realization, refunds, and early churn.

### Funnel Metrics

- Landing → substantive prompt.
- Prompt → successful Proof 1.
- Proof 1 → meaningful preview interaction.
- Proof 1 → Proof 2 submission.
- Proof 2 → successful refinement.
- Value receipt impression → claim start.
- Claim start → account completion.
- Account completion → checkout start.
- Checkout start → paid entitlement.
- Paid entitlement → first professional launch action.
- Paid entitlement → published/deployed site.
- 30/60-day retained subscription.

### Guardrails

- Generation success and time-to-value.
- Refunds, chargebacks, and first-30-day cancellation.
- Support contacts and “surprise billing” complaints.
- Paywall dismissal and project abandonment.
- Free-preview sharing/referral rate.
- Cost per successful proof journey.
- Accessibility and mobile completion.
- Data-deletion and cancellation success.

### Experiment Sequence

Run sequentially; do not stack unknowns.

1. **Instrumentation baseline:** no funnel behavior change.
2. **Second proof quality:** generic free second prompt vs guided high-impact refinement.
3. **Claim timing:** after Proof 1 vs after Proof 2.
4. **Paywall framing:** “Upgrade to Pro” vs personalized “Claim and launch [project].”
5. **Allowance policy:** current recurring quota vs two-event proof journey.
6. **Free remainder:** view-only preview vs branded public subdomain.
7. **Risk reversal:** standard checkout vs prominent cancellation/refund reassurance.
8. **Post-payment handoff:** generic dashboard vs immediate launch checklist.

Randomize by account/anonymous owner, use intention-to-treat analysis, pre-register one primary metric, and run through at least one billing/refund window. Segment by novice/experienced user, acquisition source, site kind, geography, and cost-to-serve.

---

## Cross-Cutting Concerns

| Concern        | Approach                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Error handling | Stable reason codes distinguish allowance, auth, entitlement, payment, moderation, and technical failure. Preserve context and never consume allowance on failure. |
| Observability  | Join client impressions with server-confirmed generation, claim, billing, refund, cancellation, export, and deployment events.                                     |
| Configuration  | Version journey policy and experiments server-side; pricing and core product contract cannot be changed by experiment flags.                                       |
| Security       | Reuse anonymous ownership and authenticated claims; never place owner secrets in URLs or analytics.                                                                |
| Privacy        | Minimize funnel payloads; separate transactional project messages from marketing consent.                                                                          |
| Accessibility  | Paywalls, decline actions, terms, and checkout must be keyboard/screen-reader complete and visually legible.                                                       |
| Testing        | State-machine contract tests, quota idempotency tests, claim/checkout recovery tests, and real-path browser verification for every experiment arm.                 |
| Economics      | Track provider cost and contribution margin per successful proof journey and retained subscriber.                                                                  |

---

## Decomposition

Each scope becomes a later implementation-planning task only after product approval.

### Scope 1: Contract Reconciliation and Funnel Baseline

**Components:** Product spec, entitlement definitions, telemetry schema, cohort report.

**Boundary:** Resolve the eight documented contradictions and add measurement without changing conversion behavior.

**Done when:** Every current journey stage has a stable event; source and spec agree on Free/Pro surfaces, quotas, visibility, and advertised benefits; a weekly baseline funnel can be reproduced.

**Depends on:** none.

### Scope 2: Proof-Event Allowance Policy

**Components:** Conversion Journey Policy, Allowance and Entitlement Ledger.

**Boundary:** Define and enforce successful Proof 1/Proof 2 counting, retries, account claiming, referrals, and abuse controls.

**Done when:** Every admission path returns the same authoritative state; failed work consumes nothing; anonymous-to-account claiming preserves counts; experiment assignment is deterministic.

**Depends on:** Scope 1.

### Scope 3: Activation and Personalized Value Receipt

**Components:** Homepage activation, dashboard refinement, conversion surface.

**Boundary:** Deliver the two proof moments and the project-specific hard gate; no billing implementation.

**Done when:** A new visitor can complete both proofs, see exact remaining allowance before each action, retain the improved preview, and receive a project-specific free-vs-Pro receipt.

**Depends on:** Scope 2.

### Scope 4: Claim, Checkout, and Immediate Resume

**Components:** Authentication/session claiming, Razorpay orchestration, entitlement reconciliation, paid handoff.

**Boundary:** Continuous claim-to-purchase flow and recovery; no lifecycle marketing.

**Done when:** Successful payment claims the same project, activates Pro once, resumes the paused action, and opens the professional launch checklist; cancellation/failure preserves the preview and context.

**Depends on:** Scopes 2 and 3.

### Scope 5: Professional Launch and Retention Loop

**Components:** Deployment/export, domain/privacy/branding, SEO/AEO, analytics, commerce, outcome receipt.

**Boundary:** Immediate paid value and recurring operating value.

**Done when:** A new subscriber can complete a measurable professional launch path, and the product can produce a monthly evidence-based outcome receipt without invented claims.

**Depends on:** Scope 4.

### Scope 6: Experiment Rollout and Optimization

**Components:** Experiment assignment, dashboards, guardrails, staged rollout.

**Boundary:** Run the ordered experiments; never vary trust/compliance invariants.

**Done when:** Each experiment has a preregistered primary metric, guardrails, sample-size/run-window decision, and reversible rollout; winners improve retained revenue without worsening trust or support guardrails.

**Depends on:** Scopes 1–5 as applicable.

### Spec Coverage

| Requirement                                            | Scope          |
| ------------------------------------------------------ | -------------- |
| Transparent two-event free proof journey               | Scopes 2–3     |
| Anonymous first value and session claiming             | Scopes 2–4     |
| Personalized hard gate after successful value          | Scope 3        |
| ₹999/month Pro via Razorpay                            | Scope 4        |
| Public/branded Free and private/unbranded Pro behavior | Scopes 1, 4–5  |
| Project preservation and graceful downgrade            | Scopes 2, 4–5  |
| Continued generation/edit/export/deploy/commerce value | Scopes 4–5     |
| Conversion analytics and controlled experimentation    | Scopes 1 and 6 |
| Ethical/compliant persuasion                           | All scopes     |

## Review Recommendation

Approve the strategy direction first, then resolve OQ-001 through OQ-006 as explicit product decisions. Do not implement the two-event limit until the source/spec contradictions are reconciled and baseline funnel instrumentation is live.
