# Art-Director Loop Verification — 2026-10-17

This note records a bounded verification and reliability repair for the local
art-director experiment in [art-director-feedback-loop.md](./art-director-feedback-loop.md).
It does not change the product rubric or claim a production quality gain.

## Findings and changes

- The loop was a local generation-quality experiment, not a GitHub Actions CI
  feedback job. No workflow under `.github/workflows/` invokes it.
- Screen comparisons could accept partial samples and compared candidate output
  against a cumulative incumbent pool of a different size. The loop now
  requires complete per-brief coverage, equal sample counts, a fresh matched
  incumbent for screening, and equally sized candidate/incumbent pools for
  confirmation.
- Screenshot capture now uses the headed `agent-browser` session attached to
  the configured Comet CDP endpoint. Each process uses one PID-scoped pinned
  tab and reuses it across captures; an in-process queue serializes access.
  Browser commands have bounded timeouts and capture errors are returned as
  failed samples.

## Evidence

- Targeted TS7 check: `node_modules/typescript7/bin/tsc -p
scripts/art-director-loop/tsconfig.json --noEmit --pretty false` — passed.
  This ran before the final browser-session lifecycle refinements; CI owns the
  final typecheck.
- The reproducible, bounded command was:

  ```sh
  rtk bun --env-file=.env.local scripts/art-director-loop/loop.ts --category=landing --iterations=1 --samples=1 --concurrency=1 --only=a-boutique-yoga-studio-ba0f --out=/tmp/ship-fast-art-director-smoke-2026-10-17-run2
  ```

  The run was started with a 5-second command yield and polled in bounded
  5-second increments.

- One-brief, one-iteration run through generation, screenshot capture, vision
  judgment, Kimi edit proposal, and candidate screen completed under
  `/tmp/ship-fast-art-director-smoke-2026-10-17-run2`.
- Observed screen: initial incumbent score 4 with text-legibility fail rate
  1.00; candidate score 5; paired fresh incumbent score 1. Candidate target
  rate 0.50 versus incumbent 0.00, so the edit was correctly rejected. The
  screen therefore exercised the edit and rejection paths; confirmation did
  not run because the screen failed.
- A first attempt failed at agent-browser session startup before capture. After
  connecting the named headed session, the retry captured and judged all three
  frames. The adapter now connects to Comet explicitly before its first capture.
- After adding that explicit connection, a separate one-brief run with
  `--iterations=0` completed generation, capture, and judgment (`score=3`).
- A one-brief `--iterations=0` smoke completed generation, capture, and
  judgment (`score=5`) in
  `/tmp/ship-fast-art-director-capture-smoke-2026-10-17-final` before the final
  reusable-session adjustment.
- On the final reusable PID-scoped pinned session, a same-process runtime
  smoke called `captureFrames` twice on the same HTML; both calls returned
  three non-empty frames (byte sizes `1641113,72034,1185772` and
  `1436602,40448,1147963`). This verifies pinned-tab reuse after each capture.
- Captured frame files in the run directory confirm the screenshots were
  produced; the first frame was 2530×800 because the generated page overflowed
  the 1280px viewport horizontally. The vision judge saw that layout defect.

## Evidence boundary

The run used one training brief and one sample to prove the executable path,
not to establish a quality result. The prior experiment's no-promotion result
and its broader evidence remain as recorded in the linked specification.
The one proposed edit was rejected at screen, so confirmation/holdout and a
production rubric improvement were not tested by this run. Multi-brief holdout
performance and GitHub Actions integration remain unproven.
