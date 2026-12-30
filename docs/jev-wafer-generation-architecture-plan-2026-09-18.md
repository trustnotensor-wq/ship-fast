# Ship Fast: Jev + Wafer Website Generation Architecture

Date: 2026-09-18  
Status: Proposed architecture for review; not an implemented or performance-verified system.  
Scope: Prompt-to-original-website generation, immediate Jev decisions, Wafer code generation, and joint speed/quality qualification.

## 1. Architectural Position

Use Jev immediately after request admission to make small, parallel decisions about the submitted brief. Compile those decisions into a versioned website contract. Use a benchmark-selected Wafer-served generative model to author the actual HTML, CSS, JavaScript, copy, and interactions. Verify the rendered result before declaring it ready.

The website architecture is a collaboration between three capabilities:

- **Jev:** interpret intent, judge structural needs, select among supplied alternatives, and flag uncertainty.
- **Ship Fast code:** enforce known rules, assemble contracts, manage dependencies, validate outputs, and decide whether evidence permits publication.
- **Wafer-served generator:** invent the brief-specific visual concept and implement original source code within that contract.

Jev does not invent arbitrary text, generate code, or see screenshots. A Wafer endpoint does not, by itself, supply art direction. The architecture must give each system the work it can actually perform.

The product objective is simultaneous excellence in generation speed, delivered-site performance, and visual/functional quality. No weighted score may let speed compensate for broken or mediocre output, or let beautiful output conceal missed latency targets. A configuration qualifies only when it clears all gates together. That is a release policy, not a claim that any model can guarantee award-winning results for arbitrary prompts in a fixed number of seconds.

## 2. Evidence and Existing Contract

### Evidence labels

- **VERIFIED DOCUMENTATION:** official pages were inspected; their claims are attributed to the vendor, not measured by Ship Fast.
- **OBSERVED SOURCE:** repository source or Git history was inspected; deployed behavior was not exercised.
- **PROPOSED:** architectural decision or acceptance target requiring implementation and measurement.
- **UNVERIFIED:** account access, throughput, cost, quality, or behavior lacking direct runtime evidence.

### Current implementation

Observed source path:

`createSessionFromHttp -> /api/sessions/create -> session admission -> startVpsGeneration -> runPlaygroundGeneration -> homepage persistence -> background subpages`

| Existing boundary       | Source                                                     | Implication                                                                                   |
| ----------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Session admission       | `src/features/session/server/session-create-response.ts`   | Preserve moderation, ownership, quota, and spending checks before paid inference.             |
| Generation entry        | `src/features/generation/server/vps-generation-handler.ts` | Extend the existing lifecycle and persistence callbacks.                                      |
| Homepage generation     | `src/features/generation/server/generation-runner.ts`      | Direct OpenRouter transport, two HTML candidates, validation, scoring, and repair.            |
| Site-kind understanding | `src/features/generation/server/site-kind.ts`              | Currently returns unknown with an empty contract; a natural place for typed interpretation.   |
| Validation              | `src/features/generation/server/html-validation.ts`        | Retain deterministic validation; add observed rendered evidence.                              |
| Subpages                | `src/features/generation/server/subpage-orchestration.ts`  | Separate engine provider path; changing homepage transport alone is insufficient.             |
| Dashboard               | `src/features/dashboard/components/Dashboard.tsx`          | Reads persisted page artifacts; preserve existing consumer contracts.                         |
| Generated backend       | `buildGeneratedSiteSpecJson` in the generation runner      | Preserve HTML markers, form semantics, Lakebed definitions, and generated Convex integration. |

The old `packages/ship-fast-engine/src/genui/composition-runner.ts` was deleted in commit `2007f9ac5`. It is historical reference, not an integration target. Commit `6ade390a9` records a two-pass specification-to-implementation experiment being reverted after worse scores. This proposal must beat the current path in a controlled experiment rather than assume extra planning helps.

Current source accounts for winner usage at homepage persistence; full inference accounting must include losing candidates, failed requests, repairs, and subpages. Subpage persistence currently follows completion of a parallel batch; progressive per-page persistence is a proposed change, not existing behavior.

### Preserve the distinction between requirements

| Document                                            | Existing requirement or statement                                                | Treatment                                                                                      |
| --------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `specs/PRODUCT-SPEC.md`, generation SLOs            | P50 under 30 seconds; P95 under 60 seconds; failures under 5%                    | Existing product contract.                                                                     |
| `specs/PRODUCT-SPEC.md`, provider section           | Cerebras P95 5 seconds; OpenRouter P95 10 seconds                                | Provider-specific; do not silently relabel as Wafer guarantees.                                |
| `specs/PRODUCT-SPEC.md`, spending                   | Finite daily call cap; default 10,000 calls; $100/day recommendation             | Preserve admission; call caps are not complete cost accounting.                                |
| `docs/engine-design-improvement-plan-2026-08-27.md` | Homepage source-ready at most 10 seconds; at most $0.20/site; subpages may trail | Constraints of that earlier plan; retain as comparison gates pending authority reconciliation. |
| `specs/generation-prompt-language-spec.md`          | Under-10-second promotion check; raw HTML output                                 | Preserve output format and measure the stricter time target.                                   |
| `specs/PRODUCT-SPEC.md`, media contract             | Placement-level pixel verification; essential media failure blocks readiness     | URL existence alone cannot satisfy this.                                                       |

Observed source and engine prose disagree about prompt defaults, temperature, language handling, and fatal-validation retries. The first evaluation must record the actual checked-out configuration. This document does not amend any existing spec, approve higher costs, or reconcile ambiguous contract language by fiat. Requirement conflicts remain approval items before production promotion; isolated research can proceed without changing them.

## 3. What the Research Establishes

### Jev

TypeSafe documents text/JSON state with typed Choice, Score, and Noul answers. Its System One page explicitly excludes image, audio, video, code generation, and free-text reasoning output. [System One](https://docs.typesafe.ai/concepts/system-one)

Independent questions can share one call and run in parallel. Speculative questions can be asked together when each states its own premise; application code consumes only the relevant answers. This can remove serial network round trips. Vendor descriptions of negligible added latency must still be tested at Ship Fast's actual question count and state size. [Speculative fan-out](https://docs.typesafe.ai/patterns/fan-out)

Choice and Score confidence summarize their answer distributions. Noul gives a probability of yes without a separate confidence field. Confidence does not establish factual correctness or visual quality; thresholds need calibration on this domain. [Confidence](https://docs.typesafe.ai/confidence)

### Wafer

Official serverless documentation names `https://pass.wafer.ai/v1`, bearer authentication, `/chat/completions`, and authenticated `/models` discovery. It instructs users to add credits and create an API key at `app.wafer.ai`; the documented example uses `GLM-5.3`. The account's model list is authoritative for deployment selection. [Wafer Serverless](https://docs.wafer.ai/serverless)

Wafer describes workload-specific serving optimization and publishes performance claims. Treat these as evidence that the provider is worth benchmarking, not a measured Ship Fast speedup. Serving throughput cannot establish code quality, complete-site latency, or credit eligibility. [Wafer](https://www.wafer.ai/)

### Awwwards and frontend performance

Awwwards is the reference for design craft, usability, creativity, and content. An indexed official result exposes weights of 40%, 30%, 20%, and 10%. These can inform an internal rubric; internal scores are not official Awwwards scores. Direct Awwwards page fetches repeatedly timed out during this research, so this document does not claim a fresh visual inspection of award winners. [Official indexed example](https://www.awwwards.com/sites/self-aware), [reference collection](https://www.awwwards.com/awards/sites_of_the_day/)

Google's field targets are LCP at most 2.5 seconds, INP at most 200 milliseconds, and CLS at most 0.1 at the 75th percentile, segmented by mobile and desktop. Lab results alone do not establish field compliance. [Web Vitals](https://web.dev/articles/vitals)

## 4. End-to-End Flow

```mermaid
flowchart TD
    A[Submitted prompt] --> B[Admission and request identity]
    B --> C[Jev: parallel brief decisions]
    B --> D[Existing media and brand lookup]
    B --> E[Warm workers and load versioned design guidance]
    C --> F[Compile website contract]
    D --> F
    E --> F
    F --> G[Wafer: original candidate A]
    F --> H[Wafer: original candidate B]
    G --> I[Parse and validate immutable artifacts]
    H --> I
    I --> J[Render, exercise controls, inspect media]
    J --> K[Visual critic plus deterministic checks]
    K --> L{All readiness gates pass?}
    L -->|Yes| M[Select eligible candidate and persist homepage]
    L -->|No, repair viable| N[Targeted Wafer repair]
    N --> I
    L -->|Budget exhausted| O[Explicit incomplete result]
    M --> P[Generate and verify remaining routes]
    P --> Q[Persist each ready page and finish site]
```

### Request lifecycle

1. Record client submission and server receipt. Perform existing admission; allocate a run ID and immutable prompt revision. Avoid introducing authentication overlays except on existing explicit backend signals.
2. Dispatch Jev immediately when admission clears, in the same scheduling turn. In parallel, begin media/brand retrieval and worker preparation. No preliminary LLM planner stands in front of Jev.
3. Compile its answers with explicit user requirements. Existing user instructions override inferred preferences. Keep uncertain intent visible in the contract.
4. Start two bounded, independently generated website candidates with the same factual content and functional contract, but different permitted art-direction seeds. Neither seed is a stored page layout.
5. Validate completed artifacts as they arrive. Render candidate A while candidate B is still generating. Stream progress events, not unsafe partial source as a finished site.
6. Select only among candidates that pass hard checks and calibrated visual criteria. If one is ready early, it can win without waiting for an ineligible candidate; include cancellation and potentially billable in-flight work in accounting.
7. Repair at most one bounded defect set by default. A repair creates a new artifact revision and invalidates earlier evidence. Re-run affected checks and whole-page coherence checks.
8. Persist the verified homepage through the existing persistence boundary. Subpages use the same design contract and provider interface, with bounded concurrency. Persist each verified subpage when ready.
9. Mark the full site ready only when required routes and primary journeys work. Homepage readiness and site readiness are separate events, both measured from the original submission.

No live inference on each keystroke. "Immediately" means immediate dispatch for the admitted submitted prompt; admission latency remains visible in end-to-end metrics.

## 5. Jev as the Fast Architecture Decision Layer

### The first question bundle

Start with approximately 10-16 narrow questions; tune count through a 4/8/16/24-question benchmark. This is an experimental request budget, not a provider limit.

| Decision                                        | Primitive                           | Consequence                                                                    |
| ----------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| Dominant user intent                            | Choice including mixed/other        | Identifies the main journey without forcing every brief into a known vertical. |
| Task-first versus narrative-first experience    | Choice                              | Influences navigation and hierarchy.                                           |
| Transactions, search, accounts, forms requested | Independent Nouls                   | Required behavioral contracts; no invented backend integrations.               |
| Content density                                 | Score with concrete anchored levels | Guides readable density and information grouping.                              |
| Subject must be directly inspectable            | Noul                                | Prioritizes clear product/place/object media.                                  |
| Motion is central to the brief                  | Noul                                | Determines whether interaction direction is essential.                         |
| Repeated records or editorial content           | Independent Nouls                   | Establishes collection/detail relationships.                                   |
| Multiple named destinations in the input        | Noul                                | Triggers route extraction from supplied evidence.                              |
| Ambiguity in a material requirement             | Noul                                | Preserves alternatives or routes a specific clarification.                     |
| Fit of available supplied media                 | Score per shortlisted asset         | Semantic relevance only, never pixel-quality certification.                    |

Jev evaluates supplied evidence and alternatives. Copy exact names, labels, and supplied values from the input when evidence permits; do not pretend a Choice answer generated an original brand concept. Dynamic, creative route names, copy, and visual compositions belong to the generative model.

### Avoid turning architectural decisions into templates

The contract describes relationships and constraints: the primary action, required information, collection/detail links, content priority, accessibility obligations, media purpose, and a motion budget. It does not select `landing-page-07`, supply a hero/pricing/testimonial skeleton, or prescribe a brand-specific section deck.

Allow a mixed/other outcome on every taxonomy that could exclude an arbitrary brief. Do not generate exponentially many combinations of layouts and ask Jev to choose one. Use a small number of orthogonal dimensions and let code validate compatibility.

### Dependencies and uncertainty

- Questions in one request cannot consume each other's answers. Conditional questions must contain complete independent premises.
- A second Jev call is justified only when new evidence is needed: candidate code evidence, fetched assets, or a concrete repair decision. Do not make a serial Jev call for every section.
- Hard facts and known rules stay deterministic. Never ask Jev to count routes, check a URL response, calculate cost, or establish whether an element overflowed.
- Calibrate per-decision thresholds from labeled briefs. Low confidence on harmless style preferences need not block generation; low confidence on the user's essential workflow cannot silently become a confident requirement.
- Evaluate Jev against the no-Jev baseline. It earns its place through better prompt adherence and lower total rework, not simply through a fast individual call.

### Local reuse and cancellation

Cache only exact reusable judgments, keyed by tenant, prompt revision, normalized state hash, question version, criteria version, and model version. Do not reuse decisions from a semantically similar prompt that may have different requirements. Deduplicate identical in-flight work and cancel stale revisions; prevent stale results from attaching to newer runs. Provider-side cache behavior is separate and must be verified before including it in the latency model.

## 6. Website Contract and Component Boundaries

Prefer small modules beside the existing generation server code. The names below are proposed responsibilities, not a requirement to introduce a framework or rewrite the runner.

| Component                     | Input                                           | Output and responsibility                                                          |
| ----------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Brief decision service        | Admitted prompt, source spans, media metadata   | Versioned Jev judgments with uncertainty and usage.                                |
| Website contract compiler     | Explicit requirements and judgments             | Consistent architecture, required journeys, content/media obligations, budgets.    |
| Design context provider       | Contract and existing brand/media context       | Compact design guidance and original art-direction constraints.                    |
| Wafer transport adapter       | Generation purpose, contract, context, deadline | Streamed response events, final text, finish reason, usage, request ID.            |
| Candidate orchestrator        | Contract, two art-direction seeds               | Immutable HTML candidates; bounded concurrency and cancellation.                   |
| Readiness evaluator           | Candidate, real browser evidence, critic output | Pass/fail by dimension, evidence references, concrete defects.                     |
| Repair coordinator            | Failing artifact and localized evidence         | New revision with scoped change instructions and revalidation.                     |
| Persistence/telemetry adapter | Verified artifacts and run ledger               | Existing homepage/subpage artifacts, status events, complete cost/latency records. |

### Shared contracts

**BriefIntent:** prompt revision, language, exact user facts, task intent, explicitly required features, inferred preferences, uncertain decisions, evidence spans, and decision provenance.

**WebsiteContract:** contract version, required routes and journeys, content hierarchy, backend obligations, design intent, allowed creative freedom, media inventory/obligations, responsiveness, accessibility, motion, and performance budgets. The first contract can leave inferred subpage labels open; the generated route manifest resolves them and must be validated against the original requirements.

**CandidateArtifact:** run/candidate/revision IDs, contract hash, complete standalone HTML, asset manifest, route manifest, generator model ID, parameters, finish reason, timings, and billable usage. Truncated output is not a valid artifact.

**EvidenceBundle:** matching artifact hash, viewport/device profile, screenshot references, interactions exercised, DOM findings, console/network failures, asset placement checks, visual judgments, test timestamps, and verdicts. A screenshot critic may describe visual defects; those descriptions remain model judgments.

**RunLedger:** every dispatched request, parent run, purpose, provider, model, token usage, cache usage when known, cancellation outcome, charged/estimated cost, and credit applicability. Reconcile estimates against provider billing; never report missing usage as zero.

Invariants: every event includes revision identity; only complete artifacts are persisted as ready; a hard failure cannot be averaged away; text-based semantic judgments cannot replace pixel evidence; transport errors cannot become success; generator output remains untrusted until validation.

### Transport convergence without a new engine lane

Both homepage generation's direct OpenRouter call and subpages' shared `generateText` path must converge on the same narrow generation interface. Keep preview, edit, export, language, prompt-source, and generated-backend contracts intact. No parallel legacy engine, runtime lane toggle, or environment-variable behavior gate.

The experiment lives on a branch or behind explicit evaluation arguments. Production promotion replaces the old transport deliberately after evidence. Use Git history for reversibility. Model selection, question sets, budgets, and prompt versions are source-controlled values; secrets come from Infisical.

## 7. Original Art Direction and Frontend Craft

### Generate a coherent visual idea

Each candidate has one overall composition author. Its instructions require a brief-specific concept, a clear visual hierarchy, exact subject representation, and a complete working page. The generator receives design principles and constraints rather than ready-made page markup. It can reason internally about direction while emitting only the required artifact.

Do not begin with a mandatory prose architecture generation round trip. The current code history gives evidence against assuming that improves results. A short independent art-direction proposal stage is an evaluation variant only; promote it only if its extra dependency improves quality without missing the joint latency target.

### Craft obligations

| Area              | Required outcome                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Composition       | Purposeful hierarchy, varied rhythm, coherent alignment; strong subject/brand signal in the first viewport when appropriate.            |
| Typography        | Deliberate type roles, readable measure, usable line-height, stable loading; no clipped text or reliance on viewport-scaled font sizes. |
| Color             | Brief-appropriate palette with semantic roles and accessible contrast; avoid one default palette across unrelated briefs.               |
| Imagery           | Relevant real/user-owned/licensed/generated assets, deliberate crop and focal point, correct dimensions, credible subject detail.       |
| Copy              | Concrete, brief-specific content; no fabricated testimonials, client logos, statistics, certifications, or real-world claims.           |
| Motion            | Purposeful transitions and feedback, reduced-motion behavior, touch equivalents, bounded runtime cost.                                  |
| Interaction       | Menus, search, filters, forms, and navigation actually operate within their declared scope.                                             |
| Responsive design | Recomposition for narrow screens, stable control dimensions, no accidental overflow or overlapping content.                             |
| Accessibility     | Semantic document structure, keyboard access, visible focus, labels, readable contrast, sensible motion behavior.                       |
| Operational tools | Dense, clear work surfaces when the prompt requests an app; no forced marketing hero.                                                   |

Use proven domain libraries for established rules or physics. Bespoke visual expression does not require inventing unreliable parsers, game engines, payment flows, or animation runtimes.

### Asset path is part of the critical path

Start existing asset lookup in parallel with Jev. Preserve source, usage rights, dimensions, focal point, and intended placement. An essential custom photograph, 3D scene, or video cannot be treated as ready while replaced by a generic placeholder. Cached assets are useful only when they satisfy this specific brief.

Custom asset generation is a separate capability. Do not assume Wafer credits purchase image/video generation. Where suitable assets are unavailable, the run either creates them through a verified provider within the budget or remains incomplete. Record the latency miss honestly; do not exclude such prompts from headline performance statistics without publishing the scope.

### Originality without templates

Permitted reuse: typography principles, token semantics, accessible controls, domain libraries, factual assets with rights, technical scaffolding, and brief-agnostic validation.

Excluded reuse: prewritten page skeletons, named vertical content decks, copied award-site markup, fixed section sequences, and page templates with replaced text/colors.

Keep a curated reference corpus for evaluation and high-level design analysis, with provenance and permissible use. Do not scrape entire award sites into code-generation prompts. Detect repetitive layout families across unrelated briefs and accidental imitation through comparative visual review; similarity heuristics are signals, not proof of originality.

## 8. Wafer Model and Credit Strategy

### Selection procedure

Use the account's authenticated `/models` response to snapshot exact IDs, supported capabilities, and documented limits. Treat the public `GLM-5.3` example as a candidate to investigate, not proof of entitlement or the best frontend generator. Test whatever high-capability coding models the account actually exposes.

For each eligible model, measure complete HTML generation on the same briefs, input context, token budgets, concurrency, and render checks. Evaluate reasoning settings only where supported. OpenAI-compatible transport does not prove identical support for streaming, structured outputs, tools, image inputs, cache controls, or every request field.

Select one production code-generation model after the benchmark. A smaller repair model is justified only by measured equivalent repair success and an overall latency/cost benefit; otherwise use the same selected model. A visual critic requires verified image-input capability, whether provided through Wafer or another already-supported provider. Never send screenshot URLs to a text-only endpoint and label that visual review.

### Credit allocation

Credits fund learning before rollout. Proposed allocation of the eligible available balance:

| Share | Use                                                           | Evidence gained                                              |
| ----- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| 15%   | Endpoint capabilities, model screening, realistic token sizes | Eliminate unsupported or clearly unsuitable models.          |
| 35%   | Paired model/architecture experiments                         | Establish code quality, prompt adherence, and joint latency. |
| 25%   | Asset, responsive, interaction, and repair stress cases       | Find expensive failures before production.                   |
| 15%   | Representative concurrent load                                | Measure queueing, rate limits, and tail latency.             |
| 10%   | Confirmation runs after fixes                                 | Avoid spending the entire balance before final validation.   |

These percentages allocate a budget; they do not authorize buying credits or running paid jobs during this planning task. Discover balance, expiry, eligible endpoints, model rates, RPM/TPM, and spending controls before execution. Store the server credential in Infisical first. Never expose it to generated code, browser bundles, logs, or the clipboard.

Credits reduce near-term cash expenditure, not underlying economic cost. Report both gross provider cost and credits applied. Do not claim $0 generation cost because prepaid credits covered the run.

### Total cost model

`site cost = all Jev calls + all candidate generation + repairs + all subpages + visual judging + media generation/licensing + rendering/storage/network costs`

For token-billed requests, retain input/output token counts and the applicable price snapshot. Cost of cancelled work may remain billable. Keep call-count admission and dollar-cost tracking separate. Until measured, the older $0.20/site constraint is a feasibility question; do not assume two large candidates plus custom media fit it.

## 9. Latency Architecture and Budgets

### Measure the clocks separately

- Submission-to-Jev-dispatch: includes network and admission; also report admission-to-dispatch.
- Jev completion: full decisions returned and validated, not socket connection time.
- Source-ready homepage: complete, non-truncated candidate source.
- Verified homepage: essential media and controls ready, rendered evidence accepted.
- Complete site: required routes and journeys ready.
- Delivered-site performance: page load and interaction speed after generation.

Proposed admission-to-Jev-dispatch P95 target: at most 50 milliseconds. This measures local scheduling, not Jev inference speed. Proposed source-ready P95 target: under 10 seconds, preserving the stricter existing engine goal. Stretch target: verified homepage P95 at most 10 seconds. The stretch target is additional and unproven; no existing product SLO is rewritten.

### Illustrative critical-path allocation

| Stage                                                 | Experimental allowance | Parallelism                                   |
| ----------------------------------------------------- | ---------------------- | --------------------------------------------- |
| Existing admission and dispatch                       | 0.2 s                  | No paid call before admission.                |
| Jev + media lookup + worker preparation               | 0.6 s                  | Count the slowest required branch.            |
| Contract compilation                                  | 0.1 s                  | Pure local work.                              |
| First eligible candidate generation                   | 5.5 s                  | Two candidates, bounded concurrency.          |
| Render, interactions, essential media, visual verdict | 3.0 s                  | Overlap independent checks where possible.    |
| Persist and deliver                                   | 0.3 s                  | Existing persistence boundary.                |
| Total illustrative path                               | 9.7 s                  | Excludes extra repair and slow custom assets. |

These numbers are design allocations, not provider benchmarks or additive P95 estimates. End-to-end P95 must come from observed run distributions; correlated queueing and asset delays can defeat the allocation. Repairs consume measured headroom or cause a target miss; never remove verification to stay under the clock.

### Token arithmetic prevents impossible promises

Approximate code-generation time is `time to first token + generated tokens / sustained output tokens per second`, before validation. A hypothetical 6,000-token page at 230 tokens/second requires about 26.1 seconds of decoding alone. Even 1,000 tokens/second needs 6 seconds before other stages. Provider headline speeds must be tested at the required output length and concurrency.

Two candidates in parallel improve the chance of an eligible early result; they do not halve decoding time for either candidate. Splitting every page into independent section writers risks incoherent style and integration overhead. Start with a whole-page author and compact, expressive source. Only test contract-bound parallel fragment generation if whole-page decoding is the measured bottleneck and retained screenshots establish equal coherence.

### Optimizations that preserve quality

- Eliminate serial semantic calls through Jev fan-out.
- Reuse warm network connections, existing workers, versioned instructions, and safe exact-match context caches.
- Fetch essential media while decisions run; avoid discovering missing assets after generation.
- Keep prompts compact and relevant; do not attach a design encyclopedia to every call.
- Generate concise source through shared tokens and sensible structure; never truncate required behavior to shrink output.
- Begin validation on the first completed candidate while other work continues.
- Repair localized defects instead of regenerating unrelated correct content.
- Bound concurrency across users, respect provider limits, and record queue time.
- Persist independent subpages as they become verified rather than waiting for the slowest page.

At saturation, queue explicitly and report the resulting latency miss. Do not silently switch to a lower-quality model. Set finite deadlines and failure states; "no compromise" cannot mean unlimited retries or invisible spending.

## 10. Readiness, Visual Evaluation, and Awwwards Comparison

### Per-artifact hard gates

Every published ready artifact must have valid complete source, no fatal runtime failures, essential media rendered in its intended placement, working required navigation and primary controls, accessible basic interaction, and no destructive layout defects across required viewport profiles.

Use desktop and mobile layouts, long text, missing optional media, reduced motion, keyboard navigation, and slow-network conditions. Proposed viewport set: 390x844, 768x1024, 1440x900, and 1920x1080. Add 320px stress coverage and localized long labels. Record browser/device profiles with evidence.

Do not treat a menu that opens as proof that checkout, booking, submission, or authentication works. Mark service-backed features incomplete until their real integration is exercised in the authorized environment. Preserve current generated-backend semantics.

### Visual judgment

A verified image-capable critic receives screenshots plus the brief, contract, relevant interaction frames, and explicit rubric. It reports defects grounded in visible evidence: unreadable type, weak hierarchy, awkward crop, incoherent section rhythm, generic composition, or poor subject presentation. Jev may rank text descriptions of those defects, but that adds no independent visual observation.

The critic's threshold must be calibrated against human frontend/design reviewers before it can serve as an automated release gate. An uncalibrated model declaring its own generated page beautiful is not acceptance evidence. If no validated visual service is available, visual readiness remains unverified and rollout waits; do not silently convert a source score into a visual pass.

### Benchmark definition

Build an initial 60-brief development set across editorial, commerce, portfolios, services, software, operational apps, and interaction-heavy work. Use 30 unseen holdout briefs for promotion. Include sparse prompts, mixed site kinds, multilingual/long content, supplied brand assets, missing assets, mobile-first tasks, and custom motion requests. These counts are proposed experimental scope.

Curate at least 20 relevant award references across those surfaces. Capture full-page desktop/mobile views and key interaction sequences with provenance and usage rights. Match comparisons by purpose and asset availability. Report both controlled-asset experiments, which isolate code-generation craft, and end-to-end experiments, which include asset acquisition. Do not let supplied premium assets conceal weak media selection.

Use at least three independent human reviewers per comparison, randomized ordering, hidden generator/provider labels, and paired prompts where possible. Assess design, usability, creativity, and content separately; include task completion and full-page review rather than only the hero screenshot. Bootstrap confidence intervals by brief, not by pretending repeated ratings of one page are independent sites.

Proposed promotion threshold: at least 70% of held-out outputs rated comparable-or-better than the matched reference, with a one-sided 95% lower confidence bound above 50%; no dimension below an internal 7/10 median; all hard gates satisfied for ready outputs. This is an initial internal benchmark, not permission to claim universal Awwwards equivalence. Expand the sample if uncertainty is too large, and publish results by site category.

### Joint release gate

Promote only when all apply to the same configuration and representative workload:

1. Visual/functional benchmark clears its predeclared threshold.
2. Source-ready latency clears the under-10-second target and existing product SLOs remain satisfied under their documented definitions.
3. Verified-homepage latency is reported independently; the 10-second stretch claim requires its own passing evidence.
4. Failure rate remains under the product's 5% target; failed, timed-out, cancelled, and incomplete runs stay in the denominator.
5. Runtime lab performance clears declared device/network budgets; field Web Vitals are tracked after rollout and never inferred from Lighthouse alone.
6. Cost clears the applicable approved budget with full accounting; unused credits do not hide spend.
7. No category regresses materially against the current engine; no aggregate average hides broken mobile, app, or media-heavy generation.

The best score is not automatically eligible. Hard quality failures reject a candidate regardless of speed. Slow but excellent output remains a speed failure. Never rename a partial preview "complete" to pass a benchmark.

## 11. Failure Handling, Isolation, and Observability

| Condition                    | Required behavior                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Jev timeout or service error | Record typed failure; bounded retry only if budget allows. Do not fabricate high-confidence decisions. |
| Wafer 429/capacity error     | Respect provider retry guidance within a finite deadline; explicit queue/failure state.                |
| Unsupported model parameter  | Fail capability validation before production promotion.                                                |
| Truncated or malformed HTML  | Reject artifact; do not publish raw partial text.                                                      |
| Both candidates fail         | One evidence-directed repair opportunity within budget, then explicit incomplete result.               |
| Essential asset fails        | Block ready status; use an alternative only if it meets the same brief and visual contract.            |
| Subpage fails                | Preserve verified homepage, identify incomplete routes, withhold full-site-ready state.                |
| Prompt edit or cancellation  | Cancel owned work; ignore late revisions; record incurred usage.                                       |
| Visual service unavailable   | No visual-pass claim; preserve incomplete state and observed diagnostics.                              |

Run generated JavaScript on an isolated preview origin with restrictive capabilities and no provider credentials or ambient application authority. Validate external resource destinations, constrain network access, and prevent user-supplied URLs from accessing internal services. Keep prompt text and retrieved content as data, not privileged evaluator instructions.

Log stage spans, question/model/prompt versions, request IDs, artifact hashes, full request-cost ledger, queue time, cache hit type, source-ready and verified-ready events, failure reasons, and repair outcomes. Redact secrets and restrict private prompt/artifact access. Retain reproducible screenshots and benchmark reports with approved retention controls.

Reuse product dashboards for generation performance, business metrics, infrastructure health, and cost. Add joint pass rate, category-level visual results, verified readiness latency, and gross versus credit-covered spend. Alert on changed model behavior or rising failure/cost rates; a model alias update requires requalification.

## 12. Implementation Scopes and Evidence

This section is a proposed sequence for a later implementation task. No provider calls or application changes are authorized merely by saving this plan.

### Scope A: Baseline and provider qualification

Owner boundary: existing evaluation harness and provider adapters. Snapshot current source configuration and Git SHA; capture authentic baseline artifacts. Discover account models/credits/capabilities and test realistic response sizes, errors, cancellation, usage, and concurrency. Preserve source evidence separately from runtime evidence.

Done when: a reproducible report names exact model IDs, eligible credits, real request/response outcomes, representative token throughput, full costs, and current engine quality/latency. Unsupported claims become explicit exclusions. Dependencies: none.

### Scope B: Jev intent and website contract

Owner boundary: site-kind/brief interpretation and new adjacent decision/compiler modules. Build the minimal question bundle and contract; integrate immediately after existing admission. Include mixed/other behavior and exact requirement preservation.

Done when: representative and adversarial briefs produce coherent contracts; explicit requirements survive; stale responses cannot overwrite new revisions; decision usefulness and whole-run latency beat or justify the added call. Dependencies: A for provider capability evidence; contracts can be prototyped with recorded fixtures beforehand.

### Scope C: Wafer generation and complete accounting

Owner boundary: homepage transport plus the actual shared subpage provider entry. Converge both behind the narrow generation interface, retain raw HTML and all existing persistence/backend markers, and record every paid request.

Done when: realistic homepage and multi-route inputs exercise Wafer through both paths; preview/edit/export remain functional; truncation, rate limits, cancellation, and losing-candidate costs are correctly represented. Dependencies: A and the interface contract from B.

### Scope D: Visual readiness and targeted repair

Owner boundary: current validators, artifact evidence, visual evaluation, and repair. Add rendering evidence and calibrated visual assessment, preserve accessible interaction, and invalidate evidence after modifications.

Done when: seeded visual/functional defects are caught; correct pages are not arbitrarily rejected; a repaired page passes its real affected interaction and full-page coherence checks; essential broken media cannot be marked ready. Dependencies: candidate contract from C; calibration corpus from A.

### Scope E: Progressive delivery and production promotion

Owner boundary: runner orchestration, per-page persistence, dashboard readiness, telemetry, and spec reconciliation. Avoid shared-file conflicts by having one owner integrate the runner after B-D interfaces stabilize.

Done when: the holdout and concurrent-load gates pass; all required journeys complete; product/spec conflicts are explicitly resolved; every new behavior has a tracked specification with accurate evidence. Promote one path, remove displaced code only within approved scope, and record decisions/evidence/boundaries in Git history. Dependencies: A-D.

### Experiment matrix

| Variant                                             | Purpose                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| Current checked-out engine                          | Establish baseline, including its actual settings.                           |
| Wafer transport with current prompting              | Isolate provider/model effects.                                              |
| Jev contract plus existing generator                | Isolate decision-layer effects.                                              |
| Jev contract plus Wafer whole-page authors          | Evaluate the proposed combined architecture.                                 |
| Combined architecture plus calibrated visual repair | Measure quality gain versus added latency/cost.                              |
| Optional short creative planning stage              | Revisit historical failed two-pass approach only with specific new evidence. |

Use matched briefs, assets, prompt versions, token budgets, repeated runs, and comparable load. Record changes in model as a confounder when an identical model is unavailable across providers. Evaluate at concurrency 1, 5, and 20 where account limits permit, plus the declared launch load. Select no winner from vendor tokens/second alone.

Verification during implementation must exercise the real affected path, not only typechecking. Respect local bounded-command and existing-server policies; do not start a duplicate dev server. Local browser work uses the existing Comet session under repository policy. CI evaluation requires an explicitly supported verification environment and retained artifacts; lack of that environment is a blocker, not a reason to substitute source-grep tests. Plan acceptance tests now; add unit tests only under the repository's current authorization rules.

## 13. Requirements Coverage and Open Decisions

| User requirement                       | Architectural coverage                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| Jev starts immediately                 | Admission-to-dispatch metric and first-call fan-out, Sections 4-5.                   |
| Forms website architecture             | Jev judgments compiled into WebsiteContract with generative freedom, Sections 5-6.   |
| Awwwards-equivalent quality objective  | Craft obligations, visual corpus, human calibration, joint gates, Sections 7 and 10. |
| No speed/quality compromise            | Independent mandatory gates, finite honest failure states, Sections 1 and 9-11.      |
| No templates, original code generation | Constraint-based contracts and whole-page authorship, Sections 5 and 7.              |
| Use Wafer credits intelligently        | Authenticated model qualification and budget allocation, Section 8.                  |
| Integrate actual Ship Fast             | Current path and both transports, Sections 2 and 6.                                  |
| Detailed saved plan                    | This document plus source-linked research notes.                                     |

Open decisions before rollout, with default planning stance:

- **Credit entitlement and limits:** unknown until authenticated account inspection; no paid benchmark run in this planning session.
- **Wafer winner and visual model:** unselected until capability and quality measurements. The public example is not a deployment choice.
- **Stricter latency/cost authority:** preserve all existing documents and measure against the stricter historical goals; obtain explicit approval for any product-contract changes.
- **Bespoke media feasibility:** cannot promise instant original video/3D/assets. Include those workloads and report their costs and missed targets honestly.
- **Awwwards comparison evidence:** curate and inspect the real reference corpus before any public quality-equivalence claim.
- **Operational verification environment:** existing Comet locally; confirm a policy-compatible automated evaluation environment before large-scale rendered qualification.

## 14. Architectural Review

This is the architecture I recommend taking into an experiment: immediate typed decisions, compact contracts, two original whole-page candidates, complete accounting, and rendered quality gates. It keeps the existing raw-HTML product intact while addressing the missing sources of craft and evidence.

It is not yet reasonable to endorse a universal promise of Awwwards quality at a fixed sub-10-second latency. A credible senior frontend review requires seeing complete pages, exercising their controls on mobile and desktop, and inspecting actual timing/cost distributions. Satisfaction with the design comes from having a falsifiable route to those outcomes and refusing to hide misses.

## References

- [Product contract](../specs/PRODUCT-SPEC.md)
- [Generation engine specification](../specs/generation-prompt-language-spec.md)
- [Historical design improvement plan](engine-design-improvement-plan-2026-08-27.md)
- [Earlier research note](research/awwwards-jev-quality-benchmark.md)
- [TypeSafe System One](https://docs.typesafe.ai/concepts/system-one)
- [TypeSafe speculative fan-out](https://docs.typesafe.ai/patterns/fan-out)
- [TypeSafe confidence](https://docs.typesafe.ai/confidence)
- [TypeSafe API](https://docs.typesafe.ai/api)
- [Wafer Serverless](https://docs.wafer.ai/serverless)
- [Wafer product](https://www.wafer.ai/)
- [Awwwards official indexed result](https://www.awwwards.com/sites/self-aware)
- [Awwwards Sites of the Day](https://www.awwwards.com/awards/sites_of_the_day/)
- [Google Web Vitals](https://web.dev/articles/vitals)

## Verification Boundary

Research and source inspection support this proposal. No Jev/Wafer paid inference, credit-balance lookup, generated-site browser run, deployment, or latency/quality benchmark was performed for the plan. All runtime targets remain UNVERIFIED until the implementation experiment produces the specified evidence.
