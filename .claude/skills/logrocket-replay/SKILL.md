---
name: logrocket-replay
description: Read real user session replays from LogRocket and find visual/UX defects that logs, HAR files, stack traces and exception trackers cannot see — overlapping text, invisible or unstyled elements, blank preview canvases, modals that block the page, dead controls, broken responsive layout. Use when the user shares a LogRocket session URL, asks to watch or review session replays, wants to know what a real user actually saw or hit in staging/production, asks why a page looked broken or empty for a user, or wants a bug hunt across real sessions. Also use to triage LogRocket issues (dead clicks, rage clicks, error states, network errors).
license: MIT
metadata:
  project: ship-fast
  logrocket-project: ship-fast-staging
---

# LogRocket replay review

Find defects that only exist **in the pixels**. A session can be full of
successful requests, zero exceptions, and a completely broken page. Console
errors, HAR data and Sentry cannot see any of it.

## The one rule that makes this work

**`watch` prints an LLM's prose description of the replay. That prose is a
hypothesis, not evidence. The downloaded PNGs are the evidence.**

Always pass `--frames`, then open the PNGs with your image-reading tool and look
at them yourself before reporting anything. The prose skips defects, misreads
text, and invents detail.

### Hunt for what does not belong, not only for what is broken

The highest-yield question is not "is this broken?" but **"why is this word on
this page?"** Most defects that survive a code review are not malformed — they
are *present when they should not be*. Real instances found in this repo:

- `Photo by <Name> on Unsplash.` — a legally-required credit `<aside>` injected
  into every generated site with no class and no inline style, appended after
  the CSS-sanitisation pass, so it rendered as stray body text over the final
  section at **1.11:1 contrast**.
- `[CONVEXQO(featureFlagsListAll)] [Request ID: …]` — an internal Convex error
  envelope rendered verbatim to an admin.
- A `title="Generated website preview"` tooltip captured into gallery images.

So on every frame, also ask: does any text, control, badge, credit, consent
notice or third-party name **fail to belong** on this page at this moment? Check
the page margins and corners — injected chrome lands there.

### A defect can hide another — never report a layer you could not see

Measured: a blank striped preview canvas meant the generated site's content was
never visible in **any** frame, so an entire class of content defects was
invisible to an otherwise thorough audit.

- Fix the top layer, then re-audit what it was hiding.
- If a layer never rendered in any frame you opened, the honest finding is
  **"layer not observable — masked by \<defect\>"**, never "that layer is fine".
- Label every finding with its layer: **chrome**, **content**, or **overlay**.
  Clean chrome and a clean HAR say nothing about content.

### Dismiss the summary in one second with these three tells

Measured across a 75-session staging audit, the prose was wrong in **6 of 6**
sessions that had a blank canvas. It has three rationalisation modes:

| The prose says | What it actually means |
|---|---|
| "rendered real content (styled with diagonal stripes as part of the theme)" | **your app is showing a broken placeholder** |
| "zebra-striped redaction of sensitive text" / "due to redaction" | **LogRocket is lying to excuse your bug** |
| "No visual defects were observed" | **it did not look** |

**How to falsify the redaction claim in one glance:** LogRocket redaction
*blurs, masks or blocks out* content. It does **not** draw diagonal stripes. If
a frame contains a crisp, fully legible UI label sitting next to a striped
region, that region is your app's own placeholder — not redaction. Stripes
beside sharp text is conclusive.

Other measured prose failures: it misquoted a Convex error as
`CONVEX@featureflag:list(ALL)` when the pixels read
`[CONVEXQO(featureFlagsListAll)]`; it called a blank navy gradient "an unexpected
error screen" when no message existed at all; and it described a modal without
mentioning that the SHIP FAST wordmark was painted across its heading.

## Where this lives, per agent

One canonical copy lives in `.claude/skills/`, which Claude Code, opencode and
Cursor all read natively. **Codex is the exception**: it scans only
`.agents/skills/`, so `.agents/skills/logrocket-replay` is a committed symlink to
the canonical directory (Codex follows symlinked skill folders). One set of
files, no duplicated content to drift.

The three slash commands exist **once per agent**, because each agent reads a
different path and understands different frontmatter:

| Agent | Directory | Frontmatter it needs |
|---|---|---|
| Claude Code | `.claude/commands/` | `name`, `argument-hint` |
| opencode | `.opencode/commands/` | no `name` (filename is the name), `subtask: true` |

Cursor is deliberately not supported — the team does not use it, so we do not
carry config for it.

**`.claude/commands/` is canonical. Never hand-edit the opencode copy** — it is
generated and will drift:

```bash
bun run agent-commands            # regenerate the per-agent copies
bun run verify:agent-commands     # assert they have not drifted
```

`verify-agent-command-parity.test.ts` enforces matching instruction bodies across
both, correct per-agent frontmatter, and that every command still pins the
staging-vs-prod requirement. It runs automatically in the pre-commit
gate whenever a skill or command file changes.

## Setup

**Every command needs an environment.** LogRocket keys are project-scoped, so
staging and production are different credentials:

| `--env` | LogRocket project | Infisical secret |
|---|---|---|
| `staging` | `ship-fast-staging` | `LOGROCKET_API_KEY_STAGING` |
| `prod` | `ship-fast` | `LOGROCKET_API_KEY_PROD` |

**If the user has not said which environment, ask before running anything.**
Do not guess, and do not default to one. Replay URLs identify the project, so
when the user pastes a session URL, read the project out of it
(`/izp1ek/ship-fast-staging/…` → staging, `/izp1ek/ship-fast/…` → prod) and
confirm only if it is ambiguous.

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs doctor --env staging
```

Credentials resolve in this order and are **never stored in this repository**:

1. `$LOGROCKET_API_KEY_STAGING` / `$LOGROCKET_API_KEY_PROD` already in the
   environment (e.g. injected by `infisical run`)
2. Infisical, via the `infisical` CLI — each teammate runs `infisical login`
   once, then it just works
3. `~/.config/logrocket/env` (mode 600), machine-local fallback

If `doctor` reports a missing secret, tell the user to run `infisical login`.
Never commit a key, and never paste one into a file inside the repo.

Run the script by path. There is no global install and no MCP server — do not
add one, it costs RAM in every session whether used or not.

## Workflow

### 0. Classify the traffic before you measure anything

In a measured 7-day staging window, **27% of sessions were `Chrome Headless /
Linux`** and 29% had no city at all. Any rate, median or funnel computed over
"sessions in the last N days" is contaminated until you separate them.

```bash
node $S sessions --env staging "all sessions in the last N days" --limit 100 --json > /tmp/pool.json
jq -r '[.sessions[] | select(.browserInfo.browser|test("Headless";"i"))] | length' /tmp/pool.json   # bot count
jq -r '.sessions | length' /tmp/pool.json                                                          # total
```

Report bot and human counts separately. Always state your `n`, and say plainly
when `n` is too small to support a conclusion. A 3-vs-5 split is directional,
not a finding.

### 1. Find sessions — then verify you actually filtered

`sessions` takes natural language, but **the filter is applied server-side and is
frequently ignored.** Measured: `"sessions on / in the last 7 days"` returned
exactly `--limit` rows, meaning the URL filter was dropped, and
`"sessions with network errors"` returned **0** while `issues` reported ~26
network-error events in the same window.

So: after every `sessions` call, **check that the result count is below your
limit and spot-check that the rows match the filter.** If count == limit, the
filter was ignored. Select from a broad pool and filter locally when precision
matters.

### 2. Watch in batches

One `watch-batch` call analyses up to 100 sessions. Measured: 8–10 sessions per
call in **59–81 seconds**. Never loop `watch` one session at a time.

### 3. Look at the frames

`--frames` writes 1920×1080 PNGs plus a `manifest.json`. **Read the images.**

### 4. Correlate with the network — carefully

When a frame shows something empty or broken, pull `net --min-status 400`. But
note: a clean HAR does **not** clear the app. Measured, three sessions had a
visibly blank canvas with **zero** 4xx/5xx. Absence of a network error is not
absence of a defect.

### 5. Report with evidence

Every claim cites a frame file and its replay URL. Then locate the responsible
code and fix it.

## Commands

Every example below needs `--env staging` or `--env prod`.

```bash
S=.claude/skills/logrocket-replay/scripts/logrocket.mjs

node $S doctor --env staging
node $S sessions --env staging "sessions on /generate with rage clicks in the last 3 days" --limit 20
node $S sessions --env staging "<query>" --json        # machine-readable

node $S watch --env staging "<sessionURL>" "<question>" --frames
node $S watch --env staging <recordingID> <sessionID> "<question>" --frames
node $S watch-batch --env staging batch.json --frames   # <=100 sessions, one call
node $S watch-batch --env staging batch.json --frames --out ./frames
node $S sweep --env prod --days 7 --out /tmp/lr-sweep   # EVERY human session, all frames

node $S net --env staging "<sessionURL>" --min-status 400   # HAR of failures
node $S net --env staging <recordingID> <sessionID> --url-filter /api/images
node $S issues --env staging --severity any --types rageClick,deadClick,errorState
node $S metric --env staging "sessions per day where users hit an error on /generate"
node $S ask --env staging "which pages do users abandon most"   # Galileo, slow
node $S url "<sessionURL>"                                 # -> recordingID sessionID
```

`watch-batch` input is a JSON array, max 100:

```json
[{"query":"what did the user see, note visual defects","recordingID":"6-01a1...","sessionID":0}]
```

`sweep` is the exhaustive entry point: it pools every session in the window
from several queries, drops bots / internal users (`--exclude-email`,
`--exclude-city`) / sessions under `--min-duration-ms`, watches all the rest
with frames, and writes a contact sheet per session (`sheets/`, needs
ImageMagick), `index.json` and `summary.md`. Open every sheet. Run
`sweep --help` for the full usage.

**Input masking vs placeholder.** White diagonal-stripe *pills* sitting on
input/textarea fields are LogRocket input masking (`inputSanitizer` in
`src/features/logrocket/client/logrocket-privacy.ts`) — not a defect. A
whole-page or whole-panel striped region is the app's own placeholder and must
be examined as a possible blank preview (see the falsification table above).

Frames and HARs default to `~/.cache/logrocket-frames/` (override with
`--out` or `LOGROCKET_FRAME_DIR`). Console noise goes to stderr; stdout stays
clean for piping.

## Writing the watch question

The question decides which frames come back. Be specific and enumerate the
defect classes you want, or you get generic "user clicked button" frames. Good:

> List every modal or overlay that blocked the page. For each: exact heading
> text, exact body text, whether it had a visible working input, whether the page
> behind it was usable, and whether the user dismissed it.

## References

- `references/invisible-bugs.md` — the catalogue of defects logs cannot catch,
  with the visual signature of each and how to confirm it. Read before a bug hunt.
- `references/recipes.md` — task recipes: triage a session URL, hunt a bug class
  across a week of traffic, correlate a visual break with its network call.

## Measuring time on a replay

Two different clocks, and they disagree. `sessions` reports `durationMs`;
`watch` keyFrames carry a `timestamp` offset (`00:02:05`) and `videoTime`
(epoch ms). Measured: in **10 of 32** sessions the last keyFrame timestamp
exceeded `durationMs`, so the two clocks are not interchangeable.

**Trust `manifest.json` `videoTime` deltas.** They are monotonic wall-clock and
come from the same source.

```bash
# dwell between two moments, from frame to frame
jq -r '.[] | "\(.index)  \(.timestamp)  \(.videoTime)"' manifest.json
```

This is **frame-bound, so it bounds an interval from above — it is not
keystroke timing.** LogRocket exposes no keystroke API, so true typing speed is
not measurable with this tool. Say "unmeasured" rather than implying otherwise.

Frame spacing also means a "typing span" (first focused frame → first frame with
finished text) includes reading and revising time. Report it as an upper bound.

## `issues` returning zero is not evidence

`issues --types rageClick,deadClick,errorState` returned **0** on a project with
a dozen visible UX defects. LogRocket groups issues server-side, so a filtered
zero means *no existing group matched*, not *no problems*. The CLI now prints a
warning when this happens — do not suppress it, and do not read past it.

LogRocket's own UX detectors do not see rendering or layout bugs at all. That is
the entire reason this skill exists.

## Reporting

Per finding: what the user saw, the frame that proves it, the replay deep-link,
the responsible file and line, and the fix. Mark anything not confirmed by a
frame as unproven. Severity by user impact, not by how easy it was to find.
