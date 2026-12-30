# Story narrative paragraph rendering

Status: renderer behavior verified locally; no full-site quality or latency claim.

## Scope

Story chapters must retain deliberate paragraph boundaries in supplied prose. This applies to illustrated scenes and photo/video scenes in editorial, technical and immersive compositions. It does not change model selection, generation prompts, chapter count, narrative limits, persistence or the scroll runtime.

## Contract

- Two or more nonempty paragraphs separated by blank lines render as individual `<p>` elements inside one `.sf-story-narrative` wrapper.
- LF, CRLF and whitespace-only blank lines are supported. Empty paragraphs are omitted.
- A single paragraph retains its existing markup and escaping. A single newline does not create another paragraph.
- All narrative text is escaped, including text resembling executable markup.
- Adjacent paragraphs have a one-em vertical gap. The wrapper occupies the narrative grid column in wide compositions.
- Story runtime scripts, chapter links, trusted media bindings and short-narrative markup remain unchanged.

## Evidence observed on 2026-09-25

`rtk timeout 5 bun /tmp/verify-story-frame-paragraph-production.ts` exercised the actual production renderer and production plan/scene/artifact parsers. Twelve combinations covered three compositions, illustrated/media scenes and short/long prose. Three blank-line formats, literal unsafe text, unchanged short markup and unchanged runtime scripts passed against the retained pre-change renderer.

`rtk timeout 5 bun /tmp/verify-production-story-paragraph-path.ts` exercised the production story agent, frame, landing assembly and HTML validation with the retained four-page Fieldwork brief/media and controlled provider responses. The two provider-fixture calls produced three chapters with three paragraphs each, no nested executable markup and no fatal validation issues.

Comet rendered that assembled output at `http://localhost:3000/__quality-story-paragraphs.html`. At 320×568, observed document width was 320; all three chapters contained three paragraphs, the second paragraph margin was 16px and each narrative measured 248px wide. Desktop inspection showed the chapter heading in the left column and three distinct paragraphs in the right column. Literal `<script>` text remained visible text.

Evidence is retained in the local Git-ignored archive `artifacts/complex-composition-2026-09-25/concurrent-owned-coordinator/typed-live-and-paragraphs/`; its entries are hashed in the archive manifest. The archive contains source snapshots and executable scratch verifiers, with original absolute imports; it is not a portable test package or remote backup. Native observations are recorded; screenshot bytes are not retained there.

## Not proven

Fresh-model paragraph quality, arbitrary prose factuality, a persisted end-to-end session, video-specific playback after this rendering change and a universal ten-to-twelve-second generation guarantee are not established by these checks. Existing unsupported prose and composition defects remain separate engine work. This specification does not accept those defects or promote the experimental multipage coordinator.

The project TS7 typecheck was also run with the five-second bound and exited 1 on errors outside this renderer: Convex telemetry/ranking types, ranking scripts and the admin error component. No renderer error was reported. Repository-wide typecheck remains failing; the observed runtime checks above are narrower evidence.
