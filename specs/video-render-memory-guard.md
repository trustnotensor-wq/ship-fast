# Video render memory guard

**Status:** Implemented · **Created:** 2026-11-06

## Problem

The video flywheel stayed off in production from 2026-10-25 to 2026-11-06.
When it was re-enabled, the first winner job (`vs7bh0fd15av9cvq9p02bz4bhd8hqzk5`,
2026-11-06 05:48 UTC) captured its site, then failed during the Remotion render
with `Page crashed!`.

Root cause: the app container shares a VPS that runs `earlyoom -m 10,5 -s 10,5
--prefer (^|/)(chrome|chromium|chrome-headless|…)$`. earlyoom sends SIGTERM to
Chrome first whenever free RAM **and** free swap are both under 10%. Swap was
100% full because a long-running browserless container had leaked about 2.6 GB.
A 1080×1920 showcase render uses about 1 GB of MemAvailable, so the render's
Chrome was killed a few frames in (`earlyoom … sending SIGTERM to … "chrome-headless"`
at 05:49:39 UTC, the second the job failed). Chrome reported this as
`GPU process exited unexpectedly: exit_code=15`, then `Page crashed!`.

Ruled out, with evidence: `/dev/shm` size (Remotion passes `--disable-dev-shm-usage`,
and the file-backed frame pool crashed the same way), GL backend (`swangle`
crashed the same way), and render concurrency (one tab crashed the same way
while swap was full).

## Behaviour

Every Remotion render (`renderGenerationVideo` and `renderTemplateReel`) goes
through `renderMediaGuarded` in `packages/ship-fast-video/src/render-pipeline.ts`:

1. **Wait for memory.** Before rendering, read `/proc/meminfo` and wait until
   `MemAvailable ≥ RENDER_MIN_AVAILABLE_MB` (1200 MB), polling every 5 s for at
   most 3 min. On timeout, log the reading and render anyway. Off Linux (no
   `/proc/meminfo`), skip the wait.
2. **Retry once on a browser crash.** If the render fails with `Page crashed`,
   `Target closed` or Chrome's "ran out of memory" error, wait for memory again
   and retry once with `concurrency: 1`. Other errors are re-thrown unchanged.
3. **Explain a second crash.** If the retry also crashes, the error message keeps
   the original text and adds the host memory reading, for example
   `Page crashed! (host MemAvailable=771MB, swap free 0/4095MB — the host's OOM guard likely killed the render browser)`.
   That message reaches the job's `errorMessage` and the Slack failure notice.

The thresholds are plain constants in `src/render-memory.ts`. They are not
environment variables.

## Infrastructure fix (2026-11-06, outside this repo)

- The browserless container (`shipfastecosystem-browserless-y9enql-browserless-1`)
  was restarted. Swap went from 4092/4095 MB used to 1893 MB used.
- The memory cap is in the Dokploy compose source (`ship-fast-ecosystem` →
  `browserless`, raw compose): `mem_limit: 1536m`, `memswap_limit: 1536m`,
  `restart: unless-stopped`. Dokploy redeployed the container from that source
  at 06:06 UTC; `docker inspect` shows Memory=MemorySwap=1610612736 and
  RestartPolicy=unless-stopped, so the cap survives redeploys.

## Evidence

| Check                                                                                                                                         | Result                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repro of the crashed job's render on the prod app container, before the infra fix (default concurrency, one tab, file-backed pool, `swangle`) | All four crashed after 5–12 s; earlyoom logged a SIGTERM to `chrome-headless` each time                                                                                                                                                                                                 |
| Same repro after the browserless restart                                                                                                      | Rendered in 117 s; `ffprobe`: h264 1080×1920 + aac, 17.0 s; 0 earlyoom kills                                                                                                                                                                                                            |
| `src/render-memory.test.ts`                                                                                                                   | 12 tests pass (meminfo parsing, wait/timeout, crash classification, error context)                                                                                                                                                                                                      |
| Guarded render in the deployed prod image (#485), end to end to Metricool                                                                     | Proven 2026-11-06. Prod winners `vs7cs70bn6…` (09:48 UTC) and `vs71rbbbe3…` (13:42 UTC) rendered and were scheduled on YouTube, Instagram, Facebook and LinkedIn. 7 dry-run reels also rendered. earlyoom has sent no kill since 06:10 UTC. The crash-retry path was not exercised live |
