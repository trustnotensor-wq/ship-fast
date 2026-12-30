# Generated website stock media on develop

Date: 2026-10-03
Branch: develop
User requirement: generated website images and videos use Pexels/Unsplash only. Gallery thumbnails excluded.

## Scope and contract

Newly generated remote website photography comes from retrieved Pexels/Unsplash inventory. Video comes from retrieved Pexels MP4 candidates. Provider failure leaves optional media absent; it never authorizes generated image services, placeholders, fabricated stock URLs, or unrelated replacement assets.

Homepage generation, truncation retries, subpage generation, and persisted healing revisions share this boundary. Invalid static media rejects the affected artifact. A rejected subpage cannot prevent other valid subpages from persisting. Persisted HTML carries an image/video source policy constraining URLs assembled by page scripts.

Missing essential or explicitly requested photography still requires regeneration and blocked preview readiness under the approved product contract; a concept illustration cannot satisfy that requirement. This broader readiness enforcement remains **Not proven** by these scoped checks.

Inline SVG/CSS illustrations, SVG texture data, and explicit brand logos remain supported under the existing product contract. Existing audio behavior remains supported. Gallery thumbnail generation and previously saved websites are unchanged.

Selected photos receive creator/provider links. Unsplash download tracking runs after successful persistence, once per selected asset per generation run. Tracking failures are logged. This does not establish provider-wide compliance or successful live tracking.

This user-authorized scope extends the older Pexels-only photo description in specs/generation-prompt-language-spec.md to concurrent Pexels/Unsplash retrieval, consistent with the approved automatic-stock section in specs/PRODUCT-SPEC.md. Existing specification text and acceptance criteria are not rewritten here.

## Implementation

- Sitegen contracts, category guidance, retries, and polish preserve supplied stock URLs; Placeholdr image/logo/product substitutions are removed.
- Production runner uses the existing dual-provider photo retriever and bounded Pexels video selector.
- Existing normalizers canonicalize retrieved assets; the persistence gate checks images, posters, srcset, SVG image references, and CSS backgrounds.
- Provider metadata supports attribution and Unsplash tracking.

## Observed evidence

Realistic input: “A forest conservation nonprofit website with nature video hero, restoration photography, and about and contact pages.”

1. Command: `bun /tmp/ship-fast-stock-media-verify.ts`. Actual production runner, sitegen, assembly, subpage orchestration, and persistence callbacks executed with mocked external model/provider/database dependencies. Observed: completed homepage (57,206 bytes), two persisted subpages, supplied Pexels/Unsplash photos and Pexels video preserved, provider policy and both photo credits present, one Unsplash download-tracking request. Log: [stock-media-runner.md](evidence/stock-media-runner.md).
2. Command: `bun /tmp/ship-fast-stock-media-verify.ts --reject-about`. Same path with an unapproved image in About. Observed: homepage completed; About rejected before persistence; valid Contact persisted. No invalid replacement substituted.
3. Existing Comet tab rendered the runner artifact with live CDN media in a temporary sandboxed iframe. Observed Pexels images at natural width 867, Unsplash image at natural width 2560, Pexels video readyState 4, no captured runtime errors. Injected Placeholdr image and unapproved video blocked by image/media source policy. Tab navigation unchanged. Evidence: [stock-media-comet.json](evidence/stock-media-comet.json).
4. Existing local `/api/pexels?query=forest&seed=media-provider-check&w=800&h=600` returned a Pexels redirect; its image URL returned HTTP 200 and JPEG bytes. Live Pexels video search returned HTTP 200 and the MP4 used in browser observation.
5. Actual heal loop with mocked browser/model dependencies exercised missing-logo repair: requested a data-logo mark/wordmark and accepted inline SVG repair.
6. `bun run typecheck`: 11 errors in unchanged autoPromote, telemetry, ranking scripts, and admin route; none reported in changed generation modules. `git diff --check`: no whitespace errors.

## Evidence boundaries

Live end-to-end model generation, deployment, live Unsplash tracking success, semantic relevance, viewport placement auditing, and migration of existing sessions: **Not proven**. Placement-specific intent, essential-media readiness/regeneration, durable session-lifetime media evidence, late-failure alternates, edit/export entry-point coverage, and exact uploaded-asset propagation remain existing unestablished requirements outside this provider-source change. These observations do not replace or weaken any wider requirement in `specs/PRODUCT-SPEC.md` or approved stock-media specifications.
