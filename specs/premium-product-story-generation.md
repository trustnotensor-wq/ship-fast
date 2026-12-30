# Premium product story generation

## Scope

For a brief centered on one visual product, the generation planner may select a pinned product story. Publications, catalogs, service sites, and application workspaces retain their own site grammars. The campaign must be specific to the brief rather than to a named demo product.

## Acceptance criteria

- Opening viewport shows an identifiable, branded protagonist, a distinct visual setting, readable editorial copy, and a working primary action.
- One persistent product element changes with scroll progress across a narrative chosen for the specific brief. For the dedicated story-agent architecture, chapter count follows the site-specific director plan rather than a fixed six-to-nine-chapter template (authorized 2026-09-24; see [dedicated story agent](dedicated-scrollytelling-agent.md)). Forward and backward scrolling preserve chapter order; adjacent copy and product art remain legible without overlap.
- Supporting photos depict a relevant setting or material. Stock media never impersonates the product or its components. A video-recording specification alone does not trigger stock-video retrieval.
- On narrow screens, chapters follow document reading order and product art does not cover headings, body copy, or the final action.
- Reduced-motion mode shows the chapters without requiring scroll-scrub animation.
- An action named for release details opens actual details. The page does not claim a reservation, sale, download, or sign-up without a working destination.
- Invalid browser CSS, missing story structure, and inert interactions are rejected or repaired before persistence.

## Evidence boundary, 2026-09-23

- **Observed live:** `http://localhost:3000/generate/kh70tcb46ee8ztrymfxsqcsr018eyngt` completed in 122.8 seconds through the authenticated homepage flow. Its persisted HTML is in `/tmp/aster-fresh-preview.json`. Comet showed a branded camera, full-bleed photographic opening, working story action, distinct and reversible product poses, readable middle chapters, a visible release action, and a working specification disclosure. A preceding live generation at `http://localhost:3000/generate/kh7f061gzjehj8w0k1fyd3zx7n8eyq09` exposed a 995px clipping defect; direct Comet QA of the repaired HTML showed the third chapter fully within the viewport.
- **Observed on real generated output:** `repairPinnedStory` reprocessed the latest persisted homepage into `/tmp/aster-fresh-mobile-qa.html`; inline scripts parsed and a second repair was idempotent. At 390 × 844, Comet showed the product and primary action in the opening viewport, a darkened photo-backed copy panel with readable text, sequential middle chapters without empty scroll gaps, and no progress rail crossing the action. The product remains pinned across desktop chapters; phone chapters read in document order.
- **Observed reduced motion:** Comet emulated `prefers-reduced-motion: reduce` at 390 × 844 on the reprocessed live output. The stage became a static story with readable opening copy and no floating callouts. The emulation was reset afterward. DevTools reported no console errors.
- **Observed dashboard preview:** the localhost developer dock previously covered the opening action. Comet showed the action unobscured after the root layout excluded the dock from generated-site routes, then showed the same developer controls still available on the homepage.
- **Observed second product:** `http://localhost:3000/generate/kh745depdvkkzqy0r6cqaskm318eztp4` completed in 59.8 seconds for a rechargeable reading lamp. Its public persisted preview is `/tmp/solis-fresh-preview.json` (`preview_ready`, version 1); the HTML contains seven story beats, the final mobile contrast rule, and nine parseable inline scripts. Comet showed a distinctive warm lamp composition, changing desktop chapter art, legible phone chapters, a working opening story action, and a final action that scrolled to actual release status and specifications.
- **Not proven:** subpage quality was not assessed. These live examples prove the product-story path for two visual products, not quality for every possible site brief.
- **Not proven:** complete project typecheck. `bun run typecheck` exits with existing errors in Convex telemetry/flywheel, ranking scripts, editing, GitHub, and admin routes; it reports no errors in the generation files changed for this work.
