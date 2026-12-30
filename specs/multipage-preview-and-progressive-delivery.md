# Multipage preview and progressive delivery

Date: 2026-09-25

## Scope

This change repairs the existing homepage-first, parallel-subpage path described in `specs/PRODUCT-SPEC.md`. It does not introduce click-time generation, a second engine lane, or a claim that every page finishes within twelve seconds.

## Behavior

- Validated and repaired subpages are offered to persistence individually as they finish. A slower sibling does not delay an already finished page. Homepage persistence still precedes subpage generation.
- Provider failures remain isolated by `Promise.allSettled`. The runner catches persistence failures individually and retains its generated-page summary. Each successful page is persisted once, with its existing session and owner metadata.
- Public preview, deployment preview, and dashboard navigation share URL normalization. Root links and the reserved root `index.html` select the homepage. Nested route keys remain intact.
- External origins, non-HTTP protocols, credential-bearing URLs, empty links, fragment-only links, and query-only links do not select stored pages. Same-origin URLs resolve to their path, without query or fragment state.
- Existing stored keys are not restricted to the generator's alphanumeric/hyphen grammar. The URL parser's encoded pathname is preserved; this change does not invent a Unicode decoding policy.
- Stored subpage lookup tries the exact key first. If a terminal lowercase `.html` key is confirmed absent, the preview subscribes to its extensionless counterpart. A literal stored `.html` key always wins. Loading (`undefined`) remains distinct from confirmed absence (`null`).

## Observed evidence

- `bun /tmp/verify-preview-page-navigation-production.ts`: actual helper exercised with nested routes, root/index links, same-origin URLs, external/action rejection, and existing underscore/dot/encoded keys.
- `bun /tmp/verify-preview-route-adapters.ts`: actual public and subdomain component exports exercised with mocked router, React hooks, child view, and window. Nested paths, Home, unusual keys, popstate, and listener cleanup passed. This is not deployed-browser evidence.
- `bun /tmp/verify-use-subpage-source.ts`: actual query hook passed fifteen fake-query cases, including exact-key priority, late exact-key arrival, alias loading/absence, skipped queries, and the saved 14,236-character Atlas About artifact.
- `bun /tmp/verify-subpage-completion-production.ts`: actual orchestration and repair passed three deferred-provider cases, including early page persistence and a caught persistence failure.
- `bun /tmp/verify-runner-subpage-completion.ts`: actual runner and orchestration persisted the homepage, then About while Contact was still pending, then Contact. A failed Pricing sibling was isolated. No duplicate writes or homepage failure occurred. External provider, HTTP, logger, and persistence dependencies were fake.
- Existing Comet session `kh7cmv7x4xy1bbqjqc78xs3e918f39rk`: stored Projects and About documents rendered through public preview URLs. The actual About `index.html` link returned to the rendered homepage after the fix. Direct `about.html` loaded the stored About document and survived reload. A dashboard `ship-fast-nav` event for `/about.html` also rendered that document.
- Fresh normal homepage generation in Comet, Fieldwork session `kh73gg0rp6a24gyw8vs6j5xyj98f2jb9`: Home plus Projects, Journal and Contact were all persisted, with the requested shared four-route navigation. Home, Projects and Contact rendered through actual navigation. Recorded click-to-presentation was 14,162ms; the homepage engine badge was 8.0 seconds. This run failed the speed target and exposed visual/functional defects; see `docs/research/complex-composition-experiment-2026-09-25.md` and `specs/generated-email-validator-repair.md`.
- A second normal Comet generation, `kh7f2v42sb5n3rcy8xph1dckxx8f2tg5`, persisted four separate documents and rendered all four through shared navigation. Homepage click-to-presentation was 8,788.2ms with no recorded backgrounding; engine badge was 6.3 seconds. Projects search reduced eight cards to three, a nonmatch removed all cards, Reset restored eight, Cultural selected two, Right changed the viewer image, and Escape restored trigger focus. Missing empty-result feedback, unlabelled sample content, initial blank Journal images, mobile header overlap, and another corrupted Contact validator prevent overall quality acceptance. The Journal images became visible after viewport changes; its initial blank state remains unresolved. Exact final-subpage readiness time remains unmeasured.

All shell verification commands were bounded to five seconds. No new permanent unit test files were added.

## Evidence boundary

Complete-site latency, deployed subdomain routing, and browser behavior for nested or unusual stored keys remain unproven. The fresh Fieldwork run proves four persisted pages, not four pages meeting the requested quality standard or a measured time when every page was ready. The existing Atlas site's content and interaction quality are not accepted as a design benchmark. Its saved runtime retains an older diagnostic that reads inline-handler getters; the New Project warning was a false positive, confirmed by opening its form in Comet. No migration of that saved runtime was performed.

The TS7 project typecheck returned eleven previously observed errors in telemetry/auto-promotion, ranking scripts, and the admin route. It reported none in this change's navigation, lookup, or completion-callback modules; the project-wide check is not passing.

Local evidence: `/tmp/multipage-navigation-observations.json`, `/tmp/runner-subpage-completion-results.json`, and the named verification fixtures. No commit, push, deployment, or backend schema change was performed.
