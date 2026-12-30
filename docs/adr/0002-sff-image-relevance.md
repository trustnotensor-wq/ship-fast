---
status: accepted
---

# Gate generation media through placement-specific verification

Generation represents each content-bearing placement as a media intent, retrieves a candidate set, and validates candidates before rendering. Every rendered stock asset must come from that verified set; model-authored URLs and provider result order are not relevance evidence. Explicit subjects, actions, products, and places require exact matches, while a single controlled relaxation may remove one secondary constraint without dropping the core subject. Failed nonessential placements are omitted or replaced by decorative treatment; failed essential-media placements trigger page regeneration. This deliberately accepts occasional media omission and validation latency to prevent polished but semantically unrelated imagery.

## Considered Options

- Let the generation model choose URLs directly: fastest, but relevance rules remain advisory and unverifiable.
- Trust provider search order and metadata: inexpensive, but insufficient for content-bearing placements.
- Verify every asset at pixel level: strongest uniform gate, but unnecessary for decorative treatments.

## Consequences

All candidates receive reachability and metadata checks. Heroes and other content-bearing media additionally receive pixel-level semantic validation. Media remains optional, generated imagery requires an explicit request, and unrelated provider fallbacks are forbidden.

A page passes only with zero unverified content-bearing assets. Essential placements also require validation in the rendered page context; failure regenerates the page, while nonessential failures remove the individual asset. Every placement retains media evidence covering intent, provenance, selected URL, validation method and confidence, relaxation, and outcome.

Selection is deterministic within a session and may vary across sessions only among verified candidates. Regression coverage includes style-versus-subject separation, multilingual briefs, multi-page placement, provider exhaustion, abstract placeholders, multiple subjects, explicit geography, and intentional reuse.
