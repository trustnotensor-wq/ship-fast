# Decorative-space comparison: retained-render audit

This supplements the initial [decorative-space screen](shared-prompt-decorative-space-2026-10-18.md).
It preserves the initial observations while correcting their interpretation
with later runtime evidence. No product requirement or production prompt changes.

## Bounded protocol

The exact retained baseline and candidate HTML were rendered again at the
original 1,280 × 800 viewport. Their SHA-256 hashes match the initial screen.
The audit wraps the unchanged canonical capture function, SHA-256
`169040d1d68a93a40e6a7b6708256cb4ceb09bd73aa178d6645ddead0cee0b6e`,
and records computed styles, reveal ancestors, runtime globals, initial frames,
natural waits, target scrolls, and a later full-page screenshot. It does not
rewrite the HTML, force opacity, finish animations, or submit either form.

Exactly two primary Browserless requests returned HTTP 200. The one-shot
process exited 0 after 38.976 seconds. No fallback, website generation,
judge, or synthesis call occurred. Browserless billing is not established.
The console-error sanitizer over-redacted its messages; those messages do not
support an error diagnosis. Computed styles, runtime globals, and PNGs remain
usable evidence.

## Corrected observations

- The baseline's date and venue are visible in the later render:
  `June 18, 2027` and `Watershed, Bristol`. The date is semantically the same as
  the brief's `18 June 2027`; a literal-format search is not evidence of omission.
  Its initial canonical frame still lacks those facts. Thus the early empty
  hero area is confounded by transient rendering, not established missing content.
- The candidate's hero `Reserve Seat` link and form submit button remain
  visually absent after natural and target-scroll waits. Their computed opacity
  is 1 and text color is `rgb(10, 16, 24)`, but their background is transparent.
- Source inspection proves the token mismatch: its inline Tailwind theme defines
  `ember`, not `amber`; both controls use `bg-amber text-midnight`. The foreground
  resolves to the defined dark `midnight` color while the background utility has
  no corresponding color token. This explains dark controls on a dark page;
  waiting for a reveal animation does not fix that styling defect.
- GSAP and ScrollTrigger are present in both audit renders. The hypothetical
  dependency-load failure from the earlier source audit was not observed.

A source-only scan of five other hash-pinned cached pages found no repeated
undefined bare custom-color utility among the detected tokens. Each detected
custom token had a corresponding inline theme color key. This small static
sample does not verify runtime CSS generation or establish a population rate.

## Decision and boundary

The decorative-space proposal remains unpromoted. Its predeclared target
comparison is confounded by the baseline's initial rendering state, and the
candidate has a separately established control-contrast defect. No causal
prompt improvement or future quality gain is demonstrated.

Existing shared guidance already requires contrast and visible controls. The
isolated color-token mismatch does not yet establish that another global rule
is worth a paid generation trial. No new generation was used to replace or
hide either result.

Private evidence:
`~/.local/share/ship-fast/quality-loop/2026-10-18/capture-state-audit/`.
It retains the driver, launch hash, raw HTTP responses, per-page DOM/style
snapshots, initial PNGs, later PNGs, completion receipt, and `analysis.json`.
The later full-page screenshot can place fixed navigation at the last scroll
position; it is not a navigation-layout regression test. Neither reservation
interaction nor a real booking backend was exercised.
