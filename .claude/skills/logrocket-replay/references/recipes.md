# Recipes

`S=.claude/skills/logrocket-replay/scripts/logrocket.mjs`

Every command needs `--env staging` or `--env prod` (examples below use staging).

---

## Triage a session URL the user pasted

```bash
node $S url "<sessionURL>"                       # -> recordingID sessionID
node $S watch --env staging "<sessionURL>" "<question>" --frames
```

Then read the PNGs in `~/.cache/logrocket-frames/<recordingID>-<sessionID>/`.
`manifest.json` gives each frame's replay deep-link for citation.

If the user did not say what to look for, use:

> Describe chronologically everything the user saw. For every screen, note any
> visual defect, overlay, broken element, clipped or overlapping text, and any
> moment a control appeared clickable but did nothing. Quote visible text exactly.

---

## Hunt one defect class across a week of traffic

1. **Narrow with LogRocket's own signal** where one exists — dead clicks and rage
   clicks are already detected server-side:

```bash
node $S issues --env staging --severity any --types deadClick,rageClick,errorState --limit 30
```

2. **Get sessions**, filtered to the surface and the window:

```bash
node $S sessions --env staging "sessions on /generate in the last 7 days" --limit 40 --json > /tmp/s.json
```

3. **Build the batch file** — one query per session, all in one call:

```bash
jq '[.sessions[] | {
  query: "Note any visual defect: overlapping or clipped text, invisible or unstyled text, empty input, stuck placeholder, broken image, or a control that looks clickable but is not.",
  recordingID, sessionID
}]' /tmp/s.json > /tmp/batch.json
```

4. **One call, many sessions** (max 100):

```bash
node $S watch-batch --env staging /tmp/batch.json --frames --out /tmp/frames
```

5. **Read the frames.** Report only defects you have seen in an image.

Cost note: one batch call analyses up to 100 sessions. Looping `watch` costs one
round trip each — never do that for a hunt.

---

## Correlate a visual break with its network call

A frame showing a blank region, placeholder or unstyled panel usually has a
network cause that no exception reported.

```bash
node $S net --env staging "<sessionURL>" --min-status 400                  # failures only
node $S net --env staging <recordingID> <sessionID> --url-filter /api/images
jq -r '.log.entries[] | "\(.response.status)  \(.request.method)  \(.request.url)"' session.har
```

Multi-tab sessions merge into one HAR; `.log.pages` lists tabs so a request can be
attributed to the right one. Paginate with `--offset` when `total` exceeds the
entries written. Headers and bodies may be `[TRUNCATED]`, and are omitted
entirely without the right permission — neither means the app misbehaved.

---

## Compare the same flow across devices

Layout bugs hide on wide dev machines.

```bash
node $S sessions --env staging "sessions on /checkout in the last 7 days" --limit 40
```

Group the output by the `env` line, pick one session per device class, then:

```bash
node $S watch-batch --env staging mobile-vs-desktop.json --frames
```

Write the question as: "Describe the layout at this exact viewport. Note
anything clipped, overlapping, off-screen, or unreachable."

---

## Find where users get stuck

```bash
node $S issues --env staging --severity severe --types rageClick,deadClick --limit 20
node $S ask --env staging "Which pages do users abandon most, and what was the last thing they did?"
```

`ask` runs Galileo and can take several minutes; the command polls internally
and prints the result when ready. Prefer `metric` for anything countable:

```bash
node $S metric --env staging "conversion rate from prompt submitted to preview rendered in the last 7 days"
```

---

## Answer "what did user X do?"

```bash
node $S sessions --env staging "sessions for user ID user_3I3wx8jvo4uGf7IPjOOGg2bc9kU in the last 14 days"
node $S watch --env staging <recordingID> <sessionID> "<question>" --frames
```

---

## Gotchas

- **`net` truncates silently at the page limit.** Default 100, hard max 250
  (`--limit 300` → validation error). Measured near-miss: a 123-entry session
  returned 100 with **0 failures in those 100**, one page short of a 503. The
  CLI now prints a `!! TRUNCATED` warning whenever a page comes back full —
  page with `--offset` until a page returns fewer than the limit. Never conclude
  "no failures" from a full page.
- **`sessions` filters get dropped.** `"sessions on / in the last 7 days"`
  returned exactly `--limit` rows (filter ignored); `"sessions with network
  errors"` returned 0 while `issues` showed ~26 events in the window. Always
  verify the count is under your limit and spot-check the rows.
- **`metric` may ask you a question instead of answering.** `"count of sessions
  with a network error"` came back `metricQueryResult: null` plus a clarifying
  question. Pre-specify the criteria in the query — name the status codes and
  endpoints — e.g. *"sessions with a request to /api/ returning status >= 500"*.
- **Two clocks disagree.** `durationMs` vs keyFrame `timestamp`: in 10 of 32
  sessions the last frame ran past `durationMs`. Diff `manifest[].videoTime`.
- **Striped regions are your bug, not redaction.** LogRocket redaction blurs or
  masks; it never draws diagonal stripes. Crisp text beside stripes proves the
  stripes are your own placeholder.
- **A clean HAR does not clear the app.** Three sessions had a blank canvas and
  zero 4xx/5xx.


- **`watch` prose is not evidence.** It missed a logo painted over a modal
  heading. Always open the PNGs.
- **stdout is clean, stderr is progress.** Pipe stdout to `jq` freely; the `[12.3s]`
  timing line goes to stderr.
- **`sessionID` is an integer**, usually `0`. `--frames` directories are named
  `<recordingID>-<sessionID>`.
- **Batch limit is 100** per `watch-batch` call; the script refuses more.
- **Frames and HARs are cached** in `~/.cache/logrocket-frames/`. Delete a
  directory to force a re-download.
- **Auth is `Bearer`.** The `token` prefix returns 401.
- **`--env` is mandatory.** staging and prod are separate project-scoped keys.
  Never guess it; ask, or read it out of the pasted replay URL.
- **Credential order:** injected env var → Infisical via the `infisical` CLI →
  `~/.config/logrocket/env`. Teammates only need `infisical login` once.
- `LOGROCKET_DEBUG=1` prints which credential source was used and its length.
- **API keys are project-scoped.** A staging key cannot read production; a 403
  means wrong scope, not a bad key.
- **A missing key is a setup step, not a dead end** — `doctor` says so
  explicitly. Ask the user; never commit one.
