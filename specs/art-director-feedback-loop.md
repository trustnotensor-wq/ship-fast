# Art-Director Feedback Loop — judge-driven prompt self-improvement

**Status:** playground (`scripts/art-director-loop/`), proven mechanically;
**no prompt edit promoted** — 15 measured edits across 4 runs, none survived
confirmation (see Evidence). The deterministic media fixes it surfaced are in
the product. Created 2026-10-16.

## What it does

An offline loop that uses the LLM vision judge (Kimi K3) to improve the
art-direction part of the sitegen system prompt:

1. **Generate** each training brief through the real production path
   (`runPlaygroundGeneration`, persistence mocked, background work off).
2. **Capture** up to three 1280×800 screens of the whole page in Browserless
   (scroll-reveal sections painted first — `judge-frames.ts`).
3. **Judge** with judge v2 (`llm-vision-judge.ts`, canonical directive ids).
4. **Target** the directive with the highest fail rate (fail = 1, warn = 0.5)
   among the current entry's results. Only sites sitegen actually routed to
   the loop's `--category` count (the category is an LLM decision).
5. **Edit** — Kimi rewrites ONE field (`hero` / `activate` / `suppress`) of
   that rubric category entry (`CATEGORIES` in `sitegen/rubric.ts`), seeing
   fresh findings first, then the 118 historical judgments, and the edits
   already rejected for that directive.
6. **Screen** — the candidate entry and a fresh run of the current entry are
   evaluated on the same briefs. Pass = target fail rate drops ≥ 0.15
   (absolute) AND mean score drops by no more than 0.25.
7. **Confirm** — a screen pass is re-run on fresh sites and must pass again
   on the pooled samples (guards against lucky draws).
8. **Holdout** — the accepted entry vs the committed one on 6 briefs of the
   same category never used for training, with per-directive fail rates.

Candidate entries reach the model through the explicit `categoryOverrides`
harness argument (`runPlaygroundGeneration` → `generateSite`), which replaces
fields of `CATEGORIES[cat]` for that run only; production never passes it.
The chosen category is exposed as `sitegenCategory` in the composition spec.
**Promotion** = a reviewed commit writing the accepted text into `rubric.ts`
with a ledger row (run dir, train/holdout deltas). The loop never edits the
product itself. Brief sets per category: `briefs.ts` (from
`classify-briefs.ts`: landing 38 · app 20 · commerce 19 · content 9 of 90).

## Commands

```bash
# all judgments ever stored (dev/staging/prod Convex, read-only) + screenshots
bun scripts/art-director-loop/export-judgments.ts --env=all
# category of each bench brief (sitegen's real decision)
bun --env-file=.env.local scripts/art-director-loop/classify-briefs.ts
# smallest unit: one brief, no rounds
bun --env-file=.env.local scripts/art-director-loop/loop.ts --iterations=0 --only=yoga
# full run on one category
bun --env-file=.env.local scripts/art-director-loop/loop.ts --category=landing --iterations=4 --samples=2 --holdout
```

Flags: `--provider=wafer|moonshot` (default wafer Kimi-K3: the Kimi coding
key has a 5-hour quota a loop exhausts), `--target-drop`, `--mean-tolerance`,
`--overrides=<json>` (start entry), `--only=<brief id>`, `--out=<dir>`.
Generations retry OpenRouter 429s (Mercury is "temporarily rate-limited
upstream" under loop load; ~15% of loop generations hit it).

## Data

`data/judgments.jsonl` (gitignored — carries dev/staging briefs): 118
judgments — dev 21, staging 7, bench baseline 90; **prod 0** (the judge never
stored a row on prod). Images: 26 Convex screenshots under `data/images/`.

## Evidence (2026-10-16)

| Run | Design                                                                              | Outcome                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | rewrite all 8 rules / round, mean score only                                        | r2 accepted at +0.60, re-measured −0.83 next round; holdout −0.13. **Lucky draw.**                                                                                                                    |
| 2   | one rule / round, target-directive metric, confirm stage; rules via request context | 1 accepted (`onerror` image fallback): train placeholder fail rate 0.64 → 0.37, mean 3.72 → 4.04. Holdout mean +0.43 but **target rate 0.50 → 0.57** and photo duplication 0.25 → 0.71. Not promoted. |
| 3   | as run 2, rules via **system prompt** (`ART_DIRECTION_RULES` hook)                  | 0/4 accepted. r1 layout rule passed screen (0.62 → 0.42) but failed confirm (pooled 0.52, < 0.15 drop); r2 layout, r3–r4 craft flat (±0.02). Final rule set empty; nothing promoted.                  |

| 4 | edit ONE field of the `landing` category entry; 8 landing briefs × 2 | 0/4 accepted. Scrim DO rule made text legibility worse (0.71 vs 0.59); DON'T contrast rule 0.47 vs 0.57 (below the 0.15 bar); two layout edits flat (0.53/0.59 vs 0.53). |

Observations:

- Same rules, re-run: train mean ranged 3.75–4.58 (n=12). Whole-site mean
  cannot detect a +0.5 change at this sample size; per-directive fail rates
  can.
- Request-context rules are followed only when concrete code (`onerror`
  handlers 15 vs 0); scrim / min-height rules left the HTML unchanged
  (6 vs 6 scrim gradients). Hence the system-prompt channel — but there too
  structural rules barely moved the HTML (asymmetric-hero rule: rotations 4
  vs 3, col-spans 26 vs 27): appended rules lose to the per-category HERO
  PATTERN / DO / DON'T already in `rubric.ts`.
- Several top failures are deterministic, not prompt-fixable: brand extracted
  from sentence openers ("Include", "Replace" logos — fixed in
  `extractBrandCandidate`), models inventing image URLs for named entities
  (broken artist/instructor photos), off-subject stock (phone screenshots for
  an interior-design app).

**Not proven:** any production quality gain from a promoted rule; human
agreement with the judge.

## Deterministic fixes the judgments surfaced (in product)

The judge's top `no_placeholders` / `imagery_integrity` / `stock_role`
failures traced to code, not prompt:

- **Broken images** — the model writes `img: "none"` (and media enforcement
  neutralises unsupplied stock literals to `"none"`); the CSP blocks invented
  URLs. `image-fallback-runtime.ts` swaps any empty/`none`/failed `<img>` for a
  supplied photo not yet on the page, else a gradient initials tile. Verified
  by re-rendering a broken festival page: 4 broken icons → 3 photos + 1 tile,
  no duplicates.
- **Off-subject stock** — retrieval returned 4 unscored photos; the query was
  prefixed "hero banner" and kept clauses ("…app where users"); one brief got
  0 photos; a Tamil dance-academy brief was glossed to "online language
  academy". Now: 8 per provider, `stock-relevance.ts` drops UI/screenshot and
  off-subject photos only while ≥4 on-subject remain, shorter-query fallback on
  0 results, "hero banner" stripped, `where`/`so that` clauses cut, gloss asked
  for the visible activity/art form. Verified on live retrieval: 0 → 8 photos
  (interior-design app), gloss "bharatanatyam academy classes".
- **Bogus brand names** — see commit 187bb88db.

A/B on 8 landing briefs (control worktree with the fixes neutralised):
batch 1 (n=12/13) mean 4.17 → 4.85; batch 2 (n=24/24) 5.54 → 5.00. Pooled the
score effect is **not distinguishable from noise**; broken-image icons are
gone (verified visually), but the judge also fails initials tiles ("no dish
photo"), and screenshot timing sometimes catches large photos still loading.
**Not proven:** a judge-score gain from the media fixes.
