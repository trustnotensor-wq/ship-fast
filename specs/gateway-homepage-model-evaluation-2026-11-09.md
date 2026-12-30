# Gateway homepage model evaluation — 2026-11-09

## Scope and decision boundary

Compare replacements for Mercury using Vercel AI Gateway, retaining the current art-director/sitegen generation path. The target is a beautiful, usable homepage within 15 seconds; cost is secondary. This evaluation does not change the production writer selection or deploy anything.

Recommended among the tested writers: `deepseek/deepseek-v4.1-flash-1017-ultrafast`, pinned to `fireworks` through Gateway. It combined the fastest median, 18/18 completed-HTML timings under the target, and the strongest preliminary aggregate visual assessment. `deepseek/deepseek-v4.1-flash-fast` on `baseten` is the cheaper alternative with more headroom in its worst measured run, but lower visual scores. This is a bounded selection result, not proof of universal design superiority or a live 15-second SLA.

The measured boundary is `generateHomepage` through completed homepage HTML with mocked persistence. It includes brief preparation, media retrieval/screening, writing, repairs, and production HTML postprocessing. It excludes process/credential startup, real Convex persistence, response delivery, browser rendering, and background subpages. Therefore these timings establish a generation-function result, not a production click-to-usable-page SLA.

## Repeated generation evidence

Six English briefs cover commerce, dashboard, food publication, designer portfolio, brutalist agency, and hotel. Each DeepSeek finalist has three runs per brief. Preparation is regenerated; the writer model/provider is the experimental variable. Seeded `Math.random` stabilizes local surface selection but does not make model outputs deterministic or control provider-side cache state.

| Writer                                        | Gateway provider | Under 15 seconds | Median   | Worst / empirical p95 | Input / output per million tokens    |
| --------------------------------------------- | ---------------- | ---------------- | -------- | --------------------- | ------------------------------------ |
| `deepseek/deepseek-v4.1-flash-1017-ultrafast` | `fireworks`      | 18/18            | 9.207 s  | 14.082 s              | $2.40 / $9.60                        |
| `deepseek/deepseek-v4.1-flash-fast`           | `baseten`        | 18/18            | 9.6495 s | 12.569 s              | $0.60 / $2.40                        |
| `deepseek/deepseek-v4.1-flash-1017-fast`      | `baseten`        | 17/18            | 9.980 s  | 15.954 s              | $0.60 / $2.40                        |
| `meta/muse-ember`                             | `meta`           | 2/6              | 15.729 s | 17.282 s              | See retained endpoint/usage evidence |
| `alibaba/qwen3.8-27b`                         | `cerebras`       | 2/6              | 18.187 s | 60.251 s              | $0.99 / $1.49                        |

Nearest-rank p95 equals the maximum for these small samples. All 54 DeepSeek outputs were complete HTML documents, and their recorded inference requests remained inside Gateway. Successful writer response metadata confirms the requested providers. This finite sample cannot guarantee every future generation finishes within 15 seconds.

The first Qwen dashboard run attempted a direct Inception FIM repair. The harness blocked that request, so no inference was sent to that endpoint; this run is a Gateway-policy failure and is retained as a failure, not omitted. Its HTML document completed after the timeout but its screenshots showed incomplete dashboard content. Other slow/failed screening attempts remain in the evidence directory.

## Cost and visual evidence limits

Only Gateway-reported `usage.cost` is counted. Some canceled racing requests have no returned usage and may still be billed. Mean known charges are lower bounds: Ultrafast ≥$0.09843, older Fast ≥$0.02561, and 1017 Fast ≥$0.02609 per generation. Unknown charges affect 7/18, 8/18, and 4/18 runs respectively. The fourfold difference in the listed DeepSeek token prices is verified; a fourfold difference in total billed generation cost is not proven.

Initial blinded reviews covered desktop, middle, and mobile screenshots for all five production candidates. Preliminary mean visual scores were Ultrafast 7.62/10, 1017 Fast 7.45, Ember 7.40, older Fast 6.75, and Qwen 5.98. These are subjective screening scores, not a benchmark of universal design ability. Initial middle captures could precede animation settling; the finalists were recaptured after two seconds. A shared mobile navigation repair was also found to distort otherwise hidden desktop navigation, so these initial scores are not the final mobile-quality verdict.

The current 1017 Fast writer was included in the same production-path comparison. Historical world-engine quality, languages beyond English, real persistence, live application readiness, and background multi-page generation are not established by these trials.

## Gateway routing corrections

| Path                       | Change                                                                                                                                                    | Verification                                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Stock-photo screening      | Existing multimodal request now uses Gateway and `AI_GATEWAY_API_KEY`.                                                                                    | Successful Gateway vision responses retained in production runs; image requests are not replaced by text-only writer overrides. |
| Optional photo-query gloss | Reuses `AI.call` with Gateway model `openai/gpt-oss-120b`, preserving limits, validation, timeout, and fail-open behavior.                                | Source inspection; the optional fallback was not independently forced live.                                                     |
| Masked-region repair       | Reuses `AI.call` and the current writer model; insertion-only contract, 2,048-token default, five-second timeout, and null-on-failure behavior.           | Live Gateway check returned `a + b` in 430 ms; the stitched JavaScript parsed and `sum(2, 3) === 5` passed.                     |
| Evaluation harness         | Pins writer provider with `gateway.only`, retains original preparation/vision routing, records reported final provider, and blocks non-Gateway inference. | Offline assert-based self-check and retained live request/response evidence.                                                    |

Chat-based masked-region repair is not native Mercury bidirectional infill. Existing callers still validate repaired output and retain their repair/regeneration handling. No behavior flags, new credentials, dependencies, or alternate production engine lane were introduced.

## Shared mobile repair and final preview checks

The injected narrow-viewport runtime revealed authored-hidden desktop links without protecting their surrounding header layout. This squeezed logos and action labels into columns of letters. The correction locates the actual containing flex row, keeps branding/actions readable, and moves multi-link navigation to its own full-width scroll row. It retains the existing authored-toggle exemption. An initial host-only attempt missed a nested flex row; a second attempt collapsed the nav slot to zero width. Both were rejected by browser checks before the final wrapping-row change.

Three retained pages were checked at 390 px: Ultrafast hotel, Ultrafast store, and older Fast store. Actual DOM assertions passed: page widths stayed at 375 px within the 390 px viewport; navigation slots measured 327, 335, and 343 px and retained all four/three/three links. Screenshots confirm readable header labels. Original measured HTML is untouched; `corrected/` copies replace only the embedded narrow-viewport runtime, with source/output hashes in `corrected-manifest.json`.

The comparison viewer provides both finalists plus the current 1017 Fast writer across all six briefs. The browser kept the benchmark tab backgrounded, which can throttle entrance animations. Static layout/header evidence and the initial visual reviews are retained, but foreground animation behavior and a complete post-fix visual re-score are **Not proven**. Older Fast's store cart was exercised with size selection and add-to-cart; this is not exhaustive interaction coverage across all pages. The iframe sandbox intentionally denies same-origin access, so the parent cannot inspect their documents; HTTP responses and selector-to-preview URLs were checked separately.

## Evidence locations

Evidence root: `.forge/model-evidence-2026-11-09/`.

- `final-metrics.json`: exact per-model metrics, per-run paths, and reported providers.
- `production/`: original HTML, sanitized Gateway bodies, usage, source hashes, screenshots, and logs.
- `briefs.json`: exact six briefs.
- `production-progress.json` and `repeat-progress.json`: all measured outcomes, including failures.
- `blind-production-review-1.json`, `blind-production-review-2.json`, and `production-quality-decoded.json`: original blinded assessments and model mapping.
- `settled-capture-progress.json`: two-second recapture evidence.
- `fim-smoke.json`: live Gateway masked-region repair proof.
- `mobile-runtime-verification.json`: three browser DOM assertions and retained screenshots.
- `comparison.html`: offline-capable side-by-side viewer; also served locally at `http://127.0.0.1:7441/comparison.html` during review.
- `comparison-verification.json`: comparison selector and preview URL checks.
- `final-source-fingerprints.json`: final reviewed source, including the stock screen and FIM files omitted from early per-run fingerprint lists.

## Decision — 2026-11-10

Mercury could no longer generate: the Inception key answered 402 "Free tier limit reached" and OpenRouter answered 404 for `inception/mercury-3` (the same delisting broke 100% of live generation, PR #534). The writer moves to Vercel AI Gateway.

### What we tried

| Option                                            | Result                                                                                                                                                                                     | Outcome                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Keep Mercury (Inception direct, then OpenRouter)  | 402 free tier exhausted; 404 delisted                                                                                                                                                      | ❌ Dropped                                       |
| `deepseek-v4-flash-0731` on Runware               | 23.4–28.2 s per site (writer 18.2–22.7 s, 5,000–6,800 tokens at 276–300 tok/s); $0.0021–0.0027 per site; rated 6.25/10, 6.9 after the surface-language change                              | Kept as the fallback and the cheap flag option   |
| 0731 replayed on DigitalOcean                     | 370 tok/s alone (19.3 s), 252 tok/s with 6 concurrent                                                                                                                                      | ❌ Not enough faster to justify another provider |
| `deepseek-v4.1-flash-1017-ultrafast` on Fireworks | Fastest median here (9.2 s); $2.40 / $9.60 per million tokens                                                                                                                              | ❌ Same speed as 1017 Fast at 4× the price       |
| `deepseek-v4.1-flash-1017-fast` on Baseten        | 12.0–14.9 s per site (writer 8.0–10.0 s); 1,466–1,495 tok/s after the first token, first token 0.35–0.39 s; 11,000–19,000 tokens (longer pages); $0.060–0.078 per site; rated about 7.4/10 | ✅ Chosen                                        |
| Parallel fan-out of page parts                    | 1,456–1,697 tok/s combined in the harness                                                                                                                                                  | Not shipped; harness-only (`--fanout`)           |
| Streaming or prompt caching                       | No measurable gain on a 20 s budget                                                                                                                                                        | ❌ Dropped                                       |
| Prompt edits to the art director                  | 15 edits never beat noise (2026-10-16 loop)                                                                                                                                                | ❌ Not retried                                   |

Speeds come from `scripts/bench/bench-sitegen.ts` and direct gateway replays on 2026-11-09/10. The bench reports race usage for 2 calls, so per-site tokens are halved after removing preparation output. Ratings are one reviewer's 0–10 judgment of 4 sites each (bakery, hotel, SaaS, architecture portfolio). The Mercury baseline (6.1/10) comes from saved sites with different briefs, because Mercury could no longer run.

### What shipped

| Change                                                                                                                                                                                                      | Where                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Writer, brief anchor and pricing use `deepseek/deepseek-v4.1-flash-1017-fast` on Baseten                                                                                                                    | `sitegen/ai.ts`, `sitegen/cinematic.ts`, `server/generation-runner.ts`, `server/brief-anchor.ts`, `ship-fast-engine/src/llm/utils.ts` |
| Admin flag `generation.mercuryModel` keeps its key and becomes "Writer Model": 1017 Fast (default) or 0731 (`deepseek/deepseek-v4-flash-0731`); a stored Mercury id falls back to the default               | `convex/lib/feature_flags.ts`, `convex/lib/flagRegistry.ts`, `server/mercury-model.ts`                                                |
| One fallback to plain `deepseek/deepseek-v4.1-flash-1017` (any provider) after a call's retries fail; friendly error text (ported from PR #534). The first cut named a non-existent 0731 id (`v4.1`); fixed | `sitegen/ai.ts`                                                                                                                       |
| Variety: the forced wobbly radius and hard shadow on every site are replaced by 6 surface languages picked at random per generation (curved-card rules 2–8 → 0 and hard shadows 6–11 → 0 across 4 sites)    | `sitegen/cinematic.ts`                                                                                                                |
| A product name drawn twice (model caption over the runtime name tile) is hidden: 6 → 0 duplicate panels on the bakery site                                                                                  | `sitegen/runtime.ts`                                                                                                                  |

### Trade-offs and open items

| Item                    | Status                                                                                                                                                                                                                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cost                    | About 25–30× more per site than 0731 ($0.060–0.078 vs $0.0021–0.0027); the 2-call race bills both calls. The flag switches back without a redeploy                                                                                                                                                                    |
| Known visual issues     | SaaS footer wordmark overlaps its columns; a hotel hero has a stray grey band; several sites still use cream backgrounds. Not fixed                                                                                                                                                                                   |
| Mobile                  | Not checked for these 4 sites                                                                                                                                                                                                                                                                                         |
| Deployed containers     | `AI_GATEWAY_API_KEY` was in Infisical but missing from every Dokploy app, so the first staging run failed (401). Appended to staging and prod (no other key changed)                                                                                                                                                  |
| Team gateway allowlist  | Team `liviogamas-projects` admits only plain `deepseek-v4.1-flash-1017`. Baseten is not enabled, so `1017-fast` is served as plain 1017 at about 150 tok/s (staging site: 87 s writer, $0.037). `v4-flash-0731`, `gemini-3.1-flash-lite` (photo screen, non-Latin writer, brief anchor) and `gpt-oss-120b` answer 403 |
| Live staging generation | 2026-11-10: session `kh72jmdmp952wkbsgmzjyhe4c98hznjq` reached `preview_ready` with 1017 (90 s end to end)                                                                                                                                                                                                            |

This document records observed evidence without changing existing product acceptance criteria.
