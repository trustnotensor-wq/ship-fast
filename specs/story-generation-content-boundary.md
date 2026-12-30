# Story generation content boundary

## Scope

This correction addresses a real architecture-scrollytelling generation (`kh7c7a4vp4m8tb79t9b3q2xcqd8f20fj`) that persisted title `A`, numbered chapters, single-letter narratives, and an SVG-only scene despite a photographic brief. It does not establish premium design quality, factual accuracy, or successful multipage delivery.

## Behavior

- Before scene generation, validate the director's premise, chapter narratives, and closing detail. Empty, single-grapheme, numeric-only prose and identical normalized chapter narratives are rejected. Short titles and headings remain valid, including non-Latin scripts.
- A rejected director plan receives one correction request containing its previous output and the exact findings. A second invalid plan fails before scene generation or successful persistence. Valid plans retain the existing director-plus-builder call count.
- Validate the final copy again after media-specific opening and narrative replacements. Invalid builder copy uses the existing bounded builder correction. The builder cannot repair the director's closing detail, so that detail is checked before the builder starts.
- Photo-query extraction removes a trailing `using/with` clause only when its immediate subject is a recognized presentation technique such as scrollytelling or parallax. Physical tools, materials, abbreviations, and the original cultural context are preserved. Removing this tail also prevents generic keyword enrichment from adding it back.
- The original prompt remains unchanged for generation. The query correction is not permission to substitute unrelated photos or invent the depicted building, location, materials, or history.

## Evidence observed on 2026-09-25

- Production copy validator executed against the retained failed HTML: seven findings. Eight concise/multilingual fixtures accepted; 37 degenerate cases rejected.
- Production story-agent execution with controlled responses: corrected plan used two director calls and one builder call; a persistently bad plan stopped after two director calls. Valid retained responses kept two calls. Invalid media replacements and cancellation were exercised.
- Production runner with controlled external dependencies: bad plans produced zero successful persistence calls and one failure call; a valid four-chapter photo/video story retained exact media sources, posters, credits, and deduplicated Unsplash tracking.
- Photo-query candidate comparisons preserved 13 realistic briefs and nine physical/abbreviation examples; four presentation-tail cases changed. Production execution matched the isolated candidate. The actual architecture query changed to `architecture portfolio`; live retrieval returned eight candidates, including architectural drawings and buildings and one irrelevant person. Pixel-level relevance remains unproven.
- Identical live director requests using the existing model/settings: Cerebras returned full prose in 3.098 seconds; Crusoe returned single-letter prose in 10.287 seconds. The Cerebras output still invented a civic project and brochure, so it was not accepted as a factual or design-quality pass. Story JSON transport now prefers Cerebras and excludes Crusoe; ordinary document routing is unchanged. Other eligible providers remain available.
- A subsequent production-runner probe with live models and local file persistence exceeded its 26-second budget during the director call. No pages were saved. The isolated provider timing is not an end-to-end result.

Evidence is retained locally under `artifacts/complex-composition-2026-09-25/`; this directory is Git-ignored, not a remote backup. Scratch verifiers are diagnostic harnesses, not newly introduced unit tests.

## Remaining acceptance boundary

The complete requested site must have substantive, coherent pages and reachable navigation, with working controls, appropriate media, responsive layouts and applicable reduced-motion behavior. A homepage timing badge does not measure completion of secondary pages. These changes do not prove the user's complete-site 10–12-second target or resolve the observed weak visual design, invented copy, and disconnected secondary-page navigation.
