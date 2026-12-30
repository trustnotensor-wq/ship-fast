# Production runner fixture observation

Command: bun /tmp/ship-fast-stock-media-verify.ts
External dependencies mocked. Forest conservation prompt.

```text
{"level":"info","scope":"subpage-orchestration","message":"llm_planner_success","pages":["/about","/contact"],"visualNarrative":"none","supportingPhotoQuery":""}
{"level":"info","scope":"generation","message":"generation_started","sessionId":"media-provider-fixture","photoCount":2,"videoCount":1,"brand":null,"model":"inception/mercury-2.5","candidateCount":1,"siteKind":"unknown","subpagePlan":["/about","/contact"],"visualNarrative":"none"}
{"level":"info","scope":"subpage-orchestration","message":"llm_planner_success","pages":["/about","/contact"],"visualNarrative":"none","supportingPhotoQuery":""}
    [sitegen 0.0s] decide → {"fallback":1}
    [sitegen 0.0s] generated 1 lines
{"level":"info","scope":"generation","message":"candidate_selected","sessionId":"media-provider-fixture","candidatesGenerated":1,"selectedScore":6,"selectedChecks":{"tailwind_cdn":false,"two_font_families":false,"hover_states":false,"subtle_motion":true,"real_interactivity":true,"nav_present":true,"cta_present":false,"footer_present":true,"content_density":false,"media_policy":true,"kind_structure":true},"repairsApplied":["injected_video_accessibility_runtime","injected_early_storage_runtime"],"siteKind":"unknown","htmlLength":57206}
{"level":"info","scope":"generation","message":"generation_completed","sessionId":"media-provider-fixture","elapsedMs":57,"htmlLength":57206,"tokens":"[redacted]"}
{"level":"info","scope":"generation","message":"subpage_plan_resolved","sessionId":"media-provider-fixture","navRoutes":["/about","/contact"],"regexPages":["/about","/contact"],"llmPages":["/about","/contact"],"finalPages":["/about","/contact"]}
{"level":"info","scope":"generation","message":"subpages_generated","sessionId":"media-provider-fixture","count":2,"paths":["/about","/contact"]}
{"status":"completed","homepageBytes":57206,"subpages":2,"requests":["api.pexels.com/v1/search","api.unsplash.com/search/photos","api.pexels.com/videos/search","openrouter.ai/api/v1/chat/completions","api.unsplash.com/photos/forest/download"],"media":["Pexels photo","Unsplash photo","Pexels video"],"output":"/tmp/ship-fast-stock-media-output.html"}
    [sitegen heal 0.0s] browser unavailable — skipped: Error: Fixture: browser path excluded
```
