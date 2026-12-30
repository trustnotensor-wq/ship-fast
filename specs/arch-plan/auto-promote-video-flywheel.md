# Auto-Promote Video Flywheel — Implementation Complete

## The Flywheel

```
Free generations (no auth) all day
        │
        ▼
(prompt, result) pairs stored on server
        │
        ▼
Dwell-time telemetry on each published output
        │
        ▼
Above threshold (3+ samples, 30s+ median) → "validated as good"
        │
        ▼
Convex cron (daily 17:00 UTC) picks best validated, unposted session
        │
        ▼
Creates a video job (queued) in Convex
        │
        ▼
VPS render worker polls for queued jobs → renders Remotion video
        │
        ▼
Posts MP4 to LinkedIn (or dry-run: renders + logs only)
        │
        ▼
Drives traffic → more generations → more data → better picks → more posts
```

## What Was Built

### Phase 0 — Remotion Video Composition ✅

**Files:**

- `packages/ship-fast-video/src/GenerationShowcase.tsx` — 15s, 1920x1080, 4 phases:
  1. Prompt card (0-3s): typing animation with cursor, terminal-style window
  2. Building sections (3-9s): staggered slide-in of site sections with progress bars
  3. Final reveal (9-13s): browser mockup showing the generated site
  4. Watermark/CTA (13-15s): "Built with Ship Fast" + ship-fast.ai
- `packages/ship-fast-video/src/Root.tsx` — Remotion composition registration
- `packages/ship-fast-video/src/index.ts` — Remotion entry point

**Verified:** Rendered 2 MP4s (spike + workspace), 1.1MB, 15.6s render time on Mac.

### Phase 1 — Dwell-Time Telemetry ✅

**Files:**

- `convex/schema/telemetry.ts` — 3 new Convex tables:
  - `dwellEvents` — raw anonymous dwell events (sessionId, dwellMs, visitorHash, isOwner)
  - `dwellAggregates` — per-session aggregates (sampleCount, medianDwellMs, p75DwellMs, validated)
  - `videoJobs` — render/post jobs (status, videoUrl, linkedinPostUrn, caption, dryRun)
- `convex/schema.ts` — added `telemetryTables` import
- `convex/telemetry.ts` — Convex mutations/queries:
  - `recordDwell` — inserts event + recomputes aggregates + sets validated flag
  - `getValidatedSessions` — query for validated, public sessions
  - `getBestUnpostedSession` — internal query, picks best validated session without a video job
  - `createVideoJob` / `updateVideoJob` / `getPendingVideoJobs`
- `src/routes/api/telemetry.dwell.ts` — TanStack Start API route
- `src/features/telemetry/server/dwell-handler.ts` — request handler, calls Convex mutation
- `src/features/telemetry/client/dwell-beacon.ts` — client beacon:
  - Fires on `visibilitychange` (hidden), `pagehide`, `beforeunload`
  - Uses `navigator.sendBeacon` (survives page unload)
  - Anonymous visitor hash via sessionStorage (no PII)
  - 2s minimum dwell to filter noise
- `src/features/dashboard/components/SessionPreviewPage.tsx` — injected `initDwellBeacon` useEffect

**Thresholds:** 3+ non-owner samples, 30s+ median dwell → validated.

### Phase 2 — Video Render Pipeline ✅

**Files:**

- `packages/ship-fast-video/src/render-pipeline.ts` — programmatic render:
  - `renderGenerationVideo(props)` → bundles Remotion → renders MP4
  - Caches the bundle for subsequent renders
  - CLI entry point: `bun run src/render-pipeline.ts [JSON_PROPS]`
- `packages/ship-fast-video/src/render-worker.ts` — VPS worker:
  - Polls Convex for queued video jobs every 30s
  - Renders via Remotion, posts to LinkedIn (or dry-run)
  - Updates job status in Convex

**Verified:** Render pipeline produces MP4 from workspace package in 15.6s.

### Phase 3 — LinkedIn Auto-Post ✅

**Files:**

- `packages/ship-fast-video/src/linkedin-client.ts` — full LinkedIn video post flow:
  - `postVideoToLinkedIn(config, videoBuffer, commentary, title)` — 5-step flow:
    1. Initialize upload → get pre-signed URLs
    2. PUT binary chunks (no auth header on PUT)
    3. Finalize with ETags
    4. Poll until `AVAILABLE`
    5. Create post with video asset
  - `generateCaption(prompt, siteUrl, brandName)` — caption template
- `convex/autoPromote.ts` — Convex action orchestrator:
  - Finds best validated unposted session
  - Creates a video job (queued)
  - VPS worker picks it up and processes
- `convex/crons.ts` — daily cron at 17:00 UTC (dry-run mode by default)
- `.env.example` — added `LINKEDIN_ACCESS_TOKEN` and `LINKEDIN_PAGE_ID`

**Dry-run mode:** ON by default. Video renders + caption is logged, but nothing is posted to LinkedIn. Flip `DRY_RUN_DEFAULT` in `convex/autoPromote.ts` or pass `{ dryRun: false }` to the cron to go live.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     CONVEX (database)                        │
│                                                              │
│  sessions ──── dwellEvents ──── dwellAggregates              │
│     │              │                  │                      │
│     │         (recordDwell)      (validated = true)          │
│     │                                     │                  │
│     │                              getBestUnposted           │
│     │                                     │                  │
│     └────────────────────────── videoJobs                   │
│                                    │                         │
│                              (queued → rendering →           │
│                               rendered → posted)             │
└────────────────────────────────────┬─────────────────────────┘
                                     │
                          ┌──────────┴──────────┐
                          │  Convex Cron         │
                          │  (daily 17:00 UTC)   │
                          │  runAutoPromote      │
                          └──────────┬──────────┘
                                     │ creates job
                                     ▼
┌─────────────────────────────────────────────────────────────┐
│                   VPS RENDER WORKER                          │
│                   (exodus or local)                          │
│                                                              │
│  Polls Convex (30s) → finds queued job →                     │
│  Remotion render → MP4 → LinkedIn post → updates job         │
│                                                              │
│  packages/ship-fast-video/src/render-worker.ts               │
└─────────────────────────────────────────────────────────────┘
```

## How to Activate (Step by Step)

1. **Run Convex dev** to generate types + push schema:

   ```bash
   bun run dev
   ```

   This creates the new tables (`dwellEvents`, `dwellAggregates`, `videoJobs`).

2. **Dwell telemetry starts immediately** — visitors to generated sites will
   send anonymous dwell events via the beacon. No config needed.

3. **Wait for validated sessions** — once a session has 3+ visitors with 30s+
   median dwell, it's marked validated.

4. **Set up LinkedIn** (when ready to go live):
   - Create a LinkedIn app at https://www.linkedin.com/developers/apps
   - Request Community Management API product (requires review)
   - Get OAuth2 token with `w_organization_social` scope
   - Set `LINKEDIN_ACCESS_TOKEN` and `LINKEDIN_PAGE_ID` env vars

5. **Start the VPS render worker**:

   ```bash
   # On exodus (or locally for testing)
   CONVEX_URL=<your-convex-url> bun run packages/ship-fast-video/src/render-worker.ts
   ```

6. **Dry-run first** — the cron runs in dry-run mode by default. Check the
   Convex logs to see which sessions are selected and what videos/captions
   are produced.

7. **Go live** — flip `DRY_RUN_DEFAULT` to `false` in `convex/autoPromote.ts`
   and redeploy Convex.

## What's NOT Done (Future Work)

- **Real site sections in video** — currently `parseSectionsFromPrompt` generates
  mock sections. Should fetch actual `siteSpecs` from Convex for accurate section
  labels.
- **Screenshot in video** — the final reveal phase uses a mock browser. Should
  capture a real screenshot of the deployed site via Browserless.
- **LinkedIn OAuth flow** — currently requires a pre-obtained access token.
  Should build the 3-legged OAuth flow with token refresh.
- **Multi-platform** — only LinkedIn. Add X, Reddit, TikTok (vertical reframe).
- **A/B test video styles** — multiple Remotion compositions, test which drives
  more traffic.
- **RAG feedback loop** — feed the validated (prompt, result) corpus back into
  generation as context ("layouts with X retain Y% longer").
