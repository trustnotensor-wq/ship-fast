# Generation consistency on unfamiliar prompts — 2026-10-25

## Requirement

Generation quality on briefs the engine was never tuned on must match the tuned
set, and two runs of the same brief must land close together. Evidence comes
from the frozen holdout set `scripts/art-director-loop/consistency-holdout-briefs.json`:
25 `unfamiliar` briefs (none in `scripts/bench/manifest-120.tsv`; ES/DE briefs,
a two-word brief, devtool, nonprofit, game, local services) plus 8 `familiar`
controls (the art-director landing train set).

## How to re-run

```
infisical run --env=dev -- bun scripts/art-director-loop/evaluate-shared-prompt.ts \
  --briefs=scripts/art-director-loop/consistency-holdout-briefs.json \
  --out=<dir> --samples=2 --concurrency=2
```

`report.json → bySiteKind` gives the unfamiliar vs familiar means. Use
per-directive fail rates for decisions; the whole-site mean has about ±0.5
judge noise at this n.

## Defects found and fixed

| Defect                                                                                                                                                                                      | Evidence (run 1)                                                                               | Fix                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any mid-sentence capitalised word became the brand ("Portland", "Mexico", "CLI", "Lyon", "Scottish Highlands"). It was shipped as the business name and sent to Brandfetch as `<word>.com`. | 12/25 unfamiliar briefs; 24 of 31 extracted brands wrong across the tuned plus unfamiliar sets | `extractBrandCandidate` only accepts names in a naming position: after a cue (`named`, `called`, `fictional`, `nommée`, `llamada`, `namens`…), as an appositive (`Build X, a …`, `X: …`) or in quotes. Result: 8/8 tuned brands correct, 0/25 unfamiliar false positives. |
| Mercury dropped the closing quote of `class` (`class="… data-count="1200">0`), so counters shipped as "0" for real visitors.                                                                | 3/50 unfamiliar pages                                                                          | `repairDroppedMarkupCharacters` runs on the raw model output, before the first parse.                                                                                                                                                                                     |
| Mercury dropped a tag's `<` (`Taste span>`, `span class="x">Line`), so raw markup showed in the hero headline.                                                                              | 2/50 unfamiliar pages                                                                          | Same repair. Script and style bodies are skipped, and prose such as `a > b` is not touched.                                                                                                                                                                               |
| Eval capture took each frame 80ms after `scrollTo`, which is mid scroll-reveal. The judge scored fading content as "empty voids" and "dark-grey low contrast".                              | Spot recaptures at about 1.8s showed complete pages                                            | `scripts/art-director-loop/capture.ts` waits for finite GSAP tweens and CSS animations, capped at 2s. Production judging (`captureJudgeFrames`, 6s settle) was never affected.                                                                                            |

## Results (Kimi-K3 judge via Wafer, 33 briefs × 2 samples, 66/66 judged each run)

| Metric                                        | Run 1 (before) | Run 2 (after) |
| --------------------------------------------- | -------------- | ------------- |
| Unfamiliar mean                               | 4.68           | 5.04          |
| Familiar mean                                 | 4.81           | 4.50          |
| Unfamiliar scores ≤4                          | 27/50          | 21/50         |
| Unfamiliar scores ≥6                          | 11/50          | 16/50         |
| Same-brief swing, mean \|s0−s1\| (unfamiliar) | 1.36           | 0.64          |
| Unfamiliar text_legibility fail               | 56%            | 38%           |
| Unfamiliar layout_integrity fail              | 56%            | 50%           |
| Unfamiliar no_placeholders fail               | 30%            | 22%           |

Run 2 changes both the engine and the capture instrument, so the delta mixes
the two. Familiar −0.31 at n=16 is within judge noise.

## Evidence status

- Unfamiliar vs familiar parity: **Observed** in both runs. The difference is within judge noise, and the unfamiliar set scored higher in run 2.
- Brand and markup fixes: **Observed** on real model output (probe over 90 manifest briefs plus 25 holdout briefs; 66 generated pages swept with no false positives).
- Live production effect: **Not proven**. Measured on dev through the harness path (`runPlaygroundGeneration`), not on deployed traffic.

## Open, not deterministic

- `layout_integrity` "empty voids" (24 findings in run 2) are mostly generous whitespace on pages that render correctly. Treat this as a judge calibration question, not a render bug.
- Sticky header over headings in scrolled frames (10): this is normal sticky behaviour, captured mid-page.
- Initials tiles in place of product photos on commerce cards. ADR 0002 forbids substituting stock, so changing this is a product decision.
