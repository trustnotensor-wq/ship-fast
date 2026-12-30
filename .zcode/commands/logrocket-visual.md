---
description: 'Hunt visual and layout bugs that only exist in the pixels — overlapping text, invisible or white-on-white copy, unstyled inputs, stuck striped placeholders, blank canvases, modals with no escape, dead controls, responsive breakage. These leave zero trace in logs, HAR files or error trackers. Use when asked to find visual bugs, design bugs, UI breakage, or to review session replays for anything a user could see was wrong.'
argument-hint: '[staging|prod] [days, default 7] [optional: page or url substring]'
---

# LogRocket visual bug hunt

Find defects that produce **no exception, no failed request and no console
error** — where the page is visibly broken and every automated signal is green.

Read `.claude/skills/logrocket-replay/SKILL.md` and
`.claude/skills/logrocket-replay/references/invisible-bugs.md` first. The
catalogue is the search list; `SKILL.md` explains why the `watch` prose cannot
be trusted.

## Setup

```
node .claude/skills/logrocket-replay/scripts/logrocket.mjs
```

**Environment first.** `$1` = `staging` | `prod` — **ask if not given**, never
guess. `$2` = day window (default `7`). `$3` = optional page/URL substring.

`doctor --env <e>` once.

## Method

**Step 1 — pool the sessions.** If `$3` is given, filter locally, because
`sessions` drops URL filters server-side (measured: `"sessions on /"` returned
exactly `--limit` rows).

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs sessions --env <e> \
  "all sessions in the last <days> days" --limit 100 --json > /tmp/lr-pool.json
jq -r '[.sessions[]|select(.durationMs > 8000)]|length' /tmp/lr-pool.json   # skip instant bounces
```

Drop sessions under ~8s: they are bounces and produce one useless frame.

**Step 2 — one batched watch, with a question that enumerates defect classes.**

```bash
jq -r '[.sessions[]|{query:"<ENUMERATED QUESTION>",recordingID,sessionID}]' /tmp/lr-pool.json > /tmp/lr-batch.json
node .claude/skills/logrocket-replay/scripts/logrocket.mjs watch-batch --env <e> \
  /tmp/lr-batch.json --frames --out /tmp/lr-frames
```

Measured: 8–10 sessions per call in 59–81s, so batching is cheap.

The ENUMERATED question — use this verbatim, it is the highest-yield input:

> Enumerate every visual defect class present, whether or not you think there
> are any: overlapping or clipped text, two layers of text occupying one place,
> invisible or white-on-white text, unstyled native inputs, empty or
> diagonally-striped inputs, a stuck skeleton or striped placeholder where
> content should be, a modal with no visible dismiss control, controls that look
> clickable but are not, and raw internal error text. Quote visible text
> exactly. If a large region is striped or blank, say so explicitly instead of
> calling it redaction or theme styling.
>
> ALSO report anything that does not BELONG, even when it renders correctly:
> stray text or credits naming a third party (e.g. "Photo by ... on Unsplash"),
> attribution/consent/licence notices rendered as unstyled body text, internal
> error strings or request ids, tooltips or role labels such as "Generated
> website preview", badges claiming success while content is missing, and any
> injected element that ignores the page's own styles. Quote the exact text and
> state where on the page it sits.

A generic "did the user see an error?" reliably returns "no defects". The
enumeration does not.

**Step 3 — open every frame. This is the actual hunt.**

```bash
ls -1 /tmp/lr-frames/*/
```

Read the PNGs with your image-reading tool. Then work the catalogue in
`references/invisible-bugs.md` against what you can see. Do not stop at the
frames the tool chose — it samples, it does not review.

**Dismiss the prose in one second:** LogRocket redaction _blurs and masks_; it
never draws diagonal stripes. Stripes beside a crisp, legible UI label are your
own broken placeholder. In a measured audit the prose blamed "redaction" or
"theme styling" in 6 of 6 sessions that were visibly broken.

**Step 4 — correlate only where it explains something.**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs net --env <e> <recordingID> <sessionID> --min-status 400
```

Page past `!! TRUNCATED`. Recorded causes: `503` on `/api/images/<id>` (HTML
loads, image never does, placeholder never leaves); `404` on
`/api/sessions/*/preview-raw`; blocked `cdn.21st.dev` thumbnails. But **a clean
HAR does not clear the app** — three audit sessions had a blank canvas and zero
4xx/5xx.

**Step 5 — audit what the top layer was hiding.**

If any frame showed a blank canvas, a stuck splash, or an overlay, then the
**content layer was never observable**. Re-hunt after the top layer is fixed.
Until then, report the content layer as _masked_, never as clean.

**Step 6 — trace to code.** For each confirmed defect, find the responsible file
and line. Use `rg`/`pixel`. If you cannot find it, say so.

## Output

Table: severity, defect class, what the user saw, frame file, replay deep-link,
network cause (or "none — clean HAR"), responsible file:line.

Then:

- **Fixed / diagnosed only**
- **Not a bug** — anything you investigated and cleared, with why. This matters:
  it stops the next person re-treading it.
- **Unproven** — suspected but not confirmed in a frame.

Severity by user impact:

|              |                                                                                       |
| ------------ | ------------------------------------------------------------------------------------- |
| **critical** | Core task impossible. Blank page, no escape from a modal, unreadable primary content. |
| **high**     | Task completes but the result is wrong, misleading, or contradicts itself.            |
| **medium**   | Degraded but recoverable; secondary panel, one viewport, overlapping chrome.          |
| **low**      | Cosmetic; truncation, raw internal text, minor misalignment.                          |

Count frames opened and say so. A hunt that opened 4 frames did not audit 40
sessions — do not imply coverage you do not have.
