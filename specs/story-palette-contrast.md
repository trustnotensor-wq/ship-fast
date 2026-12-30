# Story palette contrast gate

Status: parser behavior verified locally on 2026-09-24. Live generation with this gate is not proven.

## Contract

`parseStoryPlan` accepts the authored six-digit hex `palette.background` and `palette.foreground` only when their unrounded sRGB contrast ratio is at least 4.5:1. It uses the WCAG relative-luminance formula, with sRGB channel linearization at 0.04045. The threshold applies to the shared body-text palette, regardless of title size.

A failing pair produces a diagnostic naming both palette fields, their exact colors, the computed ratio, and the minimum ratio. The parser does not change colors. Accent remains format-validated only because the plan does not assign it a text/background role.

Source: [W3C WCAG 2.2 Understanding Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), including the instruction to compare unrounded ratios.

## Observed evidence

Executed `rtk timeout 5 bun /tmp/verify-story-palette-contrast.ts` against the actual exported parser. The fixture used the retained director plan `/tmp/shipfast-story-director-1.json` and replaced only its palette. These scratch paths are local session evidence, not permanent checked-in fixtures.

- Rejected foreground `#000000` on background `#1e1e1e`: 1.2596606468434601:1. This is the palette pair from the failed live story reported by the parent agent.
- Rejected foreground `#158a00` on white: 4.499411115573016:1. No rounding to 4.5 occurs.
- Rejected `#777777` on white and black on black.
- Accepted five light/dark pairs unchanged: black on white, white on black, `#2a2a2a` on `#f8f5f0`, `#fafafa` on `#1e1e1e`, and `#767676` on white.
- Confirmed malformed background/foreground hex values retain precise field diagnostics.
- Confirmed black accent remains accepted even where it matches the background; no unsupported semantic role is inferred.

## Evidence boundary

This is a plan acceptance gate, not a palette repair or full-page accessibility audit. It does not measure rendered text, opacity, overlays, artwork, accent contrast, or ordinary non-story pages. A rejected plan stops before scene generation; automatic correction and a successful live rerun are not proven here. No extra provider call or prompt change was added.
