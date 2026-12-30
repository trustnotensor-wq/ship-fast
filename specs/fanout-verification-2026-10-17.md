# Fan-out experiment verification — 2026-10-17

## Scope and product boundary

This records verification and repairs of the explicit `fanout` harness argument
introduced in `d80cf765d`. It does not promote fan-out to the live generation
path or change the product contract in `PRODUCT-SPEC.md`. The experiment and
its historical measurements remain described in
`generation-latency-optimization.md`.

## Required behavior within this experiment

- Real provider-backed homepage generation can plan parts, write them in
  parallel, stitch the result, and pass the runner's inline-script parser.
- A part reported as token-truncated must not be silently accepted because
  stitching supplies the document's final closing tags. Recovery is bounded.
- Stitched document IDs are unique, preserving the first canonical anchor and
  existing fragment references.
- Each returned provider usage payload is counted once. A missing aborted
  Mercury hedge response is represented by a separate token estimate, marked
  estimated; settlement occurs before final usage is reported.
- A terminal part failure cancels and drains the remaining part requests.
- The raced planner cancels its losing request and settles both attempts
  before exposing collected provider usage to the runner.
  Unreported canceled `gpt-oss` planner spend remains unknown; Mercury token
  prices must not be applied as a substitute. Reported experiment totals are
  not a complete provider invoice reconciliation.

## Initial observed evidence

Three provider-backed `runPlaygroundGeneration` calls at `d80cf765d` with
`fanout: true` completed in 9.9, 8.3, and 15.0 seconds. Each planned six or seven
parts, returned closed HTML, passed `inlineScriptsParse`, and reported zero
regenerations or seam repairs. Local artifacts are
`/tmp/fanout-check-01.html` through `/tmp/fanout-check-03.html`, with matching
`.bench.json` and `.log` files.

These were execution checks, not clean quality passes. The third sample
contained duplicate `tours`, `guides`, `safety`, and `booking` IDs and a footer
response with `finish_reason=length`. Code review also found duplicated hedge
usage accounting. Their reported costs are not retained here as reliable
comparative evidence.

## Post-repair observed evidence

Focused runtime checks observed a truncated response retried with token caps
`[6000, 12000]`, one usage callback per returned response, one estimated
`[40 input, 80 output]` token copy for an aborted unreported hedge, and one
canonical `#story` anchor with its fragment link preserved.
An injected terminal failure rejected after two truncated attempts, aborted a
stalled sibling, and drained that sibling's abort handler before returning.
The final planner-race smoke started two attempts, reported the winner's
11 prompt tokens once, observed loser cancellation, and verified its delayed
15ms settlement completed before `planSite` returned.

An intermediate repaired provider run completed in 11.1 seconds with six
parts and no duplicate IDs. After adding settlement and failure cancellation,
the final real-provider sample `/tmp/fanout-fixed-kayak-final.html` completed
in 7.97 seconds, with 95,734 characters, six parts all reporting `finish=stop`,
and zero regenerations. Its sidecar reports estimated total cost
`$0.00331895` and source fingerprint
`baaa00b29ef7026b33a6c173506afaa609a3b67c478a22a62a2b48c258e2015d`.
The matching `.bench.json` and `.log` artifacts retain provenance.
That fingerprint identifies the provider-tested tree before final whitespace
formatting and the later planner-race cancellation/accounting repair. The
planner repair has separate controlled runtime verification; no further
provider-backed sample is claimed after that change.

The final brief was: “Create a landing page for a small coastal kayak tour
company in Maine. Include a dramatic hero, three tour options with durations
and prices, guide bios, safety notes, and a booking call to action. Keep the
design crisp, outdoorsy, and easy to scan on phones.” It ran through
`rtk proxy infisical run --env=dev -- bun scripts/bench/bench-sitegen.ts`
with `--fanout`, that explicit `--prompt`, and
`--out=/tmp/fanout-fixed-kayak-final.html`, launched as a detached job and
observed with bounded polls.

The headed existing Comet session captured
`/tmp/fanout-fixed-kayak-final.png`. First-viewport inspection observed the
navigation, hero, and call to action. Browser evaluation observed a 1280px
viewport, 680px hero, expected title and heading, the six section anchors
`top`, `tours`, `guides`, `safety`, `booking`, and `footer`, and no duplicate
IDs. Browser console/error commands timed out at the five-second limit, so
console cleanliness was not verified. This was a first-viewport visual check,
not a full interaction or mobile audit.

## Current verification boundary

Broad visual quality, universal latency improvement, production concurrency,
full-site/subpage behavior, and promotion readiness are not established by
these few homepage samples. Local `/tmp` artifacts are not durable CI assets.
