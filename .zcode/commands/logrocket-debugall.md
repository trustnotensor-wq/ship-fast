---
description: 'Sweep every human LogRocket session replay for an environment (all sessions, all frames), cross-check LogRocket issues, rank by real user impact, and trace each one to its responsible code. Use when asked to debug, triage, or prioritise all LogRocket issues, or to find out what is actually broken for users right now.'
argument-hint: '[staging|prod] [days, default 7]'
---

# LogRocket full triage

Watch every human session in the window, find what is broken for real users
— including what LogRocket never flags — establish how much each one hurts,
and trace each to code.

## Setup

```
node .claude/skills/logrocket-replay/scripts/logrocket.mjs
```

**Environment first.** If `$1` is `staging` or `prod`, use it. Otherwise **ask**
— do not guess. `$2` is the day window (default `7`; LogRocket retains issue
data 30 days).

Run `doctor --env <e>` once and read
`.claude/skills/logrocket-replay/SKILL.md` before proceeding.

## Method

The session list comes from **every human session in the window**, not from
LogRocket's issue groups. Issue groups only cover what LogRocket's detectors
flag; they never flag mobile layout breaks, blocked flows, or a valid prompt
rejected by our prompt-quality gate. A run driven by issue groups watched 5 of
44 sessions and missed every one of those.

**Step 1 — sweep every human session, with all frames.**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs sweep --env <e> \
  --days <days> --out /tmp/lr-sweep \
  --exclude-email '<internal email regex>' --exclude-city '<internal city regex>'
```

`sweep` pools sessions from several queries, de-duplicates them, drops bots
(Headless browsers), internal users and sessions under 5 s, watches **all** the
rest with `--frames`, and writes `/tmp/lr-sweep/summary.md`, `index.json`, and
one contact sheet per session in `/tmp/lr-sweep/sheets/`. Report the counts it
prints (total, bots, internal, too-short, kept, mobile vs desktop).

Internal traffic is the team, not users. Unless told otherwise, pass
`--exclude-email 'abhi\.shake|ksuryaremanan|livio\.gamassia'` and
`--exclude-city 'Collonge-Bellerive|Bastipur'`; never stop to ask for these
when running unattended. Treat bursts of ~10 s sessions from US datacenter
towns (Prineville, Fort Worth) opening only `/` within the same second as
link-preview crawlers, and count them with the bots.

If it prints `!! POOL MAY BE TRUNCATED`, the sweep is not exhaustive: re-run
with a smaller `--days` window per slice until no query hits the limit.

**Step 1b — open EVERY contact sheet before reporting anything.**

Work down `summary.md` and open each sheet image with your image-reading tool
(fall back to the frame PNGs listed in `index.json` when a sheet is missing).
No session may be skipped and none may be judged from the prose alone — the
prose reported "no visual defects" in 6 of 6 visibly-broken sessions in a
measured audit. See the falsification table in `SKILL.md`. When a sheet shows
something suspicious, open the full-size frame it came from.

On **every** sheet, hunt for these defect classes:

| Defect class                        | What it looks like                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile layout break                 | Controls clipped or truncated at the viewport edge, a control squeezed to a sliver or a truncated label ("Moodbo"), horizontal overflow, the page pinch-zoomed, or a phone rendering the desktop layout. **Severity follows the funnel step, not the size of the glitch:** any layout break on the prompt card (prompt box, Moodboard, language picker, Generate) or on the screen right after generation is **P1**; elsewhere P2.              |
| Result hidden by overlays           | Right after a generation, the user's new site is covered by panels, modals, toasts or bars. Estimate the visible share of the site in the frame. **On a phone, less than 60 % visible is P1, and a user who never sees the site unobstructed is P1 even if a "Skip" button exists.** A "Skip for now" button does not make an overlay acceptable.                                                                                               |
| Undismissable overlay               | An overlay with no close control, one that a tap outside does not close, or one that only closes with a keyboard key (phones have no Escape). Tapping the page behind it is inside the preview iframe and never reaches the parent, so check the code for a backdrop or close control rather than assuming one. An overlay that can never be removed is **P0** if it covers a primary action (Ship, Edit, Generate), otherwise P1.              |
| Stacked overlays                    | Two or more modals/banners/sheets on top of each other.                                                                                                                                                                                                                                                                                                                                                                                         |
| Fixed chrome over content           | Sticky header buttons, badges or toolbars painted over card titles, buttons or copy while scrolling (e.g. `Remix` under `Sign up`).                                                                                                                                                                                                                                                                                                             |
| Sign-up wall                        | An auth or sign-up request the current spec does not call for. Read the "Free allowance", "Signup timing" and "Limit messaging" rows of `specs/PRODUCT-SPEC.md` at run time — never rely on remembered wording, it changes. A sign-in request where the spec says none is needed is **P1**; a sign-in request in a flow the spec does not cover goes under **Needs a decision**, not a finding. Also flag any overlay that cannot be dismissed. |
| Copy contradicting the spec         | Allowance or plan copy that disagrees with the current spec rows above (e.g. a label promising a "free refinement" when the spec counts generations per day). P2.                                                                                                                                                                                                                                                                               |
| Raw prompt in UI copy               | The user's prompt pasted verbatim into a heading or label, producing broken text ("Make Create a … feel like mine").                                                                                                                                                                                                                                                                                                                            |
| Prompt rejected by the quality gate | "Your prompt looks like random text" or similar shown for a substantive, reasonable prompt. **Treat a substantive prompt rejection as P1.** Quote the prompt and the error verbatim.                                                                                                                                                                                                                                                            |
| Generation failure                  | Error text, toast, or a generation that stops with no result.                                                                                                                                                                                                                                                                                                                                                                                   |
| Blank preview                       | Preview canvas that stays empty, striped, or loading.                                                                                                                                                                                                                                                                                                                                                                                           |
| Dead control                        | The same control tapped or clicked repeatedly with no visible effect.                                                                                                                                                                                                                                                                                                                                                                           |
| Abandonment point                   | The last screen before the user left — say what blocked them.                                                                                                                                                                                                                                                                                                                                                                                   |

**Input masking is not a defect.** White diagonal-stripe pills over input and
textarea fields are LogRocket's input masking (`inputSanitizer`, see
`src/features/logrocket/client/logrocket-privacy.ts`). Do not report them.
A **whole-page or whole-panel** striped region is a different case — that is
usually the app's own blank placeholder and must be examined as a possible
blank preview.

**Step 2 — cross-check against LogRocket issue groups (secondary).**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs issues --env <e> --severity any --limit 100
node .claude/skills/logrocket-replay/scripts/logrocket.mjs issues --env <e> --severity severe --limit 50
```

Use these only to confirm, count, or add sessions the sweep did not cover —
they are not the source of the session list. Do **not** lead with
`--types rageClick,deadClick,errorState`. Measured: that exact filter returns
**0** on a project with a dozen visible UX defects. It means _no existing group
matched_, not _no problems_. The CLI warns about this; do not suppress it. If
an issue group points at a session outside the sweep, watch it with
`watch-batch --frames` and open its frames too.

**Step 3 — get the network evidence.**

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs net --env <e> <recordingID> <sessionID> --min-status 400
```

Page with `--offset` whenever you see `!! TRUNCATED`. **A clean HAR does not
clear the app** — three audit sessions had a blank canvas with zero 4xx/5xx.

**Step 4 — trace each issue to code.**

For every confirmed defect, locate the responsible file and line in this repo.
Use `rg`/`pixel`. If you cannot find the code, say so rather than guessing.

## Ranking

Rank by **verified user impact**, not by LogRocket's event count:

| Rank | Meaning                                                                      |
| ---- | ---------------------------------------------------------------------------- |
| P0   | User cannot complete the core task. Blank/broken page, no escape, data loss. |
| P1   | Core task completes but the result is wrong or unusable.                     |
| P2   | Degraded but recoverable — cosmetic, secondary panel, one viewport.          |
| P3   | Cosmetic or internal-only.                                                   |

State the evidence for each rank. An issue with `events≈17` that nobody
experienced is not automatically above one with `events≈3` that blocked
everyone.

## Output

A markdown table: rank, issue, type, events, sessions affected, frame evidence,
replay deep-link, responsible file:line, and a one-line fix.

Then:

- **Fixed / not fixed** — state which you changed in code and which you only diagnosed.
- **Needs a decision** — anything requiring a product call.
- **Unproven** — anything you could not confirm in a frame or a HAR.

Never claim a fix without having traced it to code. Never report a defect you
did not see in a frame.
