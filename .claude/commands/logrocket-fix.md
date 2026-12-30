---
name: logrocket-fix
description: Fix confirmed bugs found in LogRocket replays — trace each one to the code responsible, repair it on a feature branch, typecheck it, and push a pull request for review. Use when asked to fix issues that LogRocket triage or the visual bug hunt reported, or to repair anything real users saw go wrong in a replay.
argument-hint: "[staging|prod] [one finding, a pasted report, or a replay URL]"
---

# LogRocket fix

Turn confirmed replay findings into code fixes on a branch. Findings come from
`/logrocket-visual`, `/logrocket-debugall`, or something the user pastes in.

## Setup

```
node .claude/skills/logrocket-replay/scripts/logrocket.mjs
```

**Environment first.** If `$1` is `staging` or `prod`, use it. Otherwise **ask**
— do not guess. `$2` is the finding to fix: a report, a defect description, or a
replay URL. If it is missing, **ask** which finding to start with.

Run `doctor --env <e>` once before touching the code.

## The bar: a glitch is a bug

Anything a real user could see go wrong is in scope, with no size threshold:

- Overlapping, clipped, misaligned or truncated text.
- Invisible, white-on-white or wrong-colour content.
- Unstyled native inputs, stuck striped placeholders, a skeleton that never clears.
- A modal with no visible dismiss, a control that looks clickable but is not.
- A focus ring that is missing or invisible, a hover state that does nothing.
- A layout that breaks at one viewport, a scroll trap, a tap target too small.
- Raw internal text, request ids or third-party credits leaking into the UI.
- Any visible state that contradicts what the app actually did.

Do **not** raise the bar because a defect "looks small". Do raise the bar on
*evidence*: a defect you did not see in a frame or a HAR is not confirmed, and
an unconfirmed defect is not something to fix on a guess.

## Method

**Step 1 — confirm each finding before changing anything.**

For a replay you have not already triaged, watch the session and read the
frames yourself. The prose is unreliable — it reported "no visual defects" in 6
of 6 visibly-broken sessions in a measured audit. See the falsification table
in `SKILL.md`.

```bash
node .claude/skills/logrocket-replay/scripts/logrocket.mjs watch-batch --env <e> \
  /tmp/lr-batch.json --frames --out /tmp/lr-frames
node .claude/skills/logrocket-replay/scripts/logrocket.mjs net --env <e> <recordingID> <sessionID> --min-status 400
```

Page past `!! TRUNCATED`. A clean HAR does **not** clear the app: three audit
sessions had a blank canvas and zero 4xx/5xx.

**Step 2 — trace it to code.**

Find the responsible file and line with `rg`/`pixel`. If you cannot find the
code, say so and stop — a fix aimed at the wrong file is worse than no fix.
State the mechanism: which state, prop or CSS rule produces the broken pixels.

**Step 3 — fix the cause, not the symptom.**

- Repair the component or hook that owns the broken state, not the frame around it.
- Make it general. A fix that only handles the exact replay — one hardcoded id,
  one brand, one viewport — is a new bug waiting to be logged.
- Never add `as any`, never gate behaviour behind an environment variable, never
  keep a dead fallback path for reversibility.
- Never redesign a Slack notification body, a Block Kit layout or an attachment
  while fixing delivery. Reuse the existing template; if it cannot support what
  is being asked, stop and report the platform limitation.
- If the fix would change a product requirement, an acceptance criterion or
  anything in `specs/PRODUCT-SPEC.md`, **stop and ask** instead of quietly
  reinterpreting it.

**Step 4 — verify locally, in the cheapest way that decides.**

```bash
bun run typecheck
```

That is the TS7 native path and it finishes in seconds. **Do not run the full
test suite, `tururbo build`, or bare `vp test`** — CI owns those gates. Do not
write unit tests for the fix; the user tests the behaviour first.

If the change is visible, say how you verified it and let the user look before
you push.

**Step 5 — branch and open the PR.**

`main` and `develop` are protected. Never commit to them.

```bash
git checkout -b fix/<short-slug>
git add -A && git commit -m "fix(<area>): <what was wrong and what changed>"
git push -u origin fix/<short-slug>
gh pr create --base develop --title "fix(<area>): <slug>" --body "<evidence>"
```

One bug per PR. Never bundle an unrelated change into a fix branch, and never
weaken or delete a test to make a fix pass.

The PR body carries the evidence: the frame file or replay deep-link, the
symptom, the responsible file:line, and the commands you ran with their
observed output.

## Output

For each finding:

- **What was wrong** — the symptom, in one sentence.
- **Evidence** — frame file, replay deep-link, and the HAR status if you pulled one.
- **Where** — `path:line` and the mechanism.
- **Fixed** — the branch and PR, or **diagnosed only**.
- **Verified** — the commands you ran and what they printed, or **unverified**.
- **Needs a decision** — anything product-shaped you stopped short of.

Close with what you deliberately did **not** change, and why. Never claim a fix
you did not trace to code. Never report a defect you did not see.