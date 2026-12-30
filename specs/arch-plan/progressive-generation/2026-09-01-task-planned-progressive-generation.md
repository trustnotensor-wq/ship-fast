# Architecture Plan: Task-Planned Progressive Multipage Generation

Status: approved

## Goal

Replace hardcoded subpage inference with one language-aware task plan that runs concurrently with homepage generation, then fans out all homepage-styled page tasks in parallel, all backend tasks in parallel after the page barrier, and accurate per-task/stage/final telemetry while restoring reliable brand/logo handling.

## Context

The live raw-HTML engine publishes the homepage early and later fans out subpages, but `planSubpages()` is an English keyword map capped at three routes. Backend work is not planned: it is synchronously extracted from homepage HTML before the homepage is published. The session is marked complete before page work finishes, so task status, elapsed time, price, export, and deployment can describe an incomplete result. A separate regression unconditionally injects a malformed fallback SVG logo even when no brand logo was selected.

The requested architecture preserves the speed advantage: planning and homepage generation start together; homepage visibility never waits for planning, pages, or backend work.

### References

- Goal spec: `specs/PRODUCT-SPEC.md`, Multipage Generation
- Historical planner: `the ship-faster repo (sibling checkout)/src/genui/orchestrator.ts` and commit `248110d291e12c5249297e5321534e66c85e2000`
- Logo regression: commit `7726b15eaff9610c3b62ab3412388c1b11857bd5`; last-known-good behavior `7726b15e^`
- Current orchestration: `src/features/generation/server/generation-runner.ts`
- Current page worker: `src/features/generation/server/subpage-orchestration.ts`
- Current persistence: `convex/lib/session/session_generation_state_helpers.ts`, `convex/lib/session/session_task_helpers.ts`, `convex/sessions.ts`
- Current brand transforms: shared HTML-shell logo utilities and preview listener scripts

### Constraints

- Homepage generation and full task planning start in the same scheduler turn.
- Homepage is persisted and becomes viewable as soon as it is ready.
- Page routes/tasks are semantic planner output; no route vocabulary, default About/Contact synthesis, or silent page cap.
- Every planned page starts concurrently after both plan and homepage are ready.
- Every page prompt receives the final repaired homepage HTML/style/brand contract.
- Every backend task is planned at the beginning, starts concurrently only after all page tasks are terminal, and never receives homepage HTML.
- Planner, homepage, pages, and backend use one request-local language contract.
- No behavior flags or model-selection environment variables; model choices are source constants.
- Existing unrelated worktree changes are preserved.

### Assumptions

- **ASM-001**: Homepage availability and full-run completion are distinct states — _Why_: the homepage must remain fast while task telemetry and deployment remain truthful — Confidence: HIGH
- **ASM-002**: Page failures are recorded but do not hide the homepage or prevent the backend barrier from resolving — _Why_: current multipage behavior is best-effort and the user explicitly prioritizes early homepage availability — Confidence: HIGH
- **ASM-003**: Backend workers can operate from the brief, shared application contract, and their task specifications without visual HTML — _Why_: backend behavior has no styling dependency — Confidence: HIGH
- **ASM-004**: `openai/gpt-oss-120b` is a candidate planner/page/backend worker through the existing provider adapter, subject to a retained-output quality probe before promotion — _Why_: it is inexpensive and supports structured output, but repository evidence does not yet prove non-inferior visual/style transfer — Confidence: MEDIUM

### Open Questions

- None. The user approved GPT-OSS 120B for planner, pages, and backend, with retained Jira Jr. evidence required before staging promotion.

---

## Components

### Generation Task Planner (`src/features/generation/server/generation-task-planner.ts`)

**Responsibility:** Produce one structured, language-aware plan of page and backend tasks from the complete brief without hardcoded route names.

**Boundaries:**

- Exposes: `GenerationTaskPlan` containing language, shared application contract, page tasks, and backend tasks.
- Depends on: existing provider adapter, structured-output validation, original brief, request language.

**Key decisions:**

- Planner output is authoritative; invalid/truncated output fails the background build explicitly rather than synthesizing routes.
- A homepage task descriptor is deterministic and does not wait for the planner.

### Progressive Generation Coordinator (`src/features/generation/server/generation-runner.ts` plus a focused orchestration module)

**Responsibility:** Enforce the dependency graph, publish the homepage checkpoint early, fan page/backend workers out at their barriers, and finalize once.

**Boundaries:**

- Exposes: one runner result plus progressive persistence events.
- Depends on: planner, homepage generator, page worker, backend worker, persistence adapter, telemetry aggregator.

**Key decisions:**

- Start `planPromise` and `homepagePromise` immediately without awaiting either.
- Attach homepage checkpoint persistence directly to `homepagePromise`.
- Page fan-out is one `Promise.allSettled`; backend fan-out is a second `Promise.allSettled` after the page barrier.
- Keep the coordinator alive until the backend barrier; do not orphan work in a detached IIFE.

### Page Task Worker (`src/features/generation/server/subpage-orchestration.ts`)

**Responsibility:** Generate one planner-defined page that matches the homepage and requested language.

**Boundaries:**

- Exposes: page artifact plus task telemetry.
- Depends on: page task, original brief, language contract, shared application contract, final homepage HTML/style/brand contract.

**Key decisions:**

- Route/module key comes only from the plan.
- Every page task launches concurrently; each result persists as it finishes.

### Backend Task Worker (`src/features/generation/server/backend-task-orchestration.ts`)

**Responsibility:** Generate one planned backend artifact after the page barrier.

**Boundaries:**

- Exposes: backend artifact plus task telemetry.
- Depends on: backend task, original brief, language contract, shared application contract; explicitly not homepage HTML.

**Key decisions:**

- All backend tasks launch concurrently after every page is terminal.
- Final site/backend specification is assembled from worker artifacts after the backend barrier, replacing homepage-only extraction as the backend source of truth.

### Progressive Persistence (`convex/sessions.ts` and session helpers)

**Responsibility:** Separate early homepage visibility, individual task/artifact updates, and true final completion.

**Boundaries:**

- Exposes: `publishHomepagePreview`, `recordTaskResult`, `finalizeGeneratedSession` operations.
- Depends on: session ownership, generated modules, tasks, events, usage metrics.

**Key decisions:**

- Homepage checkpoint sets homepage/preview readiness but does not emit `run_completed` or trigger final export/deployment/notification.
- Finalization runs once after backend tasks settle and records complete/partial outcome.

### Task Telemetry Aggregator (`src/features/generation/server/generation-task-telemetry.ts` plus Convex usage/task persistence)

**Responsibility:** Record and aggregate elapsed time, tokens, and provider cost without misrepresenting parallel work.

**Boundaries:**

- Exposes: per-task metrics, stage summaries, final run summary.
- Depends on: actual provider usage for every call, including retries and discarded homepage candidates.

**Key decisions:**

- Task duration is `finishedAt - startedAt`.
- Stage wall clock is `max(finishedAt) - min(startedAt)`, never the sum of parallel task durations.
- Stage/final tokens and price are sums of all actual calls.
- Final wall clock is terminal completion minus run start.

### Brand/Logo Transform (shared HTML-shell and preview listener utilities)

**Responsibility:** Preserve model-generated branding when no selected logo exists and apply a selected brand logo safely in every supported slot shape.

**Boundaries:**

- Exposes: safe selected-logo replacement and runtime logo update behavior.
- Depends on: generated HTML and optional selected brand logo URL.

**Key decisions:**

- Remove unconditional fallback-logo injection from homepage post-processing.
- Only create a fallback slot while applying a real selected logo; encode all embedded values.
- Runtime listeners support both wrapper slots and direct `<img data-slot="logo-image">` slots.

---

## Interfaces

### Request Context → Planner and Homepage

**Contract:** The same brief and immutable language contract cross into both branches at t0.
**Direction:** Coordinator starts both branches concurrently.
**Invariants:** Planner latency never delays homepage generation or homepage checkpoint persistence.

### Planner + Homepage → Page Workers

**Contract:** Each worker receives its `PageTask`, original brief, language contract, shared application contract, and final repaired homepage HTML/style/brand contract.
**Direction:** Coordinator launches every page worker after both prerequisites resolve.
**Invariants:** All page workers start in the same fan-out; no hardcoded route creation or serial queue.

### Page Barrier → Backend Workers

**Contract:** Each worker receives its `BackendTask`, brief, language contract, and shared application contract; page terminal summaries may be included, homepage HTML may not.
**Direction:** Coordinator launches every backend worker after `Promise.allSettled(pageTasks)`.
**Invariants:** No backend task starts early; page failure cannot leave the barrier unresolved.

### Workers → Persistence and Telemetry

**Contract:** Artifact, terminal status, error boundary, and per-call usage/timing are recorded together under the planner task ID/stage.
**Direction:** Each worker reports independently; coordinator aggregates at barriers.
**Invariants:** Every planned task reaches a terminal persisted state; final totals include failed/retried calls.

---

## Data Flow

```text
Request + Language Contract
        ├── Task Planner ─────────────── GenerationTaskPlan ───────┐
        └── Homepage Generator ── Homepage Preview (visible early) ┤
                                                                   ├── All Page Tasks (parallel)
                                                                   │        └── persist each result
                                                                   └── page terminal barrier
                                                                            └── All Backend Tasks (parallel)
                                                                                     └── final site spec
                                                                                              └── finalize + totals
```

Brand flow:

```text
Generated homepage brand + optional selected logo
        ├── no selected logo → preserve generated brand exactly
        └── selected logo → safe slot replacement → wrapper/direct-img runtime support
```

---

## Cross-Cutting Concerns

| Concern        | Approach                                                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Error handling | Homepage failure fails the run; planner failure leaves the homepage visible and marks background build failed; page/backend failures persist per-task and produce a partial final outcome. |
| Observability  | Events for planner, homepage checkpoint, each page/backend task, stage barriers, and finalization; every event carries task/stage IDs.                                                     |
| Configuration  | Source constants select planner/page/backend models; no env behavior gates or legacy path.                                                                                                 |
| Language       | One request-local contract supplies requested language, HTML lang, localized labels, and font/script guidance to every model task.                                                         |
| Cost/time      | Persist per-task values, stage subtotals, final sums, and real concurrent wall-clock duration.                                                                                             |
| Security       | Backend planner/worker output is schema-validated before persistence/code generation; no executable model output bypasses existing safety validation.                                      |
| Testing        | Deferred-promise scheduler harness first; isolated structured-plan parser, page/backend prompt-shape checks, telemetry aggregation, and logo transform harnesses; real staging run last.   |

---

## Decomposition

### Scope 1: Planner, language, and progressive orchestration

**Component(s):** Generation Task Planner, Progressive Generation Coordinator, Page/Backend workers.
**Boundary:** Task contracts, t0 concurrency, page/backend barriers, prompt payloads, source model constants; excludes Convex schema/helper implementation and logo utilities.
**Done when:** A deferred-promise harness proves planner/homepage concurrent start, early homepage checkpoint request, simultaneous page start with homepage/style/language, simultaneous backend start only after all pages, and no homepage HTML in backend inputs.
**Depends on:** none.

### Scope 2: Progressive persistence and telemetry

**Component(s):** Convex session/task/event/usage helpers and Telemetry Aggregator.
**Boundary:** Homepage checkpoint, individual task/artifact persistence, true finalization, timing/token/cost storage and aggregation; consumes Scope 1 task contracts.
**Done when:** Fake persistence plus targeted Convex checks prove early preview visibility, truthful task terminal states, one final event after backend barrier, stage wall clocks, and summed final cost.
**Depends on:** Scope 1 interface contract.

### Scope 3: Brand/logo restoration

**Component(s):** HTML-shell logo transforms and both runtime listeners.
**Boundary:** Remove unconditional malformed injection; selected-logo replacement and direct/wrapper runtime updates; excludes planner/orchestration behavior.
**Done when:** Real-shape harness proves no-selected-logo preserves generated branding, selected-logo creates one valid slot/URL, and both slot shapes update.
**Depends on:** none.

### Scope 4: Product contract and real staging evidence

**Component(s):** `specs/PRODUCT-SPEC.md`, staging generation path, artifact inspection.
**Boundary:** Approved spec wording and end-to-end evidence; no new behavior beyond Scopes 1–3.
**Done when:** A realistic multilingual SaaS brief shows early homepage availability, all planner-derived pages, backend tasks after pages, shared language/style, repaired logo, per-task/stage/final timing and price, and truthful terminal status.
**Depends on:** Scopes 1, 2, 3.

### Spec Coverage

| Spec Requirement                                                         | Scope       |
| ------------------------------------------------------------------------ | ----------- |
| Planner and homepage start in parallel                                   | Scope 1     |
| Generic planner-derived page/backend tasks                               | Scope 1     |
| Homepage visible before background work completes                        | Scopes 1, 2 |
| All page tasks parallel after homepage with homepage style injection     | Scope 1     |
| All backend tasks parallel after page barrier without homepage injection | Scope 1     |
| Same requested language across planner/home/pages/backend                | Scope 1     |
| Per-task, stage, and final time/tokens/price                             | Scope 2     |
| Truthful progressive/final status and side effects                       | Scope 2     |
| Broken logo restored and selected logo reliable                          | Scope 3     |
| Canonical spec and real staging proof                                    | Scope 4     |
