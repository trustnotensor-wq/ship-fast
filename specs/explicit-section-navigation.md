# Explicit section navigation

Explicit single-page website or section-navigation instructions take precedence over inferred subpage routes and generic `/slug` guidance. Ordinary multipage requests retain route planning. Mixed or ambiguous page instructions retain the existing planning behavior. The detector is deliberately conservative; it does not understand every natural-language variant.

`navigation-scope.ts` supplies the shared intent and builder context. The regex planner returns no inferred routes for this intent. The runner skips the LLM page planner and suppresses speculative route merges. Actual routes emitted by the model remain eligible for generation so a model deviation does not leave dead links. Planned routes are described as future generation, not pages that already exist.

## Evidence — 2026-09-25

- Parent exercised the production scope helper and regex planner using the full Tideform brief, a three-page app with a same-page save confirmation, a homepage plus privacy-page exception, and a conventional multipage brief.
- `/tmp/verify-navigation-scope-production.ts` exercised the actual runner with mocked dependencies and stopped after capturing provider payloads. Both same-page candidate requests preserved the full brief and explicit anchor guidance; the LLM planner was skipped. Multipage requests retained three routes and invoked the planner once. This capture does not prove generated output quality.
- Fresh normal Comet homepage generation: `kh79ks06cp6xfr2qvj81sfw70d8f2zrr`. Live log showed `subpagePlan: []`. Parent clicked Gallery and Approach and observed scrolling to their sections in the same document.
- This generated site **failed overall acceptance**: its gallery displayed raw JSX and a broken template image; budget was absent and fields lacked associated labels. Navigation success is not a quality certification.
- Observed server session loading took 33210ms, generation core 7350ms. The under-12-second end-to-end target was not met. The UI badge showed 41.0s.

No environment switches, additional model calls, or model-setting changes were introduced by this fix.
