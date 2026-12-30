# Generation latency optimization

**Status:** Implemented locally; final native typecheck, formatting, cancellation smoke, and focused parser checks passed. Two same-brief provider-backed homepage runs are retained. Broader quality equivalence and the general speed effect remain unproven.

## Changes under evaluation

- The runner prepares the site-kind decision while existing preflight and media work proceeds, then passes that same result into homepage generation. `decisionMs` and `decisionWaitMs` distinguish decision work from time spent waiting for it; preparation failure is rethrown when generation consumes it.
- Ordinary requests no longer start the optional website-plan LLM call that is only used by cinematic stories or pinned product stories. Those eligible paths keep their existing planning behavior.
- Story chapter counting uses parsed DOM elements and the runtime's selector semantics, so single-quoted attributes count and an element matching multiple selectors counts once. The pinned-story gate still requires at least four chapters and a usable scroll track.
- The HTML gate extracts executable inline script bodies and uses the existing Acorn parser on each original script, choosing module or classic-script parsing from the script type. It keeps the closing-HTML and pinned-story checks. The benchmark sidecar records this script-only result as `inlineScriptsParse`; that field does not validate the whole document or its behavior.
- Runner metadata records preflight, decision, decision wait, generation, repair, and postprocess durations plus regeneration and seam-repair counts. The benchmark retains the runner's exact `sffTimings` object alongside independent wall time.

The hypotheses are that overlap removes decision time from the serial critical path, ordinary briefs avoid an unused planner request, and DOM checks avoid false story regenerations. The HTML-level parser integration prevents passing full HTML to a JavaScript-only check and validates the original script source by script type. No speed or quality gain is established until multiple same-brief samples and their rendered output are reviewed.

## Benchmark record and procedure

`scripts/bench/bench-sitegen.ts` calls the production `runPlaygroundGeneration` homepage path with real model and media providers. It writes the selected homepage HTML and a sibling `<output>.bench.json` record containing the exact brief and SHA-256, timestamps, HEAD revision, NUL-parsed porcelain dirty-file statuses and paths, a source-tree fingerprint, runner status, monotonic wall milliseconds, output bytes and SHA-256, usage, composition spec, and the runner's complete `sffTimings` object. The source fingerprint hashes sorted production files under `src/features/generation`, `src/lib`, `src/shared`, and `packages/ship-fast-engine/src`, plus the benchmark harness, `bun.lock`, and the TypeScript project configs; test/spec files are excluded. No environment values or credentials are recorded.

The harness sets `runBackgroundTasks: false`; the runner skips subpage generation and browser healing entirely. These work paths are not merely given no-op persistence callbacks. The production default remains enabled unless a caller explicitly disables it.

Use the same brief file, provider/model settings, and unique output paths for each baseline and candidate sample. Start one provider-backed job at a time in a persistent terminal and poll its log in bounded, nonblocking reads:

```sh
rtk proxy infisical run --env=dev -- bun scripts/bench/bench-sitegen.ts --prompt=/tmp/brief.txt --out=/tmp/sitegen-baseline-01.html > /tmp/sitegen-baseline-01.log 2>&1 &
```

Retain the prompt, HTML, sidecar, and log together. Compare wall-time distributions, stage timings, status, usage, regeneration counts, and seam-repair counts. Wall time and stage timings may overlap; do not sum stages unless their timing contract says they are disjoint. The harness runs the homepage path with mocked persistence, background work disabled, and no production session writes.

## Acceptance and evidence limits

Accept these changes only when identical briefs at baseline and candidate revisions show lower homepage wall time and fewer unused planner calls or false regenerations without worse success rate or reviewed quality. Confirm the planner still runs for story briefs, genuinely malformed output still uses bounded recovery, and the four-chapter plus fixed-track pinned-story guard still rejects unusable output. Review representative screenshots and a functional smoke for the affected output; preserve existing visual, brief-fit, interaction, accessibility, responsive, and subpage requirements. The benchmark alone establishes neither customer click-to-visible time nor complete-site/subpage time.

The retained `scripts/bench/results/baseline-120.json` is a screenshot quality reference, not a latency baseline: 121 manifest rows produced 90 judged screenshots and 31 skipped judgments, with mean score 4.39/10 among judged results. The records do not tie screenshots to generation revisions or timing data. Their `ms` values are vision-judge request durations and must not be presented as generation time.

## Observed provider smoke — 2026-10-09

The parent ran the same Kerala food blog brief twice. The first run returned `completed` with **53,635 ms** wall time, **288.9 ms** decision time, **0.022 ms** decision wait, **519 ms** preflight, **52,529 ms** generation time, two regenerations, and zero seam-repair attempts. The second returned `completed` with **18,447 ms** wall time, **408.568 ms** decision time, **0.019 ms** decision wait, **435 ms** preflight, **17,710 ms** generation time, zero regenerations, and zero seam-repair attempts. Both runs show decision overlap. This single stochastic pair brackets the validator correction but does not establish its causal latency effect or a general performance result.

An initial parse failure report came from calling the JavaScript-only `parses` helper with the complete HTML document; that result was invalid. Zero `<section>` elements alone is not a failure. The raw intermediate outputs were logged as truncated and not retained, so the earlier two regenerations cannot be established as avoidable or shown to have recovered malformed output. After the second run, the final parser accepted both retained artifacts and a valid module; rejected an invalid same-line module statement, module syntax in a classic script, and invalid classic JavaScript; and correctly ignored JSON-LD and external-script bodies. The second run's metadata fingerprint predates the final Acorn parser refinement, so it does not identify that parser implementation. A craft score and runner `completed` status establish neither functional nor visual quality. No general speed claim is supported.

Final checks: `rtk bun run typecheck` passed; focused formatting and `git diff --check` passed. Lint for sitegen, decision, and benchmark files passed with existing warnings. Runner lint still reports the unchanged `no-control-regex` error at `generation-runner.ts:580`; its exact expression was verified against HEAD. A pre-cancelled preparation settled as a cancellation and stopped `generateSite` without falling through to generation. No unit-test files were added.

Desktop/mobile visual verification was attempted through the approved existing browser route. No live CMUX socket was available, and Comet's CDP endpoint on port 9222 was unavailable. The bounded recovery attempt did not restore that endpoint. No screenshots or browser interaction checks were obtained; visual quality, responsiveness, and functional equivalence remain unverified.

Retained artifacts (local only, not tracked): first/second generated HTML for the `kerala-food-blog` brief, their `.bench.json` metadata, run logs, and a parser-verification JSON, kept in the author's local visualization folder from the 2026-10-09 run.

## Repair path — analysis and fixes (2026-10-16)

**Analysis** (399 production-path generations from the art-director loop
runs, concurrency 2–6): the first Mercury call dominates (median 18.7s
unloaded, ~30s under load). Repairs are the tail: 22% of first outputs fail to
parse; FIM seam repair fixed 64/87 at ~0.7s; 7% fell through to **full-page
regeneration at ~37s each** (elapsed median 68s with one regeneration). A
regeneration rewrites ~13.5K tokens to fix ~1.2K tokens of Mercury JS.
Logged parse faults were bracket-balance errors (`}}}` stray closers, a
statement never closed so the next line is an "Unexpected token").

**Changes** (`sitegen/index.ts`, `sitegen/bracket-repair.ts`, `sitegen/ai.ts`):

1. Recovery order: deterministic local fix (escape an apostrophe inside a
   single-quoted string; drop stray closers; insert missing closers — first
   candidate that parses wins, zero tokens) → FIM (2 passes; a third recovered
   1 of 17) → rewrite ONLY the broken `<script>` block (≤12K chars; rejected
   unless every change is within ±5 lines of the fault) → full regeneration,
   now only for truncated output or what all of the above could not fix.
2. Retry output goes through the same recovery; the least-broken candidate is
   kept instead of the original.
3. Parse-fault text (acorn message + 3 lines of context), `finish_reason` and
   completion tokens on truncation are logged.
4. `ai.ts`: bounded retries with backoff for 429 and 5xx (the old 5xx retry
   recursed without limit; 429 killed 99/552 loop generations); abort
   `signal` threaded from the runner so timed-out/cancelled sessions stop
   their Mercury calls.

**Evidence** — same 8 landing briefs × 3, concurrency 2, real path:

|                            | control (before)    | after                   |
| -------------------------- | ------------------- | ----------------------- |
| elapsed median             | 17.5s               | 17.6s                   |
| p75 / p90 / max            | 26.2 / 33.1 / 45.7s | **21.5 / 24.3 / 31.8s** |
| full regenerations         | 5/24                | **0/24**                |
| parse faults fixed locally | —                   | 2/2 (bracket fix, ~0ms) |

Block-rewrite unit checks: injected apostrophe faults fixed deterministically
in 0.1s; LLM block rewrite restored byte-identical code in 3–4s when
accepted; the locality guard rejected every rewrite that touched code away
from the fault (2–3s, then falls through). On a 35K-char minified runtime
block the rewrite failed 6/6 — hence the 12K cap.

**Not proven:** median latency change (the median is the first Mercury
call); behaviour under production concurrency; truncation root cause (now
logged). Racing two generations (simulated median 31→25s, p90 52→38s at ~2×
Mercury spend) is not implemented — it needs a cost decision.

## Two-way race on the first Mercury call (2026-10-16)

`RACE_WIDTH = 2` (`sitegen/index.ts`, a plain const): two identical first
calls start together; the first output that parses — or parses after the
instant local fix — wins and the other is aborted. Selection is by validity
and arrival only, never by judged quality. If both fail, the least-broken
output enters normal recovery; if both error, the generation fails as the
single call did.

**Cost:** OpenRouter stops billing on abort only for _streaming_ requests on
providers that support cancellation (openrouter.zendesk.com, "How do I cancel
a streaming request", retrieved 2026-10-16); these calls are non-streaming,
so the loser is treated as billed in full. It reports no usage, so it is
booked at the winner's token counts via `addTokenUsage` (estimated cost) —
the session total is then labelled estimated, never under-reported. Observed:
a full generation ≈ $0.002 (22.8K tokens incl. the loser estimate).

**Evidence** — race vs current code run in parallel (same provider
conditions), same 8 landing briefs × 3, one generation at a time per arm:

|                   | no race             | race                    |
| ----------------- | ------------------- | ----------------------- |
| median            | 20.4s               | **17.9s**               |
| p75 / p90 / max   | 24.4 / 26.8 / 28.4s | **19.7 / 21.4 / 24.1s** |
| judge mean (n=24) | 5.04                | 5.17                    |
| HTML median       | 81.2K               | 80.6K                   |

Winners split 13/11 (no slot bias); 0 failures, 0 regenerations in both arms.
**Not proven:** behaviour under production concurrency (the race doubles
Mercury request rate; OpenRouter returned 429 "rate-limited upstream" at
~4–6 concurrent loop generations), and whether Inception honours
cancellation for non-streaming calls (would lower cost).

## Root cause of the ~20s+ generations, and fan-out experiment (2026-10-16)

**Root cause (measured, not a code fault):** Mercury 2.5 decodes at
~80–450 tok/s per request for us — typically ~220 — against the advertised
1,107 tok/s (Artificial Analysis 72h median: 777 tok/s). Same on OpenRouter
(paid, `is_byok=false`) and Inception's direct API (`x-process-time`
confirms server-side). The homepage call writes ~4.4K output tokens, so the
first call alone is ~20–33s; at the advertised speed it would be ~4–5s. A
real-path bench run spent 32.8s of 35.4s in the raced first call, with 0
regenerations and 14ms of repair. Concurrent requests do not slow each
other (4 parallel probes each kept ~180–270 tok/s). `INCEPTION_API_KEY` is a
free-tier key ("free tier is at capacity" 429 after one call). Dev Convex
session median elapsed: ~8s (Sep 25–27) → 13–17s (Sep 28 onward).

**Experiment — `fanout` harness argument (`sitegen/fanout.ts`), NOT promoted:**
a plan call (brand, palette tokens, fonts, concept, 6–8 part outline) on
`openai/gpt-oss-120b` (OpenRouter → Cerebras, ~1.2–1.6s; two calls raced;
Mercury took 4.6–17s for the same plan and strict JSON-schema mode once
returned `null`) runs alongside `decide`, overlapping runner preflight.
Code writes `<head>` (tailwind tokens bg/fg/acc/mut/line/alt, one Google
Fonts link per family/weight). All parts are written by Mercury in
parallel against a part contract (one `<h1>` in the top part, id prefixes,
no inline handlers) and stitched in order; code wraps each part's script in
its own function scope (asked to write the IIFE, Mercury emitted `((){`).
Stragglers are hedged: once half the parts are back at T, parts still
running at 1.5×T (or 15s) get a duplicate request, first back wins.

**Evidence** — 8 landing train briefs × 2, both arms run at the same time,
Kimi-K3 judge (`loop.ts --iterations=0`, `--fanout` for the candidate):

|                            | current (race of 2) | fan-out             |
| -------------------------- | ------------------- | ------------------- |
| median                     | 27.2s               | **15.5s**           |
| p75 / p90 / max            | 52.2 / 57.6 / 62.0s | 39.4 / 48.1 / 59.5s |
| judge mean                 | 4.69                | 4.62                |
| text_legibility fails      | 4/16                | 9/16                |
| no_placeholders fails      | 5/16                | 9/16                |
| stock_role / imagery fails | 5 / 3               | 2 / 2               |

39 hedges fired across 16 fan-out generations (Mercury was slow during the
run: a solo probe measured 80 tok/s). Fan-out-specific failures in judge
evidence: low-contrast grey nav on grey header, hero copy on photos without
a scrim, counters stuck at "0", duplicated adjacent cards, empty grey boxes.

**Boundary:** a 5s target is not reachable with Mercury at its current
speed by splitting alone — the slowest part (~1.2–3K tokens) takes 5–30s.
Not tested: a faster provider/model for the parts, smaller parts (12+),
deterministic nav-contrast / scrim / counter repairs for stitched pages,
app/commerce/game categories (single shared state machine — not split).

**Fan-out regression fixes + rerun (same day, same protocol):** code-side,
fan-out path only — plan palette pushed to WCAG contrast (fg ≥7:1, mut
≥4.5:1 on bg and alt, acc ≥3:1; the failing plan's mut was ~3.4:1), opening
part's background media dimmed toward bg (opacity .45) plus a bg-coloured
text halo, the fixed nav's own surface/text pinned to the palette (the
runner's nav patch keys on the `<nav>` tag and misses a bg on a child
layer), counters authored at `0` written at their `data-count` value, and a
part contract requiring distinct items, final numbers in markup and no empty
boxes/monograms, with every part seeing the other parts' content.

|                       | current (race of 2) | fan-out             |
| --------------------- | ------------------- | ------------------- |
| median                | 19.0s               | **16.9s**           |
| p75 / p90 / max       | 32.0 / 42.3 / 66.6s | 34.0 / 38.3 / 67.3s |
| judge mean / median   | 4.56 / 4.0          | **4.81 / 5.0**      |
| text_legibility fails | 7/16                | 5/16                |
| no_placeholders fails | 8/16                | **3/16**            |
| layout / stock_role   | 8 / 4               | 7 / 6               |

Across both paired runs (n=32 per arm) fan-out was faster at the median
(27.2→15.5s, 19.0→16.9s). Tails stay Mercury-bound: the 67.3s fan-out site
had all 7 parts stall past 15s and two hedge copies take 47–50s. Cost is
~2–3× tokens ($0.0037–0.0054 vs $0.0018 estimated per generation; the
gpt-oss plan tokens are booked at the Mercury rate). Parts finish at
7–16s typically, and ~3–8s of each wall time is outside sitegen (preflight,
media, postprocess) — at ~5s that overhead becomes the next limit.
Status: harness argument only; not promoted.
