# Motion Budget Prompt System

Tracked specification for the engine's per-brief motion-routing layer
(world lane, sitegen). Created 2026-10-04.

## Goal

The engine must generate "incredible" sites for the categories that need
motion without over-animating the categories that don't. Motion intensity is
a **routing decision, not a hardcoded per-vertical rule**: every brief gets
exactly one motion budget, chosen by the same Jev speculative fan-out that
picks category and grammar.

## Design

One decision node (`motion`) in `src/features/generation/sitegen/decide.ts`:

| Budget       | Token (rubric.ts)              | Arms                                      | Default for                                       |
| ------------ | ------------------------------ | ----------------------------------------- | ------------------------------------------------- |
| `restrained` | `MOTION_RESTRAINED`            | —                                         | docs, dashboards, reference, reading              |
| `standard`   | `MOTION_STANDARD`              | —                                         | commerce, forms, stateful tools                   |
| `cinematic`  | `SCROLLY` + `MOTION_CINEMATIC` | `stacked-chapters`, `scroll-lock` sensors | narrative/brand landing, portfolio, product story |

Rules distilled into the tokens (sources: greensock/gsap-skills best
practices, Webflow Interactions pattern taxonomy, motion.dev API survey):

- Declarative-first: the model annotates markup (`data-reveal`, `data-speed`,
  `data-count`, `data-tilt`, `data-marquee`, `#story data-chapters`); the
  preloaded GSAP + ScrollTrigger + Lenis runtime (`runtime.ts`) owns all
  animation code. The model never writes boot/plumbing code.
- Transforms/opacity only; never layout props. Ease-out curves with weight;
  nothing snaps. Restraint scales UP with budget: cinematic sites are
  choreographed (hero load timeline, ≤1 pinned track, ≤2 signature moments),
  never busy.
- Media safety clause (earned in round 1, see ledger): any `<img>/<video>`
  must use ONLY URLs supplied in the request context — an invented stock URL
  is a fatal generation error. No fitting asset → build the visual from
  CSS/SVG/canvas.

### Node kind: choice, not score

`score()` returns a continuous value; the resolver matches `addsBy` by exact
string key, so a score-based motion node never fires. The motion node uses
`choice()` with three discrete options. (The existing `density` score node
has the same latent bug — its addsBy `'2'` only fires on an exact `2`.)

### Runtime version

GSAP bumped 3.12.5 → 3.13.0 (first free-plugins release; SplitText,
ScrollSmoother etc. now available for runtime drivers). `assemble()` dedupe
regex made version-agnostic (`gsap@[0-9.]+/dist/gsap.min.js`).

## Evidence

Harness: `scripts/bench/bench-sitegen.ts` (real production path, Mercury
`inception/mercury-2.5`, no Convex) + `scripts/bench/bench-shot.mjs`
(screenshots at 6 scroll depths). Briefs in `/tmp/motion-eval/briefs/`
(landing sailboat workshop, cartography blog, ceramics shop).

- Baseline (origin/main): model emits ZERO declarative motion attributes and
  zero bespoke GSAP calls — the identical per-page gsap/IO counts across all
  rounds are the injected runtime, not model code. Pages are static markup +
  runtime ambience.
- Round 1: motion node as `score()` → tokens never reached the prompt; the
  before/after delta was pure sampling noise. Separately proved the media
  gate failure mode: two consecutive fatal `unverified stock media` failures
  under motion tokens that encourage hero media → added the media-safety
  clause to `MOTION_STANDARD`/`MOTION_CINEMATIC`, after which the landing
  brief passed.
- Round 2 (choice node, verified routing landing→cinematic,
  content→restrained, commerce→standard):
  - landing `data-speed` occurrences 2 → 6 (4 model-authored parallax
    layers); pinned story chapter layout present.
  - commerce `data-reveal` occurrences 4 → 11 (model-authored reveals);
    marquee strip rendering.
  - content (restrained): unchanged markup, quiet readable layout — intended.
  - Remaining gap: the model does not yet author `SG.gsap` entrance
    timelines even when the cinematic token asks for one.

- Round 3 (runtime enforcement — the budget is now guaranteed in code, not
  asked for in prose). The decision stamps `data-sg-motion` on `<html>` via
  `assemble()`; the runtime (`runtime.ts`) then:
  - auto-injects `data-reveal` on section children (≤24) when the budget is
    standard/cinematic and the model authored none, and promotes media
    blocks to parallax `data-speed` layers under cinematic when fewer than
    3 exist — the model's floor is now deterministic;
  - anchors above-the-fold parallax at `start:'top top'` and refuses to
    parallax viewport-tall slabs (a shifted `h-screen` section was
    displacing the hero 180px down, leaving a blank band at load);
  - reveals above-the-fold `data-reveal` content instantly, observes the
    rest with a low threshold, and runs a periodic sweep that lights any
    in-view-but-unrevealed element — a dead gate can no longer leave a
    permanent void (the round-2 commerce hero void: a model-authored
    `data-reveal` on a whole half-page section that IO never lit);
  - in flowed (unpinned) chapter stories, forces chapter roots and their
    gated descendants visible — the model's `.chapter{opacity:0}` /
    Tailwind `opacity-0` gates lost to utility specificity and blanked
    three full screens of story;
  - `prefers-reduced-motion` now also disables reveal hiding via CSS.
  - Token text updated to steer annotation toward section CHILDREN
    ("a gated slab that misfires blanks half the page").
- Round 3 measured outcomes (Mercury, same briefs): landing hero is a
  full-bleed cinematic video composition with staggered ghost-outline
  display type — zero load-time displacement; story chapters fully
  readable at every scroll stop; commerce hero complete (photo, headline,
  CTA, marquee) with 4/5 model reveals lit and the fifth below the fold;
  content restrained page unchanged and quiet. Probes: 0 dead images, 0
  in-view stuck reveals on all three pages.

- Round 4 (choreography + free plugins — closing the "signature moment"
  gap): SplitText (free since 3.13) joins the runtime CDNs and
  registerPlugin. The runtime now PLAYS the hero entrance — media settles,
  headline rises (SplitText line-masks under cinematic, plain rise under
  standard), supporting copy staggers — scheduled after `document.fonts.ready`,
  skipped when the model authored its own gsap motion, for story-stage
  heroes, off-fold hero candidates, and under reduced motion. Token text
  updated: the model no longer writes hero timelines (it never did).
  - Experiment: choreography via `gsap.from()`. Evidence: h1 with a model
    CSS gate animated 0→0 and stayed invisible (computed opacity 0 with
    `from()` semantics).
    Outcome: FAILED — replaced with `fromTo()` and explicit visible end
    states; headline lands at opacity 1 regardless of model gates.
    Promoted.
  - Round-4 outcomes (Mercury, same briefs, fresh samples): entrance
    captured mid-flight at 1s (first line landed, outline-italic line still
    fading, CTA pending) and settled complete — kicker + display headline +
    CTA + scroll cue over cinematic media. Probes on all three pages: 0
    page errors, 0 stuck in-view reveals, 0 load displacement, reduced-motion
    pass. Transient probe-only dead-image readings on one commerce sample
    were confirmed live (HTTP 200) — network flake, not engine. Remaining
    honest gap: per-sample variance from Mercury (one round-4 landing sample
    had a model-script syntax error — the parse gate caught a regen, but a
    runtime-error class exists that production heal owns).

Screenshots retained: `/tmp/motion-eval/shots-before/`,
`/tmp/motion-eval/shots-after2/` (pre-runtime-fix),
`/tmp/motion-eval/shots-after3/`, `/tmp/motion-eval/shots-after4/` +
`/tmp/motion-eval/entrance/` (early/mid/settled entrance frames). Probes:
Playwright scripts computing per-element opacity/geometry at load and six
scroll depths, entrance-timing frames, and a reduced-motion emulation pass.

## Round 5 — brief-driven signature moments (model authors, runtime performs)

The user rejected runtime-composed signature moments on the grounds that a
runtime composing the moment yields the same moment on every site, and that a
handful of self-chosen briefs would flatter it. That constraint shaped the
design: **the model keeps authorship, the runtime keeps safety.**

- **Free GSAP 3.13 plugins are now loaded.** Verified loadable (HTTP 200) and
  free since 3.13: SplitText, DrawSVGPlugin, MorphSVGPlugin, CustomEase, Flip,
  MotionPathPlugin. ScrollSmoother deliberately excluded — it fights Lenis, which
  owns scrolling. Each plugin registers defensively and every primitive no-ops
  (rather than throwing) when its plugin is missing.
- **Six primitives**, marked by the model as `data-sg-m="<verb>"`: `draw`
  (DrawSVG stroke self-draw), `morph` (MorphSVG state change), `mask`
  (SplitText line mask), `path` (MotionPath journey), `sweep` (ordered
  assembly), `count` (number count-up). Every verb accepts `data-sg-dur`,
  `data-sg-ease`, `data-sg-stagger`, `data-sg-scrub`.
- **Signature routing** (`signature` choice node): the moment is routed by what
  the brief is _about_ — geometry→draw, state change→morph, claim→mask,
  journey→path, ordered set→sweep, or none. This is what keeps the spread of
  moments across generations from collapsing onto one flourish.

Safety rules carried by every primitive, each from a bug actually hit:
`fromTo` with explicit visible end states (never `from`), missing-target and
missing-plugin no-ops, `try/catch` that forces the element visible, reduced
motion renders everything already-visible, and author CSS transitions cleared
so they cannot re-trigger a scrubbed tween.

### Measured

- **Fixture suite: 26/26 pass.** 12 adversarial DOM shapes carried over from
  round 4 (inline `opacity:0` headline, Tailwind-gated headline, `h-screen`
  hero, hero below fold, no `h1`, `<header>` hero, pinned story hero) plus 6
  working primitives plus 8 adversarial primitives (empty SVG, `draw` with no
  SVG, `morph` with a single shape, single-line `mask`, missing path selector,
  empty `sweep`, unknown verb, primitives inside a gated section). Every
  primitive reached its visible end state — `draw` at 100%, `count` landing on
  `1,240` and `98.6`, split lines and sweep children at opacity 1 — with zero
  stuck elements and zero console errors.
- **Real generations (Mercury, 3 briefs):** budgets route as before
  (cinematic / standard / restrained). Zero stuck elements, zero failed image
  requests (all Pexels URLs 200). `content` emitted a `draw` primitive that
  reached 100% stroke completion in the browser.

### Honest limits

- **Primitive adoption is 1 of 3 briefs, not reliable.** Prose instructions
  failed outright (0 of 3). Adding literal example markup to each signature
  token lifted adoption to 1 of 3. The model reliably obeys the _prohibition_
  (0 authored `gsap` calls across all 3 briefs) but does not reliably emit the
  positive instruction. A guaranteed signature moment would need a repair-stage
  or runtime application — and runtime application is exactly what was rejected
  as sameness, so this is left open rather than forced.
- First probe of the fixture suite reported "0 failing" while excluding
  `visibility:hidden` — which is precisely what `autoAlpha` sets at opacity 0.
  It was blind to the failure it was hunting. The result was only trusted after
  fixing the detector and adding a scroll sweep. Recorded because the same blind
  spot could make a future probe lie.
- One generated sample emitted `import ... from "none"` (model script error).
  Heal is stubbed in the bench, so this class is owned by production heal and is
  unverified here.
- `develop` (the staging deploy branch) was deleted on the remote after PR #251
  merged; `main` retained everything and CI on `main` is green.

## Acceptance criteria

1. Every generated homepage prompt contains exactly one MOTION budget token.
2. Motion level routes from domain + reader task, never from a vertical
   keyword list.
3. Cinematic budget arms pinned-story structure and its sensors on any
   category, not just landing.
4. A generation under motion tokens never fails on unverified stock media
   because the tokens themselves carry the media-safety rule.
5. The generator never writes GSAP. Any bespoke motion is expressed as a
   `data-sg-m` primitive and performed by the runtime.
6. The signature moment is routed from what the brief is about, so the spread
   of moments across generations is decided by subject matter.

## Evidence status

- Local typecheck (`bun run typecheck`, TS7): observed pass.
- Decision routing (probe script over 3 briefs): observed.
- Primitive correctness (26-fixture adversarial suite, headless Chromium):
  observed pass, 0 failing.
- Primitive end-to-end in a real generation (content brief, `draw` at 100%
  stroke): observed.
- Primitive adoption rate: observed at 1 of 3 briefs — **not reliable**.
- Production render, heal-owned runtime-error classes, and behaviour on real
  user prompts at scale: **Not proven**.
- Round 2 markup deltas + screenshots: observed.
- Round 3 runtime enforcement + screenshots (3 briefs, 6 scroll depths):
  observed.
- Production/heal-loop behavior (heal is stubbed in the bench harness): Not
  proven — CI/deployment must verify.
- Model-authored `SG.gsap` entrance timelines: Not proven — the runtime
  guarantees the declarative floor; bespoke timelines remain an open gap.
- Model-authored `SG.gsap` entrance timelines: Not proven — open gap for the
  next iteration.
