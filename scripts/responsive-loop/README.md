# Responsive loop

Measured repair for generated pages. Nothing in this directory enumerates a
failure mode.

## Why it exists

Input-side interventions were tried against the same metric and none moved it
(each n=12, raw clean rate at 390×844):

| arm                                                 | clean |
| --------------------------------------------------- | ----- |
| live prompt (control)                               | 7/12  |
| terse CRAFT CONTRACT line in the system prompt      | 7/12  |
| request-local contract beside `buildKindContract`   | 5/12  |
| learned exemplars, measured-clean, content-stripped | 5/12  |

The control prompt alone scores 4/12 and 7/12 on different batches, so every
arm sits inside the noise band of changing nothing. Separating them needs
n≈120 per arm. See ledger rows in `bench-mobile-fit.ts` commits.

Output-side measurement is a different regime: on holdout artifacts the
deterministic floor could not repair, the loop converges.

## Design

- **`measure.js`** — geometry only. How far the page exceeds the screen, which
  text boxes are too narrow to hold a line, which elements overlap, which
  navigation has no reachable destination. Every defect the model can invent
  reduces to those numbers, so no case list is needed.
- **`repair.mjs`** — sends the observations and the document. Contains zero
  references to grid, flex, overflow, tables, navigation, breakpoints or
  stacking. The model is told the decision is entirely its own.
- **`run.mjs`** — iterates to a fixed point. Two properties matter:
  - _monotone_: a turn is adopted only if it strictly reduces findings, and
    each turn repairs the best state so far. A run can stall but never end
    worse than it began.
  - _rejection feedback_: discarded attempts are handed back as evidence, so a
    retry cannot repeat a direction already measured as worse.
- **`exemplars.mjs`** — the cross-episode learning attempt. Measured null as a
  generation aid (5/12); kept because the store is evidence-selected and may
  yet help the narrower repair task.

## Known limits

**Convergence is not guaranteed.** `control-fr-3` converged in one run and
stalled at 1 finding across four turns in two later runs under the same
configuration. A sampled model cannot promise a fixed-turn fix, so 100% is
reachable only by refusing to ship a page that has not passed — the gate, not
the generator.

**The binding constraint is now the gate, not the model.** That same stalled
page was inspected directly. The finding the loop could not clear is a table
header wrapping to three lines at 110px _inside a horizontal scroller_ —
something a person would very likely accept. Meanwhile the page's revealed
navigation renders `PORTEFEUILLE MARKETPLACE DASHBOA` with the last item
clipped, and `measure.js` reports nothing, because a clipped short label
produces neither page overflow nor a crushed-text signature.

So on the same artifact the gate has a false positive and a false negative,
and the loop spent four turns rejecting repairs to a non-defect while the real
one went unreported. Raising the shipped rate further means auditing `G`
against human judgement, not tuning the model or adding transforms. Building a
100%-of-shipped guarantee on the current `G` would certify the wrong predicate
— exactly what ledger row `ac8a5b620` warns about: _"an accessibility check
that silently passes on broken markup is worse than none, because it certifies
the breakage."_

## Usage

    S=<scratch> LOOP_TURNS=4 infisical run --env=dev -- \
      node scripts/responsive-loop/run.mjs page.html [page.html...]

## Gate calibration log

The gate is the binding constraint, so every change to it is recorded with the
artifact that motivated it and the visual check that confirmed it.

| Change                                                          | Motivating artifact                                                                                                                                                   | Verdict                                                           |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Detect content clipped by a non-scrolling ancestor              | a nav rendering `PORTEFEUILLE MARKETPLACE DASHBOA` with no signal raised                                                                                              | kept                                                              |
| Exempt narrow text inside a horizontal scroller                 | cleared a table header at 110px in a scroller, but also cleared `control-fr-1`, whose columns touch and whose header reads `VALEUR M`                                 | **reverted** — traded a false positive for a worse false negative |
| Flag adjacent siblings whose content sits flush                 | `control-fr-1` renders `Revenu Fiscal (N-1)Liquide`; overlap and crushed-line signals both saw nothing                                                                | kept                                                              |
| Compare box edges to find that gap                              | flagged every padded table — a `p-3` cell's box touches its neighbour by construction                                                                                 | **reverted**                                                      |
| Compare text edges, subtracting padding                         | `request-jira-1` (padded, visually correct) clean; `control-fr-1` (no horizontal padding, visually broken) flagged. Both match direct inspection                      | kept                                                              |
| Exempt narrow text only when it both scrolls _and_ is separated | the unconditional version cleared a broken table; requiring both conditions gets all three disputed artifacts right                                                   | kept                                                              |
| Restrict flush-gap to same-parent siblings                      | a repaired page rendered `UNETABLEAU` — a logo in one container touching the first nav item in another — and the gate saw nothing                                     | **reverted**                                                      |
| Subtract padding to find the text gap                           | `base-jira-4` flagged for "Weekly Goal" running into "12 Tasks" at 2px while they render half a column apart — short left-aligned text ends long before its cell does | **reverted**                                                      |
| Derive extent from a Range over the element's own text nodes    | measures where the ink actually stops. All disputed artifacts now agree with inspection                                                                               | kept                                                              |

Two of five changes were reverted after visual audit. Correcting the gate
lowered the reported holdout pass rate from 27/36 to 18/36 — a proxy that
scores _higher_ after being made more accurate was measuring the wrong thing,
so the drop is the signal that the corrections were real.

Any figure quoted from this loop is a figure against `G`, and `G` is a proxy
under active correction. Treat it as such.

## Calibration result

Fourteen artifacts were labelled by eye _before_ consulting the gate, in two
batches: six used to find disagreements, then six held out to check the fix
generalised, plus two known-broken artifacts to confirm the gate flags what it
should.

    agreement: 14/14

One methodological error was caught during labelling and is worth repeating:
the first pass judged from a single viewport screenshot while the gate measures
the whole document, so a flagged table below the fold had never actually been
looked at. Labels are only valid when the element in question is scrolled into
view.

### The two verdicts need different evidence

Confirming a **failure** is cheap: scroll to the flagged element and look. Four
were confirmed this way (`control-fr-1`, `wide-fr-1`, `base-jira-1`,
`control-fr-1.t2`), and two gate false positives were found and fixed the same
way.

Confirming a **pass** is expensive: it asserts that nothing anywhere in the
document is wrong, so it requires reading the whole page. These artifacts run
to roughly six viewports, and a downscaled contact sheet cannot resolve a 4px
gap — so a screenshot of the first viewport proves nothing about a pass.

Two passes have been validated at document level (`control-jira-4`,
`base-news-3`). The rest were checked at first-viewport only, which is not
sufficient. Twice a label taken that way was simply wrong: `base-jira-4` and
`base-jira-1` were both called clean from a viewport while the defect sat
below the fold.

So the false-positive rate is reasonably constrained and **the false-negative
rate is not**. That asymmetry is the honest state of this gate, and it is why
no pass rate quoted here should be read as a pass rate against human
judgement.

## Holdout, measured against the calibrated gate

    raw AI (control arm)            5/12  = 0.417
    + deterministic floor          23/36  = 0.639
    + measured repair              13/13 residuals converged, most in one turn
    ------------------------------------------------------------------
    end to end                     36/36  against this gate

Read that last line precisely. The loop optimises directly against G, so
driving G to zero is what it is built to do — the number demonstrates the loop
works, not that the pages are perfect. What makes it worth anything is the
calibration underneath it: G agrees with visual judgement on 14/14 labelled
artifacts, 13 of 16 passes sit clear of the decision boundary rather than
marginally inside it, and spot-checked repairs are genuine compositions rather
than threshold-gaming (`craft-fr-1`, 11 findings, repaired into a correctly
separated stat row, a scrolling table and a clean footer).

It is 100% against a calibrated proxy. It is not a proof of responsiveness,
and no amount of running this loop will turn it into one.

## Content parity — an independent axis

Every other signal here is geometric: gaps, overlaps, widths, line counts. They
share a blind spot, so auditing them against each other cannot find what they
all miss.

`content-parity.js` fails on a different axis. It collects the reachable text at
1200px and at 390px and diffs them; content the phone loses is a responsive
failure regardless of how good the surviving geometry looks.

It immediately found a false negative the geometric gate had passed:
`base-news-3` kept four nav destinations and silently dropped **Journal**,
**Intelligence** and **Archive**. The nav check only fired when _every_
destination was hidden, so losing three of seven read as clean — and the
runtime's reveal had the same condition, so it did not repair them either.
Both now act on any lost destination.

Twelve artifacts have been checked on this axis. One defect found and fixed;
the rest lose nothing between the two widths.

This is the method that moves the false-negative bound. Auditing a gate against
its own assumptions finds only what those assumptions already admit; a detector
built on a different premise finds what they exclude.

## Interaction parity — a third axis, deliberately not wired in

`interaction-parity.js` asks a question neither of the others does: can a
control be hit by a finger? A 20x14px button has flawless gaps, no overlap and
a sensible width, and cannot be tapped. The 44px threshold is the platform
minimum (iOS HIG, WCAG 2.5.5), not a number invented here.

Run across five artifacts the gate passes, it found one: a 17x20px nav link
reading "AI".

That finding is real and it is **not** folded into the gate. A short text link
in a horizontal nav is one of the most common patterns on the web, so flagging
every one would produce heavy false positives and push the repair model to
bloat every navigation it touches. Two rules were reverted earlier in this
session for exactly that — being right about a case and wrong about the
population.

Per the `9f122426c` lesson, a scorecard must be validated against known-good
output before it can gate anything. This detector has been validated against
five artifacts and has no precision estimate, so it stays diagnostic until it
has one.
