# Typed model context isolation — 2026-09-25

## Contract

The production `callOpenRouter` transport adds inferred document-navigation guidance only when `output === 'document'`. JSON stages own their structural instructions and must not receive this document-only navigation enrichment. Existing explicit media, brand and shared contract arguments continue to behave as before; this change does not suppress those arguments.

Ordinary HTML requests retain the existing same-page section-navigation guidance. Typed planner, story director and story builder requests with otherwise empty context arguments preserve their supplied user context, including briefs mentioning single-page navigation.

## Implementation

The only production change is the conditional around `navigationContext(prompt, subpagePlan)` in [generation-runner.ts](../../src/features/generation/server/generation-runner.ts). No transport export, response-format type generalization, model selection, retry policy or scheduling change is included.

## Observed verification

- `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-site-model-bridge-transport.ts`: executed an exact current production runner copy with only an appended `callOpenRouter` export, through the scratch model bridge and fake HTTP. Nine transport calls passed. Five retained planner/owned/HTML/story requests preserved schema, system policy, signal and usage; a single-page JSON planner and both JSON story stages retained exact user context; ordinary HTML retained section-navigation enrichment. The original discriminating assertion failed before the conditional and passed afterward. Usage for the five retained requests was 710 fixture tokens, recorded once per call. This is not provider latency or cost evidence.
- `rtk timeout 5 bun /tmp/verify-runner-story-media.ts`: executed production `runPlaygroundGeneration` with mocked model/retrieval transport and captured persistence. Completed with two story model calls, four chapters, two selected photos and one selected video. Exact media/poster/credits persisted, reused Unsplash photo tracked once, unsupported director prose replaced by selected narrative, and opening/credit assertions passed.
- The exported source-copy SHA-256 at verification was `21cfae8bb36bf25f4c28103f5e8759c5c6bd50c1e2c61f5aa7b303774e7f42fa`. The verifier checks equality with production source plus the appended export.

Evidence files: `/tmp/site-model-bridge-transport-result.json`, `/tmp/site-model-bridge-transport-payloads.json`, `/tmp/runner-story-media-generated.html`. Temporary paths are session evidence, not durable repository fixtures. Payload capture excludes HTTP headers and credentials.

## Boundaries

No fresh provider request, native browser verification or production coordinator promotion is established by this change. The concurrent site coordinator and session model bridge remain scratch prototypes. Production response-format typing remains unchanged. The Bun transport invocation emitted a tsconfig directory-mismatch diagnostic while exiting successfully; all runtime assertions above executed.
