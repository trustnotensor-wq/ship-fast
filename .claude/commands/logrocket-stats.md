---
name: logrocket-stats
description: Answer behavioural questions about real user sessions from LogRocket replays — what people do on arrival, how long they take to type a prompt, what they do after generating, and what they do when they hit an error.
argument-hint: "[staging|prod] [days, default 7]"
---

# LogRocket behavioural stats

Answer, from real session replays rather than instrumentation:

1. What do people do when they arrive on the website?
2. How much time do they take to type a prompt?
3. What do they do after generating their website?
4. What do they do when they face an error?

## Setup

```
node .claude/skills/logrocket-replay/scripts/logrocket.mjs
```

**Determine the environment before running anything.**

- If `$1` is `staging` or `prod`, use it.
- Otherwise **ask the user**. Do not guess, do not default.
- `$2` is the day window (default `7`).

Then run `doctor --env <e>` once. If it fails, stop and report the error.

Read `.claude/skills/logrocket-replay/SKILL.md` before starting. It carries the
measurement rules that make these numbers defensible.

## Method

**Step 1 — build the session pool.** Bot traffic contaminates every rate.

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs sessions --env <e> \
  "all sessions in the last <days> days" --limit 100 --json > /tmp/lr-pool.json
```

Then split it:

```bash
jq -r '[.sessions[]|select(.browserInfo.browser|test("Headless";"i"))]|length' /tmp/lr-pool.json
jq -r '[.sessions[]|select(.browserInfo.browser|test("Headless";"i")|not)]|length' /tmp/lr-pool.json
```

Report human and bot counts separately. State `n` everywhere. If a subgroup is
smaller than ~10, call it directional, not a finding.

**Step 2 — cross-check the total with an independent command.**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs metric --env <e> \
  "sessions per day in the last <days> days"
```

Two commands agreeing is evidence. One is an assertion.

**Step 3 — watch the pool in batches and LOOK at the frames.**

Build a batch file (max 100 entries), then one call:

```bash
jq -r --arg q "..." '[.sessions[] | {query:$q, recordingID, sessionID}]' /tmp/lr-pool.json > /tmp/lr-batch.json
node .claude/skills/logrocket-replay/scripts/logrocket.mjs watch-batch --env <e> \
  /tmp/lr-batch.json --frames --out /tmp/lr-frames
```

**You must open the PNGs with your image-reading tool.** The `watch` prose is
wrong often enough to be useless on its own — in a measured audit it reported
"no visual defects" in 6 of 6 sessions that were visibly broken. Read
`SKILL.md`'s falsification table before you trust a single sentence of it.

**Step 4 — answer each question from frames + measurements.**

- **Q1 arrival** — first frame after landing. Record the first meaningful
  action, and anything that blocked or replaced the page.
- **Q2 typing time** — diff `manifest[].videoTime` between the first frame
  showing focus and the first showing completed text. It is **frame-bound, so an
  upper bound**, and it includes reading and revising. Never call it keystroke
  timing; LogRocket has no keystroke API, so report true typing speed as
  *unmeasured*. Note pre-filled prompts (0 keystrokes) separately — they are a
  different population, not a fast typist.
- **Q3 post-generation** — first frame after generation completes, plus the next
  two or three actions. Check whether the thing they generated is even visible.
- **Q4 on error** — find error frames, then what the user did next: dismissed,
  retried, refreshed, navigated away. Correlate with `net --min-status 400` for
  the same session, but remember a clean HAR does **not** clear the app — three
  sessions in the audit had a blank canvas and zero 4xx/5xx.

**Step 5 — pull the network only where it explains a frame.**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs net --env <e> <recordingID> <sessionID> --min-status 400
```

If you see `!! TRUNCATED`, page with `--offset` before drawing any conclusion.

## Output

For each of Q1–Q4: the measured answer, the evidence (command output and the
specific frames you opened), and replay deep-links.

Close with a **Data quality** section: pool size, bot share, `n` per question,
what you could not measure, and which answers are directional only.

Never estimate a number. If unmeasured, write **unmeasured**. Never report a
behaviour you did not see in a frame.
