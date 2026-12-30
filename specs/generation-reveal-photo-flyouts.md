# Generation reveal — photo flyouts

The loading screen's floating stock photos fly into their committed spots in
the generated site as the cockpit grows into the shell.

## Requirements

1. Every stock photo the site commits floats outside the mock cockpit as a
   polaroid chip (up to 8 slots); the mock cockpit itself shows a skeleton,
   so each photo has exactly one on-screen copy.
2. Chips appear early in the rise (12% of the slide) with a 250ms stagger and
   stay above the mock cockpit at all times.
3. The generated site goes live (opacity 1) beneath the still-opaque loader
   overlay as soon as the grow starts, so it has the whole grow to paint and
   decode images before it is shown.
4. The grow (2200ms) moves position, width and height on one decelerating
   curve, `cubic-bezier(0.22,0.61,0.36,1)`.
5. The overlay fades out (235ms) starting at 40% of the grow, so the site is
   fully shown before the cockpit visually arrives.
6. Photos take off at 15% of the grow on their own clock and fly 1400ms on
   `cubic-bezier(0.45,0,0.15,1)` (soft take-off, long soft landing). Position,
   size, tilt (from the chip's CSS `rotate`) and corner radius interpolate in
   the same motion; the clone is clipped to the site's visible viewport.
7. Each committed `<img>` stays hidden until its photo lands, then is
   unhidden underneath at the same rect. The loader unmounts after the last
   landing.
8. Chips whose image the site does not render as an `<img>` keep the
   dock-into-center exit.
9. Deterministic mode (`/generate/det-…`) renders the fixed fixture inline
   (shadow DOM), commits its tiles one by one, and completes generation at
   3s; a fixture session replays until its reveal completed once in the tab.

## Evidence

| Item                                                                                         | Status                                                           |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Deterministic run: 8 chips, all 8 fly, land on exact tile rects (pixel match), tilt -8° → 0° | Observed (agent-browser on Comet, sampled timelines, 2026-10-09) |
| Site live under overlay; overlay fade timed against measured frame height                    | Observed (deterministic run)                                     |
| Real generations via the preview-iframe postMessage bridge                                   | Not proven — frames were paused under automation                 |
| `/api/preview-doc` own rate-limit bucket (600 / 10 min / IP)                                 | Observed (curl: 429 before, URL after)                           |

## Boundary

Real-site matching relies on `<img>` URL pathnames; CSS background images,
lazy images not yet loaded, and photos beyond 8 slots do not fly.
