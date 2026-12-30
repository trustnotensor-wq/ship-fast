# Reviewed Kimi overlap guidance

Date: 2026-10-17

## Decision

Adopt only the reviewed text/image overlap guidance from the retained Kimi synthesis proposal. The proposal also changed design and image guidance; those two changes were held as overbroad and are not included here.

The overlap advice extends the existing `gsa1-layout` prevention text in `src/features/generation/sitegen/faults.ts`. It keeps readable text and image regions separate using grid/flex flow, allows intentional image collages and decorative layers when they do not obscure copy, and requires a solid or gradient scrim when readable text overlays photography. Grid/flex flow allows mobile layouts to stack those regions. The guidance applies conditionally when a page uses photography and does not require photo-free app surfaces to add imagery.

`PREVENT` continues to derive from `FAULTS.map((f) => f.prevent)`; no standalone prevention block or new fault class was added.

## Provenance

- Retained provider proposal: `~/.local/share/ship-fast/quality-loop/2026-10-17/rating-trigger-proof/live-worker-proof/provider-proposal.json`
- Batch: `y573h0am65q3eqp5135dxygf0x8geq9r` (`needs_review`); one Kimi-K3 call through Wafer.
- Evidence rating IDs: `yd79183w3m3sd9q4caqrv8jhth8gfvq5`, `yd70v7f510cd760918b75pc5j58geffa`, `yd7f5ggvh4zxtet91rv2x2y2z98gejpq`, `yd7033s6n74zdtj7cvjjxwmnzd8gfrse`, `yd72n965sdqk6aj8z3ns9ygnbh8gfvdy`.
- The five retained ratings are explicitly labelled integration fixtures derived from automated critique, not human feedback. A reviewer approved only the overlap guidance; design and image changes remain unadopted.

## Evidence boundary

This change records a reviewed prompt-guidance proposal. It does not show that future generated sites improved; no before/after quality result is claimed.

Native `bun run typecheck` passed. An operational import/render check observed
only `prevent` changing (3,010 to 3,328 characters); the other four shared blocks
matched the retained baseline. The rendered common prompt included the computed
prevention block and all 19 fault rules. Source tracing confirmed that common
composition feeds ordinary generation, fan-out writers, and full regeneration.
The check made no provider calls or website generations. Its output is retained
as `live-worker-proof/reviewed-prompt-and-budget-verification.json` beside the
provider proposal.
