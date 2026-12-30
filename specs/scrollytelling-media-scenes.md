# Scrollytelling media scenes

## Scope and status

This specification records the user-approved addition of real photographs and video to generated scroll stories. Stories may use retrieved media when it serves the subject, while retaining the existing SVG illustration representation for explanations that need it. The mechanism is generic: it does not route by a demonstration name, brand, or industry.

Implementation, targeted fixture evidence, and one live Comet observation are recorded below. This is not a declaration that all generated stories satisfy the brief, that image relevance is guaranteed, or that generation always completes within 12 seconds. Existing requirements in [PRODUCT-SPEC.md](PRODUCT-SPEC.md) remain authoritative. Related ordinary-page evidence and limitations are recorded in [generated-ui-runtime-quality.md](generated-ui-runtime-quality.md).

## Generation and ownership contract

- The narrative director starts concurrently with existing asset retrieval. It does not wait for, or inspect, the final retrieved inventory.
- The existing builder call waits for retrieval and receives the typed inventory alongside the plan and builder context. There is no additional planning, selection, or grounding model call.
- A normal story uses one director call and one builder call. A builder validation failure permits one correction attempt, for at most three calls in this story-agent flow. This count does not describe every model operation elsewhere in the application.
- The builder returns either an illustration scene or a media scene. Deterministic code owns page layout, chapters, navigation, attribution, media controls, and lifecycle behavior; model output does not provide arbitrary media HTML or playback JavaScript.
- The runner passes its existing retrieval results into `createStoryMediaInventory`; it does not perform a second search for this conversion.

## Typed media contract

The trusted inventory carries `assetId`, media kind, canonical source URL, accessible source description, provider identity, provider asset ID, provider page, and available creator, dimensions, poster, and download-tracking metadata. IDs use `provider:kind:providerAssetId`.

The model may return only this media-scene shape:

```json
{
  "kind": "media",
  "opening": {
    "title": "A reader-facing title supported by the brief and selected assets",
    "premise": "A concise opening written after media selection"
  },
  "selections": [
    {
      "chapterIndex": 0,
      "assetId": "pexels:image:retrieved-provider-id",
      "alt": "A description supported by the selected asset metadata",
      "narrative": "Reader-facing chapter prose grounded in the selected asset.",
      "fit": "cover"
    }
  ]
}
```

The example shows one selection shape; an actual scene must contain exactly one selection for every chapter, with unique zero-based chapter indices covering the complete plan. Plans have two to twelve chapters. Reusing an asset across chapters is permitted; this is not a guarantee of distinct imagery or complete visual coverage of every requested subject.

The parser resolves each selected ID against the supplied inventory. It rejects unknown IDs, duplicate or missing chapter indices, arbitrary fields, model-provided URLs or credits, empty alt text, and unsupported fitting modes. `fit` is `cover` or `contain`. Opening title and premise are required, trimmed and nonempty, with maximum lengths of 160 and 1,200 characters respectively. Each chapter narrative is required, trimmed, nonempty, and at most 1,200 characters; no word-count heuristic substitutes for useful prose.

Inventory validation restricts sources and provider links to the supported HTTPS provider hosts. Video requires its retrieved Pexels poster. Unsplash entries require creator credit and download-tracking metadata. Existing query parameters on canonical image URLs are retained. This proves retrieval identity and metadata consistency, not that pixels depict the requested place, weather, object, or mechanism.

## Grounded chapter prose

The director plans before retrieval, so its descriptions of photographs or footage are provisional. The builder must write each media selection's narrative using the actual selected asset metadata, preserving the chapter's purpose while removing unsupported visual claims. It must not infer weather, season, geography, people, buildings, materials, actions, or mechanisms from a generic search query or opaque asset ID.

The builder receives a lean plan containing title, composition, palette, and chapter IDs/headings. Draft premise and chapter narratives are omitted. Drawing guidance travels separately in `illustrationDirection`; the builder is instructed to ignore it as factual evidence in media mode.

For media scenes, the validated opening title/premise and selection narratives replace those fields in the returned effective plan before artifact assembly. The rendered heading, document title/metadata, and persisted story plan therefore use the same final media copy. Illustration scenes retain their director copy. Chapter headings and closing details remain director-authored; this change does not establish grounding for those fields. Parser validation verifies copy shape and length, not factual truth. Metadata itself can be incomplete, and no pixel-level semantic verifier was added by this work.

## Rendering and interaction contract

- Each media chapter owns one figure containing its selected image or video and supplied provider/creator attribution. Images preserve their retrieved source URLs; videos preserve their retrieved source and poster. Unsplash attribution links include referral parameters.
- Media stories use one editorial sequence. Every chapter's figure stays in its own document-order home at all viewport sizes; the media layout no longer moves figures into a shared desktop stage. SVG illustration layout remains separate.
- A full-width opening masthead establishes the story. The opening chapter and all video chapters use wide media; subsequent image chapters alternate inset alignment. Media and prose use content-driven spacing rather than repeated viewport-height panels.
- The chapter index is sticky. Its measured height informs chapter navigation clearance, and active chapter links expose the current step. Navigation targets have a minimum 44-by-44 CSS-pixel hit area.
- Videos have an accessible Play/Pause button and muted, inline playback. The story runtime owns playback; markup does not use the native `autoplay` attribute to invite a second generic autoplay controller.
- Desktop automatic playback is limited to the active chapter's visible video. Offscreen or inactive video is paused. Mobile and reduced-motion modes require manual playback; a user pause is retained during subsequent story updates.
- Chapter navigation and story runtime remain scoped to the generated story. SVG scenes retain their existing controlled markup and numeric-track path.

These contracts describe the implemented behavior. The evidence below distinguishes source inspection, isolated execution, and live browser observations.

## Evidence

### Actual story-agent integration fixture

Command run by the implementing agent and observed in this session:

```sh
rtk timeout 5 bun /tmp/verify-story-agent-media.ts
```

The fixture executes the real story agent, scene parser, artifact parser, and frame with a mocked provider and typed photo/video inventory. It observed:

- Director execution while the inventory promise was still pending; builder execution only after inventory resolution.
- A valid three-chapter media artifact in two calls, with trusted photo/video URLs, preserved Unsplash query parameters, and creator credits.
- An unknown asset corrected in one retry; repeated invalid selection failed after the bounded third total call.
- The illustration path still produced a valid SVG artifact in two calls.
- A missing narrative was rejected, then accepted after one correction.
- An unsupported director claim about gentle snowfall over a roof was absent from the rendered artifact; the selected asset's supplied narrative describing an illuminated lodge in a nighttime forest setting appeared instead.

These are mocked-provider integration observations. They do not prove that a live model will always choose relevant media or write accurate prose. Scratch fixtures under `/tmp` are session evidence, not committed regression coverage.

### Live Woodland Hours observation

The parent Comet operator reported the following direct observations for session `kh71rdqmy6m0t5gjqfn0s0mb3d8f05xf`:

| Surface               | Observed result                                                     | Evidence boundary                                                                                         |
| --------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Desktop opening       | First photograph rendered in the story.                             | One session and observed viewport.                                                                        |
| Desktop chapter three | Video and creator credit rendered.                                  | Does not establish that every visual claim matches the footage.                                           |
| Mobile                | Each asset appeared beside its corresponding chapter.               | Observed mobile layout; not exhaustive viewport coverage.                                                 |
| Keyboard and playback | Space activated Play/Pause; a desktop user pause remained retained. | Observed control behavior in this session.                                                                |
| Reduced motion        | Accessibility state exposed both photographs and a Play control.    | Accessibility-tree observation; not a complete visual or timing audit.                                    |
| Latency               | Core **4,244ms**, engine **5,218ms**, wrapper **5,913ms**.          | Nested measurements from one run; do not sum them or label wrapper timing as measured end-to-end latency. |

That live result preceded the grounded-narrative correction. It contained a factual mismatch: chapter-three prose described gentle snowfall over a roof, while selected clip `39514343` showed a nighttime forest lodge without snow. The later grounding fixture establishes that replacement prose flows through the parser and frame. Fresh live prose after that correction was **not yet proven** when this specification was created.

### Fresh grounded-copy observation and loading boundary

The parent Comet operator subsequently inspected session `kh758jndv0hbejb0qjp7sym69s8f10e9`. After opening the completed story through its gallery link, the operator observed evening-video copy matching the evening footage, without the earlier snowfall claim, and a visible active chapter index. This is fresh live evidence for that generated result; it does not establish a general semantic-verification guarantee.

Server logs in `/tmp/shipfast-dev.log` recorded core generation **4,397ms**, engine **5,327ms**, and wrapper **6,232ms** for this session. These are nested server measurements, not click-to-first-paint measurements.

The original launch remained on `/generate/kh758jndv0hbejb0qjp7sym69s8f10e9` with loading visible at **11.638 seconds** and **15.616 seconds** after the click, as reported from Comet accessibility observations. The completed preview's first paint was not measured; it was not established within either observation. Therefore the 6,232ms wrapper result does not prove a 12-second user-visible result. At the next observation, approximately **57.7 seconds** after the click, the homepage was visible without a reported operator navigation. The reason for that return remains unresolved. Because the earlier observations were on the generated-session URL, they cannot be explained as merely the homepage's departure overlay.

An adjacent session-create `AbortError` in the server log originated in the Convex HTTP timeout wrapper during a mutation. It carried no session or request correlation identifying this launch; adjacency alone does not establish that it caused the delay or homepage return. No fix for that return is claimed here.

**Layout evidence boundary:** both live observations above exercised the media composition present before the subsequent editorial-sequence layout change. They remain evidence for their recorded content and controls, but are superseded as visual acceptance evidence for the new composition. The new layout's separate verification is recorded below.

### Editorial-sequence verification using a retained generation

The parent operator rebuilt a raw story artifact from the retained fresh generation using the new frame and runtime. This exercises the revised rendering path with actual generated material, but is not a fresh production generation after the final copy contract.

| Evidence                                                           | Observed result                                                                                                  | Boundary                                                                                                                                |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Parent-run `rtk timeout 5 bun /tmp/verify-story-media-sequence.ts` | Targeted sequence fixture passed.                                                                                | Fixture evidence; does not establish live model behavior or universal browser behavior.                                                 |
| Comet desktop inspection                                           | Opening, chapter two and chapter three were visually inspected in the new editorial sequence.                    | Retained-generation artifact rendered with current layout; not an exhaustive device or composition audit.                               |
| Comet mobile layout                                                | At a **390px** viewport, `scrollWidth` was **390px**. All three chapter navigation targets measured **44×44px**. | Observed width and target geometry for this artifact.                                                                                   |
| Story and media state                                              | `storyError` was `null`; video `readyState` was **4**.                                                           | No reported story-runtime error and sufficient media data at inspection; readiness alone is not proof of playback or every interaction. |
| Native mobile interaction                                          | Not verified: native click targeting was inaccessible under the active DevTools setup.                           | Do not treat DOM geometry, accessibility state or readiness as a successful native click.                                               |

This redesign adds no generation call. Earlier fresh media-generation timings remain historical measurements of those requests, not timings for a new production result with the final layout and copy contract. Fresh production verification after the final copy contract remains pending. The inspected browser artifact is retained at `/tmp/verified-editorial-story.html`. The temporary `public/__quality-editorial-story.html` route was removed by the parent rather than retained as a shipped fixture.

### Final media-copy contract integration

The parent reran `rtk timeout 5 bun /tmp/verify-runner-story-media.ts` after the required opening contract and effective-plan propagation were implemented. The actual generation runner used mocked external providers. It passed with two story calls, the existing planner call, and three stock-media queries; trusted media metadata and selection tracking were preserved. Assertions covered the absence of draft copy claims and alignment of final media copy across rendered output and persisted plan. This is actual-runner integration evidence with controlled responses, not a fresh live-model result.

The parent also reran the final editorial-sequence fixture successfully. Fresh production verification of the final copy and form contracts remained blocked: Comet repeatedly switched to an active Google Form, which the operators did not interact with. Earlier story browser evidence remains limited to the versions and artifacts recorded above.

The final parent-run TS7 check still reported the same 11 existing errors in telemetry, autoPromote, ranking, and admin code, with no errors attributed to these new changes. No clean project typecheck is claimed.

## Remaining acceptance boundaries

- Retrieval identity is not semantic relevance. Canonical URLs and intact credits cannot establish what a photograph or video depicts.
- The live snowfall mismatch is a recorded failure, not erased by the later mocked correction.
- Media opening and chapter narrative are now builder-supplied and grounded by instruction; factual truth is not mechanically verified. Remaining director-authored fields can still contain unsupported claims.
- One media item per chapter does not guarantee all requested subjects, distinct assets, ideal crops, or premium visual composition.
- Browser autoplay policy, failed media requests, provider metadata gaps, and other devices still require relevant live verification.
- The measured Woodland Hours run does not establish a global 10–12 second latency guarantee or overall product-quality acceptance.
- The fresh grounded-copy result does not resolve the original launch's loading beyond 15.6 seconds or its unexplained later homepage observation. End-to-end first-paint timing remains unmeasured.
- The editorial sequence has retained-artifact desktop/mobile layout evidence, but no native mobile-click proof under the observed DevTools setup and no fresh production result after the final copy contract yet.

## Implementation references

- [story-agent.ts](../src/features/generation/server/story-agent.ts): concurrent director/retrieval, builder inventory and grounded-prose instructions, bounded correction.
- [story-media.ts](../src/features/generation/server/story-media.ts): inventory conversion, typed selection schema, identity and narrative validation.
- [story-scene.ts](../src/features/generation/server/story-scene.ts): media/illustration dispatch and illustration validation.
- [story-frame.ts](../src/features/generation/server/story-frame.ts): deterministic media markup, narrative replacement, credits and responsive presentation.
- [story-runtime.ts](../src/features/generation/server/story-runtime.ts): chapter media ownership, playback controls, user-pause and reduced-motion lifecycle.
- [generation-runner.ts](../src/features/generation/server/generation-runner.ts): existing retrieval inventory passed into the story agent.
