# One shared source for the image prompt

## Defect and resulting behavior

The writer previously received the image contract twice when imagery was
selected or the decision fell back: once from `renderSharedPromptBlocks` and
once from `decision.prompt`. An evaluation override replaced the shared copy
while the decision still injected the original wording. Consequently, an image
prompt proposal was not evaluated as a complete replacement.

The imagery decision and fallback now retain their image sensor without
injecting another image contract. Fallback requires both no conditional prompt
and no selected sensor, preserving the existing imagery-only partial-answer
behavior. The existing shared renderer supplies the single image block,
alongside the four other shared blocks. No prompt wording, imagery threshold,
fallback sensor, provider, or generation lane changed.

History inspected: `02a37f1bd` introduced the shared renderer into the writer;
the conditional and fallback image injections remained in `decide.ts`.
This corrects that integration rather than adding a new promotion policy or
changing an existing product requirement.

## Verification

The private offline probe calls the actual public `generateSite` function with
local provider substitutes and inspects the emitted writer request bodies.
Both preparations come from the actual `prepareSiteGeneration` path: the local
substitute returns only a positive imagery answer for one and decision HTTP
400 for the other. The imagery-only result keeps its image sensor and does not
gain fallback prompts or metadata. The probe does not contact either provider.

| Path              | Image block          | Writer payloads | Observed result                                        |
| ----------------- | -------------------- | --------------- | ------------------------------------------------------ |
| High imagery      | Default              | 2               | Exactly one current image contract                     |
| High imagery      | Explicit replacement | 2               | Exactly one replacement; zero original image contracts |
| Decision fallback | Default              | 2               | Exactly one current image contract                     |
| Decision fallback | Explicit replacement | 2               | Exactly one replacement; zero original image contracts |

All eight payloads retain the universal, design, mobile, and prevent blocks.
The image sensor remains in both preparations, and fallback metadata remains
present. The normal two-writer race completes with local stub HTML, with no
repair or regeneration. This is payload verification, not a site-quality test.

Private evidence:
`~/.local/share/ship-fast/quality-loop/2026-10-18/shared-image-wiring/`.
`offline-probe.ts` and `result.json` retain the input method and observations:
**zero real network requests, zero paid model calls, zero generated websites**,
eight local stub writer requests and two local stub decision requests.

## Evidence boundary and engine ledger

Live provider behavior, deployment, fan-out execution, and improvements to
rendered websites are **Not proven** by this probe. The probe is private
diagnostic evidence, not a new checked-in unit test or a replacement for the
existing prompt-promotion validation checklist. The broader quality objective
remains unfinished.

| Tried                                                                | Evidence                                                                     | Outcome                                                                                           | Boundary                                                                                |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Remove decision-level copies of the globally rendered image contract | Current writer/decision source, history, eight offline writer request bodies | One active image block; explicit overrides fully replace it; image sensors and fallback preserved | Offline normal-race payloads only; no live generation, deployment, or visual-gain claim |
