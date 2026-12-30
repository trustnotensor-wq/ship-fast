# Generated app CRUD guidance and evidence

Date: 2026-09-25. Status: implemented prompt guidance; partial live acceptance only.

This specification records the focused CRUD guidance change and its observed boundaries. It supplements [generated UI runtime quality](generated-ui-runtime-quality.md); it does not weaken the existing product contract or certify arbitrary generated applications. The documentation agent inspected the production paragraph, retained experiment metadata, and verification script. Live browser observations and timing below were performed and reported by the parent agent, not independently repeated by the documentation agent.

## Implementation scope

The `CRUD:` paragraph in [`generation-prompts.ts`](../src/features/generation/server/generation-prompts.ts), within `ART_DIRECTOR_PROMPT`, now directs the generator to use one collection with stable IDs and one render function. Create clears the editing ID; edit prefills the selected record and updates its existing ID; cancel leaves both collection and saved state unchanged; delete removes the selected ID. Successful changes persist before rendering requested counts and totals from the same state, with restoration on load. Search and filters affect the visible subset rather than stored records. Fields require visible associated labels, row actions require names identifying both action and record, and named handlers must be implemented.

This is generic generation guidance, not an injected CRUD implementation, runtime task validator, or deterministic guarantee. The change adds no model call. It does not establish that every explicit brief requirement will be implemented or that every prompt source uses this built-in paragraph; an authoritative admin/custom prompt remains a separate routing concern.

## Controlled evidence before the fresh application

The retained compact provider result `/tmp/crud-provider-30s-result.json` records HTTP 200 in 3,873 ms from `google/gemini-3.1-flash-lite` via Google AI Studio, 2,767 output characters, one parsed script, and no parser issues. The retained metadata describes a compact operation-guidance experiment, not the full production design prompt, and its original boundary was parser-only. The parent subsequently exercised that compact output in Comet: initial total 25; edit changed the total to 35 while retaining two rows; cancel kept 35; creating Pencil with value 5 raised the total to 40; deletion returned it to 35; reload restored 35. These later browser observations extend the evidence beyond the earlier metadata without changing what the original parser run proved. An earlier retained attempt timed out after 4,003 ms with no output; neither timing result is a latency guarantee.

The parent ran `/tmp/verify-production-crud-prompt.ts` against the actual runner with mocked providers. Both candidate requests carried the exact 15,594-character candidate system prompt. The fixture checks equality with the production `ART_DIRECTOR_PROMPT` and retains the existing request settings. The parent also confirmed the production paragraph matches the candidate by direct source read. This proves prompt wiring under the fixture; it does not prove generated CRUD behavior. `/tmp/crud-prompt-operations.json` defines expected inventory operations, but expected data alone is not execution evidence.

## Fresh signed-in Atlas acceptance sample

Session: [`kh7cmv7x4xy1bbqjqc78xs3e918f39rk`](http://localhost:3000/generate/kh7cmv7x4xy1bbqjqc78xs3e918f39rk). Retained source: `/tmp/atlas-crud-fresh-2026-09-25.html`.

The parent exercised the fresh generated application in Comet:

| Action                                                       | Observed result                                                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Initial state                                                | Eight records; total budget 3,795,000.                                                               |
| Create Verification Pavilion, Example Client, budget 125,000 | Nine records; total 3,920,000.                                                                       |
| Edit that record's budget to 130,000                         | Still nine records; total 3,925,000.                                                                 |
| Enter an unsaved name change, cancel, then reload            | Original name restored; saved budget remained 130,000.                                               |
| Confirm deletion of the newly created verification record    | Eight records; total returned to 3,795,000.                                                          |
| Search Orchard                                               | One visible row; displayed total changed to 850,000, violating the requested all-record total scope. |

This establishes create, same-record edit, cancellation, persisted restoration, and confirmed deletion for this sample. It does not establish arbitrary CRUD correctness. The filtered-total defect remains a failure despite successful mutation operations.

Additional unresolved failures: the requested due date is missing; the form still says Create while editing; row action names are generic; navigation includes placeholders; the initial console showed 16 CSP errors. The mobile screenshot showed cramped table text and actions outside the shown area. Mobile quality was not accepted. New Project worked despite the observed startup warning. No claim is made that the CSP errors are harmless or that placeholder navigation works. The parent later ran a strict-CSP startup-checker fixture: the baseline produced 16 violations and the candidate produced zero, while warnings were identical and both property-listener paths recorded two calls. The one-line change was then ported to production source. The parent subsequently ran `/tmp/verify-csp-inline-getter-production.ts`: the actual production-emitted checker performed zero inline-handler getter reads, retained the same two warnings, and preserved handlers. Applying the current repair to retained Atlas source produced one owned runtime while preserving authored scripts, static UI, and prior styles; the original artifact was left untouched. In Comet, the actual production-checker fixture with 16 inline attributes reported `checkerViolations: []`, `propertyAndListenerCalls: 2`, and the same warnings. Its `allViolations` still included an unrelated Comet font-src block for a frontend-cdn.perplexity.ai font; this is not a whole-browser zero-console-error claim. A later click-time CSP issue involving `sfRescueInline` remains unresolved. Existing persisted Atlas was not migrated, and no fresh model generation was rerun after the one-line checker port. Temporary public fixtures were removed and the tab was restored to the fresh Atlas session.

## Timing boundaries

The parent inspected a trace for this same session, with no backgrounded phase:

| Phase              | Milliseconds after accepted click |
| ------------------ | --------------------------------: |
| accepted           |                                 0 |
| session_created    |                  1232.10009765625 |
| navigation_started |                 1232.300048828125 |
| dashboard_mounted  |                  1576.10009765625 |
| source_ready       |                10456.800048828125 |
| iframe_ready       |                             11384 |
| presented          |                             11587 |

`presented` records the instrumented post-commit paint opportunity, not measured pixel first paint or completed task acceptance. This one foreground sample reached that marker in 11.587 seconds; it does not prove a universal under-12-second service level.

Reported server stages were load 273 ms, mark 310 ms, core generation 7,554 ms, engine 8,320 ms, and wrapper 8,905 ms. These nested server measurements are not additive and exclude parts of click-to-presentation latency.

## Separate unresolved infrastructure evidence

An initial homepage on another tab threw `sessions:listPublicSessions` InvalidCursor. Read-only investigation found that current local gallery code uses collection rather than native cursor pagination, while historical commit `88711032680b` contains a repeated native pagination loop and matches the deployed-error context more closely. The client sends page numbers, not cursor values. The exact deployed trigger and recovery were not verified; this document does not mark the homepage crash resolved.

The atomic worker-claim experiment remains scratch-only: `/tmp/worker-claim-candidate.ts`, its patch, and `/tmp/verify-worker-claim-candidate.ts`. The documentation agent personally ran the fixture successfully for registered return validation, secret/owner/private/admin checks, skip cases, attempt/task/event/reaper effects, rollback, and duplicate attempts in the serialized emulator. It was not ported or deployed for this evidence record. Distributed concurrency and speed improvement remain unproven. The existing catch path can persist a failure without a successful claim, so activating a worker before its new mutation is available is a separate rollout risk.

## Acceptance status

The focused guidance reached both mocked candidate requests, and one fresh application completed the recorded CRUD lifecycle. Full app acceptance still fails on aggregate scope, omitted fields, action naming, navigation, and mobile presentation. There is no universal quality or speed claim, and no deployment claim for the scratch worker optimization. Historical failures remain evidence rather than being erased by this improved sample.
