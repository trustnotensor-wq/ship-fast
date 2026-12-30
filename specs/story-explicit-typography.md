# Explicit story typography

## Scope

A photographic architecture story explicitly requested “minimal Swiss typography,” but the deterministic editorial frame rendered Georgia headings. This change carries a narrowly recognized typography instruction into the owned story root. It does not claim that changing a font achieves Swiss graphic design, premium layout, or accurate editorial content.

## Behavior

`story-typography.ts` resolves explicit Swiss typography or International Typographic Style requests to typed local font roles. Display and body use `"Helvetica Neue", Helvetica, Arial, sans-serif`; labels use `"SFMono-Regular", Consolas, "Liberation Mono", monospace`. Actual availability determines which local fallback renders. There is no font download, new dependency, or additional model call.

Resolution is deliberately conservative. Recognized affirmative directives and explicit typography labels may select the roles. Quoted examples, historical/reference language, negation, and conflicting serif instructions remain unresolved. Generic “sans-serif” or “grotesk” alone does not select a whole-page mapping. This is a bounded English-language resolver, not a general natural-language typography interpreter.

With no resolved context, the helper returns the original artifact unchanged. With context, it verifies the local font allowlist and exactly one owned `section#sf-story`, then sets only `--sf-display`, `--sf-body`, and `--sf-label` on that root. It preserves descendant markup, content, CSS, renderer script, palette and layout. Reapplication is idempotent. `runStoryAgent` applies this mapping to the deterministic frame before final artifact validation and assembly. Composition remains independent: an editorial story can use sans headings without being converted to the technical layout.

## Observed evidence

The archival investigator executed `rtk timeout 5 bun /tmp/verify-story-typography-context.ts` against retained real director, media and inventory responses through the current production parser, frame and assembly. Six explicit directions resolved; 16 default, negated, reference or mixed-role cases preserved the same artifact; three invalid root/font inputs rejected. Five chapters survived, CSS/script/content stayed exact, the input artifact remained unchanged, and repeated application was idempotent. The retained assembled document was checked separately because its embedded scoped stylesheet makes it different from a raw pre-assembly artifact.

The parent independently ran the production-import variant `/tmp/verify-story-typography-production.ts` and the actual production runner fixture `/tmp/verify-runner-explicit-story-pages.ts`, using retained live outputs and controlled provider, engine and persistence dependencies. The result file's historical “Scratch typography seam only” prefix does not describe the production import; the verifier source records that distinction. The runner saved one homepage and Projects, Studio and Contact through their callbacks, with two story model calls and no LLM route planner call for the explicit route declaration. This verifies the integrated path under controlled dependencies, not a fresh provider generation.

The parent rendered `/tmp/runner-explicit-story-home.html` in native Comet and observed visibly sans headings and the requested Projects/Studio/Contact navigation. No computed-font inspection established the exact installed face. The copy remained self-referential and the design was not accepted. Retained child-page sources still include prior `/work` navigation mismatches; a corrected homepage does not prove complete-site navigation consistency.

## Boundary

This change affects newly assembled story artifacts, not previously persisted generations or ordinary-page typography. It does not adjust headline size, paragraph content, media selection, all-page navigation or controls. No complete-site quality or 10–12-second performance acceptance follows. Evidence is retained in the local Git-ignored `artifacts/complex-composition-2026-09-25/` archive; it is not remote backup. No existing approved product specification is changed by this document.
