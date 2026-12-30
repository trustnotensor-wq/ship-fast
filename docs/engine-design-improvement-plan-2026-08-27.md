# Improve the generation engine's design quality (≤10s homepage, ≤$0.20/site)

## Context

Goal: push generated-website design quality as close as possible to the Kimi K2-era "beautiful" bar, under two hard constraints — homepage source-ready in ≤10s (subpages may trail) and ≤$0.20/site (ideally far cheaper). Kimi K2 itself is unreachable (moonshot slugs 404 under the account's OpenRouter data policy — standing boundary: never change that setting; no fast-silicon host exists). User decisions: target the **single-pass raw-HTML engine** and promote it to production (retiring the legacy engine, per ledger row 53 where HTML won all 6 blind comparisons); **ladder-test Gemini 3.5/3.6/3.7 Flash** for the homepage; judge via **Claude blind screenshot review** (no K2 judge); **homepage-in-10s, subpages trail**.

Why now: row 38 "falsified" Gemini 3.7 Flash under broken conditions (8,192-token cap truncated its ~26K-char output; ~55 tok/s at launch week). Today 3.7 Flash benchmarks ~340 tok/s at $3.75/M output (intro pricing to Dec 31, 2026) — a corrected re-test is the single highest-leverage design lever, and cost headroom is enormous (current smoke: $0.0056/site).

## Standing ledger boundaries (must not violate)

- Never restore "Extreme hierarchy 3x+" as an unbounded mandate; never make photo treatment mandatory (row 45).
- Ban by intent, never by element noun — naming "sidebar" in a refusal produces sidebars (row 39).
- No photo-manifest/`{{PEXELS:query}}` slots — pre-fetch media stays (row 52). Grain = dedicated fixed overlay; heroes never text-only.
- No env-var behavior gating; one live path; git history is the archive (rows 29–31).
- Any new/changed scorecard must first be validated against known-good output (the `9f122426c` lesson: misaligned scorecard scored its own baseline 2/10).
- SIMPLE_PROMPT output (`393f3c0` era) is the validated reference point — every comparison is against it, don't shrink density (rows 53, 56).
- Never a runtime LLM director/VLM for candidate selection (rows 7–8, 11).

## Phase 0 — Unblock + hygiene

1. `gitpixel targets --clear` — a stale scoping manifest (unrelated gallery task) currently blocks Read/Edit on engine files.
2. Note (no action): `.gitpixel/` holds ~700MB of abandoned rebuild DBs — separate cleanup, not this task.

## Phase 1 — Flash ladder bench (evidence before any production change)

New script `scripts/bench/bench-flash-ladder.mjs` (model the harness on `scripts/playground-engine-smoke.mjs`, which imports `runPlaygroundGeneration` from [playground-generation-runner.ts](src/features/generation/server/playground-generation-runner.ts) with no-op persistence):

- **Arms**: `google/gemini-3.1-flash-lite` (control) vs `gemini-3.5-flash`, `gemini-3.6-flash`, `gemini-3.7-flash` — all via OpenRouter, per-arm model passed explicitly (harness argument, not env).
- **Corrected conditions** (fixing row 38's broken test): `max_tokens: 16_384` (no truncation), reasoning/thinking hard-off (`reasoning: {effort:'minimal'}` is already pinned in the OpenRouter adapter; verify it maps to Gemini thinking-off, else set the Gemini-native `reasoning: {enabled: false}`/`thinking_level` equivalent), `provider.sort: "throughput"`, 2 parallel candidates exactly as production.
- **Cases**: the 6 row-53 briefs + the canonical stress briefs (todo/SaaS app register included — historically the ugly one).
- **Measure per arm**: wall p50/p95 to source-ready, output chars, `finish_reason`, cost from usage, craft scorecard, structural validation pass rate.
- **Screenshots**: adapt `scripts/capture-generation-evaluation.mjs` to raw-HTML artifacts (desktop 1440×900, `--mobile` 375×812, `--motion`) — it currently assumes the legacy engine.
- **Judge**: Claude blind pair review (`scripts/review-generation-candidate-pairs.mjs` pattern, order-inverted, anonymized) vs control.
- **Promotion gate**: highest tier with p50 ≤10s AND blind-review win AND ≥ control's structural pass rate. Expected cost at 3.7 Flash: ~2×8K output × $3.75/M ≈ $0.06–0.08/site (≈$0.12–0.16 after intro pricing ends — still under budget; note in ledger row).
- **Fallback chain fix**: define the HTML engine's fallback as the next Flash tier down (3.7 → 3.5 → 3.1-lite), never a family swap to gpt-oss (current chain silently swaps Gemini → gpt-oss, a completely different design behavior).

Record the outcome as a ledger row in the commit message regardless of result.

## Phase 2 — Resolve the pending prompt A/B on the winning model

Live default is `ART_DIRECTOR_PROMPT` ([playground-prompts.ts](src/features/generation/server/playground-prompts.ts)) with outcome "pending visual review"; validated reference is `SIMPLE_PROMPT` (row 56). Run art-director vs simple on the promoted model tier, same bench + blind review, and resolve it. If art-director wins, keep; if not, revert default. Either way the scorecard must stay aligned with whichever prompt is live (row 54 boundary: check Tailwind-class equivalents, not only CSS properties).

## Phase 3 — Design levers (backlog-sequenced, only on the winning model+prompt combo)

From the deleted-but-recoverable `beauty-exploration-backlog-2026-08-24.md` (`git show 28ba44258^:docs/research/beauty-exploration-backlog-2026-08-24.md`), in its own recommended order, one lever per commit with before/after screenshots:

1. **Cacheable contract split (#4, never implemented)**: restructure the prompt into a stable, byte-identical "contract" prefix (substrate, craft contracts, bans) + a small per-run "direction" tail (brief, media, seed direction). Add OpenRouter prompt-cache stickiness (`x-session-id` header) to the playground path — it currently has none. This buys latency headroom to spend on richer contracts.
2. **In-call direction commitment (#5) + seeded direction**: the seeded divergence axes (tone × voice × posture) exist for the legacy lane; port the concept into the per-run direction tail so run-to-run variety survives (the #1 real-user complaint in `.forge/engine-feedback.md` history: "all the templates look the same").
3. **Seeded font-pair pools (#8) + font-existence validation (#9)**: curated Google Fonts pairings selected by seed; mechanically verify each referenced family exists (static list check) and inject fallback stacks.
4. **Media-derived palette (#10)**: derive one accent from the pre-fetched Pexels hero (pre-fetch path only).
5. **Mechanical motion enforcement (row 51 gap)**: post-generation validator — any referenced animation class must have matching keyframes, else inject a small reveal-utility CSS block; inject `prefers-reduced-motion` guard mechanically (prompting it was measured not honored).

Each lever gates on: craft scorecard non-regression + blind review, and must name its accessibility cost (row 33 lesson).

## Phase 4 — Subpages: gpt-oss-120b style-transfer (the user's hypothesis)

De novo design is where gpt-oss-120b fails on craft (row 38: indigo defaults, emoji icons); style-transfer from an existing homepage is a much easier task. In [subpage-orchestration.ts](src/features/generation/server/subpage-orchestration.ts):

- A/B `SUBPAGE_MODEL`: Groq `gpt-oss-120b` (500 tok/s, $0.15/$0.60 — cheapest+fastest) vs current `gemini-3.1-flash-lite`, both given the full homepage HTML + an extracted theme summary (fonts, palette hexes, radius, motion class names) as a hard contract. Add an explicit slop clamp to the subpage prompt (bespoke palette from the homepage only; icon set must match homepage).
- Route subpage calls through the engine's provider layer (retry, fallback, usage/cost recording) instead of the current raw `fetch` that bypasses all accounting.
- Timing: subpages fire after homepage resolves and trail in parallel — homepage-in-10s is unaffected.
- Pick winner by blind review; if gpt-oss loses on craft even in transfer mode, keep flash-lite (still ~$0.005/page).

## Phase 5 — Promote HTML engine to production, excise the legacy engine

Only after Phases 1–2 land with evidence:

- Wire the production session path ([generation-runner.ts](src/features/generation/server/generation-runner.ts) / [vps-generation-handler.ts](src/features/generation/server/vps-generation-handler.ts)) to the HTML runner; the 5 injected runtime feature scripts from row 55 already exist.
- Excise the legacy engine (`packages/ship-fast-engine/src/pipeline/runner-sff.ts` path and its now-dead scorers) in the same commit series — one-direction rule; recoverable via git only. Confirm with user before the deletion commit lands (>10 lines of working code).
- Port `scripts/generation-quality-evaluation.mjs` expectations to HTML artifacts so the eval harness can grade the live engine again.
- Docs: fix the AGENTS.md ↔ CLAUDE.md contradiction about the deleted Kimi-era paths; update `specs/PRODUCT-SPEC.md` §Provider Management (stale NVIDIA-primary claim) — spec changes need user approval per project rules, so present the exact diffs first.
- Ledger rows for: model promotion, prompt resolution, each lever, subpage model decision, and the excision.

## Cost/latency budget (expected end state)

| Piece                  | Model                          | Est. tokens | Est. cost  | Est. time           |
| ---------------------- | ------------------------------ | ----------- | ---------- | ------------------- |
| Homepage ×2 candidates | Gemini 3.7 Flash (if it wins)  | ~2×8K out   | ~$0.07     | ~7–9s at ~340 tok/s |
| Subpages ×3 parallel   | Groq gpt-oss-120b (if it wins) | ~3×4K out   | ~$0.01     | ~8s, trailing       |
| Media/brand phase      | none (Pexels/Brandfetch)       | —           | —          | ≤3s, overlapped     |
| **Total**              |                                |             | **~$0.08** | **homepage ≤10s**   |

Worst case (3.7 loses, stay on 3.1-flash-lite): ~$0.01/site, design gains come from Phases 2–4 only.

## Verification

- Every phase produces an `artifacts/<bench>-<ISO>/` dir: report.json (timing/cost/scorecard) + desktop/mobile/motion screenshots + blind-review verdicts. I read the screenshots myself and cite observed facts.
- Production promotion verified end-to-end: real session through the app path on a realistic brief, observed homepage ≤10s source-ready, subpages complete, cost recorded in usage, `bun test` green.
- Ledger rows in commit messages per the project's permanent documentation rule.

## Key risks

- Gemini thinking may not fully disable via OpenRouter for 3.6/3.7 → TPS collapses like row 38. Mitigation: verify per-arm TPS in the bench first case; if OpenRouter routing is the bottleneck, test one arm via Google AI Studio API direct before rejecting the tier.
- 3.7 Flash intro pricing doubles Jan 2027 (~$0.14/site) — still within budget; recorded in the ledger row.
- Aesthetic quality remains judge-gated by blind review (deterministic scorers stay report-only/tie-break, per rows 27/44).
