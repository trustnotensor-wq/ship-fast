# LLM Vision Judge — vision judgement of generated previews

**Status:** Implemented 2026-10-08; live on staging 2026-10-09 (judge replied in
Slack thread, row stored).
**Evidence boundary:** typecheck + lint clean; pricing seed done on dev + staging +
prod (2026-10-09: staging/prod 13 rows inserted, dev complete). Staging runtime
defect fixed same day: Dokploy staging app env was missing `MOONSHOT_API_KEY` /
`WAFER_API_KEY` (present in Infisical but never injected) — synced and redeployed.
First live judge reply scored 3.0/10 on moonshot/k3; cost showed "unpriced (no
catalog row)" because the `modelPricing` seed had not run on staging — now seeded.

## What it does

After a generation completes and the "Generation Completed" Slack notification
is sent, a fire-and-forget step on the server:

1. Reuses the same preview PNG that was captured for the Slack image (one
   Browserless capture, two consumers).
2. Sends it with the user's brief to a vision model, judged against the
   art-director directives from the engine's system prompt (text-over-imagery
   scrim, aspect-ratio/object-fit, no placeholders, stock-as-supporting-only,
   no photos for data tools, craft, brief adherence).
3. Persists the verdict in Convex (`llmVisionJudges`): score 0–10, per-directive
   findings (`pass`/`warn`/`fail`), a suggested system-prompt adjustment,
   token usage, and the **computed cost** with the pricing rates snapshotted.
4. Replies **in the Slack notification thread** with score, top findings,
   suggestion, model, and cost.

Analysis-only: every failure path is logged (`vision_judge_skipped` /
`vision_judge_failed`) and never affects the generation result. The judge
simply does not run when the Slack image failed to capture.

## Configuration (admin flags panel, per environment)

- `llmVisionJudge.provider` — select (segmented control): `off` | `moonshot` |
  `wafer`. Default `moonshot`. `off` disables the judge entirely: the
  post-generation step reads `enabled: false` from `getLlmVisionJudgeConfig`,
  logs `vision_judge_skipped` (`reason: disabled`), and makes no model call,
  no `llmVisionJudges` row, and no Slack reply.
- `llmVisionJudge.model` — select (dropdown), options follow the selected
  provider: moonshot → `k3` (default), `k3-256k`; wafer → `GLM-5.3-Flash`,
  `Kimi-K3`, `DeepSeek-V4.1-Flash`. A stored model that does not belong to the
  current provider falls back to the provider's first model. The server
  validates again at read time (`getLlmVisionJudgeConfig`).

> **Naming deviation (2026-10-08):** the requested moonshot ids
> (`kimi-k3`, `kimi-k2.7-code-highspeed`, `kimi-k2.7-code`) are not served by
> the team Moonshot key's endpoint. The key (`sk-kimi-…`) authenticates only
> against the Kimi coding platform (`api.kimi.ai/coding/v1`), which serves
> `k3` and `k3-256k` (verified via `/models` and a live vision call). The
> catalog uses the real ids.
>
> **Path back to the requested ids:** they ARE the official Kimi _platform_
> ids (api.moonshot.ai, key from platform.kimi.ai) with published USD pricing
> (platform.kimi.ai/docs/pricing/chat, retrieved 2026-10-08): `kimi-k3`
> $3.00/$15.00 (1M ctx), `kimi-k2.7-code` $0.95/$4.00 (262K),
> `kimi-k2.7-code-highspeed` $1.90/$8.00 (262K). The coding key 401s there,
> so switching requires a platform API key, then flip `MOONSHOT_BASE_URL` in
> `llm-vision-judge.ts` to `https://api.moonshot.ai/v1` and restore the ids in
> `LLM_VISION_JUDGE_MODELS`. Pricing rows for all three platform ids are already
> seeded. `k3-256k` (coding-only variant) has no published pricing.

## Pricing

- `modelPricing` table: per-1M-token catalog seeded from the team price sheet
  via `scripts/seed-model-pricing.ts` (insert-only, never overwrites dashboard
  edits). Seeded rows include `Kimi-K3` and its Kimi-platform alias `k3`
  ($3.00 / $15.00 / cache $0.30, 1M context).
- Cost is computed at store time inside the `storeLlmVisionJudge` mutation and
  snapshotted onto the critique row (`costUsd`, `inputPer1M`, `outputPer1M`).
- **Known gap:** `k3-256k` has no price sheet entry — critiques on it store
  `costUsd: undefined` and the Slack reply shows `unpriced (no catalog row)`
  until a row is added (dashboard or a follow-up seed).

## Credentials

- `MOONSHOT_API_KEY` — added to Infisical dev/staging/prod 2026-10-08.
- `WAFER_API_KEY` (`wfr_ba31066f…`) — existed in dev; added to staging/prod
  2026-10-08.
- Base URLs are consts in `src/features/generation/server/llm-vision-judge.ts`
  (moonshot `https://api.kimi.ai/coding/v1` — the team key 401s on
  api.moonshot.ai; verified against the Kimi coding platform,
  wafer `https://pass.wafer.ai/v1`).

## Files

- `src/features/generation/server/llm-vision-judge.ts` — provider dispatch, rubric,
  response parsing (validated, no casts).
- `src/features/generation/server/vps-generation-handler.ts` — wiring in the
  post-success fire-and-forget block.
- `convex/lib/feature_flags.ts` — flag keys, model catalog, validated reader.
- `convex/lib/flagRegistry.ts` + `src/features/admin/components/AdminFlagsPage.tsx`
  — registry entries, dropdown rendering, dependent option resolution.
- `convex/featureFlags.ts` — `getLlmVisionJudgeConfigQuery` (server-secret or admin).
- `convex/schema/generation.ts` — `llmVisionJudges` + `modelPricing` tables.
- `convex/sessions.ts` — `storeLlmVisionJudge` mutation (ownership-guarded, priced).
- `convex/model_pricing.ts` — price sheet seed + `priceModelCall`.
- `convex/lib/slack_notifications_shared.ts` — `threadTs` support (delivery
  metadata only; payload bodies unchanged), `llmVisionJudgeEvent` builder.
- `scripts/seed-model-pricing.ts` — catalog seed runner.

## Decisions log

- Judge the **screenshot of the generated site** (the image sent to Slack), not
  individual stock photos — ShipFast does not AI-generate images; the rendered
  result is what reflects prompt quality. Mirrors the existing flywheel
  `visionScore` pattern.
- Thread reply reuses the shared notification builder/template — no new Slack
  body format; `thread_ts` is passed as delivery metadata.
- Pricing lives in the DB (editable without deploy) with per-row snapshots for
  historical accuracy.
- Model/provider are admin flags (not env vars, not code consts) because the
  user asked for runtime switching across three environments.

## Judge v2 — accuracy audit and fixes (2026-10-16)

**Status:** implemented on branch `feat/generation-quality-baseline`; not yet
deployed. Supersedes step 1 of "What it does" (the judge no longer reuses the
Slack PNG as its primary input).

### Audit of v1 (evidence)

- **Repeatability:** 14 baseline screenshots × 4 runs (moonshot/k3) → mean
  per-image score SD 0.40, max spread 2. Stable enough to rank.
- **Agreement with a reference reviewer** (Claude reading the same PNGs,
  8–11 images, not a human panel): MAE 0.71–0.82, bias **+0.71** (v1 scores
  higher). Missed dark-on-dark nav text, text colliding with headlines; scored a
  generic dark KPI dashboard 8/10.
- **Structural defects:**
  - judged only the 800×500 first screen → most `brief_match` fails were
    "section not visible", an artefact of the capture;
  - free-text directive names (`Brief match` / `brief-match` /
    `matches-brief`…) → per-directive counts could not be aggregated;
  - `max_tokens: 800` + 500-char brief truncation;
  - the custom-cursor ring at screen centre was sometimes reported as a glyph
    artefact;
  - 27/121 baseline rows were `http_403`: the Kimi coding key's **5-hour usage
    quota** (`access_terminated_error`), 4 were unparsed.

### v2 changes

- Canonical directive ids `JUDGE_DIRECTIVES` (`text_legibility`,
  `layout_integrity`, `imagery_integrity`, `no_placeholders`, `stock_role`,
  `data_tool_no_photos`, `craft`, `brief_match`); legacy labels are mapped by
  `normalizeDirective` (unknown → `other`).
- Explicit checks for low-contrast text, overlap/clipping (incl. cards cut at
  the right edge), empty voids, unsubstituted tokens; cursor ring ignored.
- Calibration ladder + caps (one fail caps at 6, two at 4); templated layouts
  cap `craft` at warn.
- Input: up to 3 full-width 1280×800 screens of the whole page
  (`captureJudgeFrames` → one Browserless full-page capture after a
  scroll-reveal walk, split with pngjs; `judge-frames.ts`). The 800×500 Slack
  thumbnail is the fallback only. Slack and gallery images are unchanged.
- `max_tokens` 2000, brief up to 1500 chars; `suggestion` must be a general
  rule, not brief-specific.

### v2 evidence (single-frame, on the same baseline PNGs)

|                                    | v1 (moonshot k3) | v2.2 (wafer Kimi-K3)                |
| ---------------------------------- | ---------------- | ----------------------------------- |
| judged / 121                       | 90               | **121**                             |
| mean score                         | 4.39             | 5.31 (incl. 31 previously unjudged) |
| run-to-run mean abs diff (14 imgs) | ~0.5–0.9         | **0.21–0.5**                        |
| bias vs reference reviewer         | +0.71            | +0.43                               |
| dark KPI dashboard (ops center)    | 6–8              | 5–6                                 |

Results: `scripts/bench/results/baseline-121-judge-v2.json`.
**Not proven:** production behaviour of `captureJudgeFrames` (verified only in
the playground capture path with the same frame/split code), human-panel
agreement.

### Provider recommendation (decision pending)

The default `llmVisionJudge.provider=moonshot` uses a subscription key with a
5-hour quota; any batch exhausts it. Wafer serves the same Kimi-K3 with vision,
honours temperature 0.2, and answered 100% of 121 requests. Switching the admin
flag default to `wafer` / `Kimi-K3` needs user approval.
