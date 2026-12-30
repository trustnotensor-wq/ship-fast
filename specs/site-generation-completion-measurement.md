# Site generation completion measurement

Status: implemented server measurement and bounded failure diagnostics; partial live-site evidence. This document does not establish complete-site quality or a twelve-second generation guarantee.

## Scope and existing contract

The implementation adds observation to the existing homepage-first, failure-tolerant subpage flow. It does not change the meaning of the runner’s `completed` result: the homepage has been persisted and background subpage work has been scheduled. Subpages still start after homepage persistence and plan resolution; each successful page can persist without waiting for slower siblings. No model calls, retries, scheduling changes, backend schema changes, or deployment steps are introduced by this measurement.

The [product specification](PRODUCT-SPEC.md) and [approved progressive-generation plan](arch-plan/progressive-generation/2026-09-01-task-planned-progressive-generation.md) remain authoritative. This instrumentation distinguishes homepage persistence from all planned page persistence. It does not implement the approved plan’s complete task coordinator, backend-task barrier, or full-run finalization contract.

Implementation:

- [site-generation-timing.ts](../src/features/generation/server/site-generation-timing.ts): isolated timing state and immutable terminal snapshot.
- [generation-runner.ts](../src/features/generation/server/generation-runner.ts): persistence acknowledgments and terminal logging.
- [subpage-orchestration.ts](../src/features/generation/server/subpage-orchestration.ts): bounded per-page rejection diagnostics.

## Clock and acknowledgment semantics

Timing starts when the runner creates `createSiteGenerationTiming`. Durations use injected monotonic time (`performance.now()` in production); `startedAtUnixMs` records an optional, separately sampled epoch anchor (`Date.now()` in production). `runId` distinguishes executions for the same `sessionId`. These are server execution durations, not click-to-preview or browser-paint measurements.

| Field                                   | Meaning                                                                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `planResolvedElapsedMs`, `plannedPaths` | First resolved plan and its unique exact paths. An identical repeated plan is idempotent; a changed plan is rejected. An unresolved plan stays `null`.                                                           |
| `homePersistedElapsedMs`                | First successful resolution of awaited homepage persistence.                                                                                                                                                     |
| `pagePersistedElapsedMs[path]`          | First successful resolution of that planned page’s persistence promise.                                                                                                                                          |
| `pagePersistenceFailedElapsedMs[path]`  | First rejection of that planned page’s persistence promise.                                                                                                                                                      |
| `lastSuccessfulPageElapsedMs`           | Latest acknowledged successful write, including the homepage.                                                                                                                                                    |
| `allPagesPersistedElapsedMs`            | Latest successful write only when the terminal status is `settled`, the home write is acknowledged, the plan is resolved, and every unique planned page has a successful write acknowledgment. Otherwise `null`. |
| `siteConfirmedElapsedMs`                | Later of all successful writes and plan resolution, under the same success conditions. A home-only plan can resolve after the home write.                                                                        |
| `finishedElapsedMs`                     | Time the terminal snapshot is created, rather than the last successful write.                                                                                                                                    |

An acknowledgment establishes that the persistence call resolved; it does not establish browser subscription delivery, iframe readiness, paint, functional behavior, or content quality. Repeated same-outcome acknowledgments are idempotent. Unknown paths, contradictory outcomes, backward clocks, changed plans, and prematurely settled snapshots are rejected. Snapshots and nested collections are frozen, JSON-safe values.

## Terminal states and partial outcomes

The runner emits one `site_generation_settled` log containing the terminal snapshot; the event name also carries `cancelled`, `failed`, or `unavailable` statuses. Per-page acknowledgment times are accumulated locally and included in this terminal log, not emitted as a separate per-page event stream.

- `settled` means all scheduled subpage promises have settled. It can represent partial failure and is not a synonym for site success. `generationFailedPaths` identifies planned pages absent from the returned generated-page set after excluding acknowledged persistence successes and failures. This identifies an orchestration rejection, not necessarily a provider failure.
- `pagePersistenceFailedElapsedMs` distinguishes generated pages whose writes rejected. They are not counted as successfully persisted.
- `unresolvedPaths` identifies planned pages with no classified terminal outcome. It can remain populated on cancellation or orchestration failure.
- `cancelled` and `failed` retain observations but never report an all-site success time, even if writes were already acknowledged.
- Missing subpage-persistence capability produces `unavailable`, `measurementUnavailable: true`, and no fabricated zero-page success. An unresolved plan remains unknown.

Repeated finish calls with the same status return the same snapshot; a different terminal status is rejected. Timing observation failures are caught and logged as `site_timing_unavailable`, preserving the surrounding generation path. A missing terminal event, including process interruption, is missing evidence rather than proof of readiness. Existing `generation_completed`, engine, and wrapper durations must not be substituted for background full-site completion.

## Per-page failure diagnostics

The existing `subpages_partial_failure` warning retains its generated/failed counts and now includes `failures: [{ path, errorName, errorMessage }]` from rejected `Promise.allSettled` entries. Messages are capped at 500 characters and sent through the existing logger. Only the error name and message are selected; rejection objects, generated source, provider payloads, and stacks are not added. Non-Error, non-string reasons receive `UnknownError` / `Unknown subpage failure`. This is not a general guarantee that arbitrary provider error messages cannot contain sensitive text; existing logger redaction remains responsible for that boundary.

The diagnostic changes neither successful callbacks nor returned pages. It cannot recover reasons from runs logged before these fields existed.

## Verification evidence

The implementing agent executed the scratch timing unit with injected clocks using `rtk timeout 5 bun /tmp/verify-site-generation-timing.ts`. Observed cases included out-of-order page acknowledgments, duplicate callbacks, generated-page and write failures, home-only plans, missing capability, cancellation before and after writes, immutable snapshots, and premature settlement rejection. Parent then ported and exercised the production unit and actual runner through `/tmp/verify-site-generation-timing-production.ts`, `/tmp/verify-runner-site-timing-production.ts`, and `/tmp/verify-runner-site-timing-write-failure.ts`.

The retained production runner result JSON was inspected for this document: home persisted once; `/about` persisted while another page remained pending; `/contact` later persisted; `/pricing` failed independently. The write-failure variant recorded `/contact` in the failed-write map while retaining `/about` success and `/pricing` generation failure. Both emitted `allPagesPersistedElapsedMs: null`. Providers, HTTP, logger, and persistence were mocked; these executions are not live latency measurements.

The implementing agent also executed `rtk timeout 5 bun /tmp/verify-subpage-diagnostics.ts <repo>/src/features/generation/server/subpage-orchestration.ts` against the actual production export. A generated invalid script produced `/invalid` + `FatalValidationError` + `invalid_script_syntax`; a provider rejection produced `/provider` + `TypeError` with a 500-character message; an object rejection produced the generic message without its source/token payload. `/contact` still reached exactly one successful callback and returned page. The observed warning reported one generated page and three failures. The external provider and logger were mocked; actual orchestration, validators, and repair ran. Retained output: `/tmp/subpage-diagnostics-results.json`.

## Fresh partial-site observation: 2026-09-25

Session: `kh745g47ympaxfjf7br39s6zdx8f283w`. The implementing agent inspected `/tmp/fieldwork-timed-server-events.json` and fetched the public stored sources using `rtk timeout 5 bun /tmp/fetch-fieldwork-refreshed.ts kh745g47ympaxfjf7br39s6zdx8f283w /tmp/fieldwork-timed`.

| Server observation                                 | Elapsed from runner timing start |
| -------------------------------------------------- | -------------------------------: |
| Homepage write acknowledged                        |                         7,665 ms |
| Plan resolved: `/projects`, `/journal`, `/contact` |                         7,665 ms |
| `/journal` write acknowledged                      |                        13,409 ms |
| `/contact` write acknowledged                      |                        15,373 ms |
| Background work settled                            |                        16,864 ms |
| All planned pages persisted                        |                           `null` |

The snapshot status was `settled`, with `generationFailedPaths: ["/projects"]`, no failed-write entries, and no unresolved paths. Public queries returned stored home, Journal, and Contact HTML; Projects returned `null`. The retained source snapshot is `/tmp/fieldwork-timed-snapshot.json`, with source hashes and HTML in `/tmp/fieldwork-timed-{home,journal,contact}.html`. HTTP success for a source query does not mean the requested page exists.

The prior Projects rejection reason is unrecoverable from the retained warning, which contained counts only. A later video-render-trigger failure is a separate event and does not establish why Projects failed. The new diagnostics have not yet captured this failure in a fresh live run.

Parent observed native Comet Contact behavior: a valid submission saved all five declared fields locally; reload restored them; invalid `alex@` submission focused Email. These browser observations are attributed to the parent, not the documenting agent. They establish this Contact workflow only. Projects remained missing, and the inspected Journal contained short chapter copy rather than the requested long-form content. This run therefore does not establish complete-site acceptance, universal interaction correctness, or a twelve-second full-site result.
