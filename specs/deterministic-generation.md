# Deterministic generation mode

Flag-controlled, token-free, database-free generation path. Exists so the
generation → reveal photo transition (intro media chips flying to their
committed `<img>` positions inside the generated site) can be tested
repeatedly against a fixed answer.

## Behavior

- Feature flag `generation.deterministic` (admin: "Deterministic Generation").
- Resolution, evaluated server-side in `POST /api/sessions/create` — drafts
  and real launches alike:
  - Flag row `true` → deterministic path on any origin.
  - Flag row `false` → live engine on any origin.
  - No flag row → `false` on every origin (off by default; the fixture is a
    test harness an admin switches on). `/generate/det-<anything>` links
    still open the fixture directly.
- Read via `featureFlags:isDeterministicGeneration` — server-secret or admin
  gated, same access pattern as `generation.enabled`. This is the only Convex
  call in the whole flow, and it is a read.
- Flag read failure falls back to the live engine (never to the fixture).

## Deterministic path

When resolved on, the route returns `{sessionId: "det-<uuid>"}` and
**nothing else runs**:

- No `sessions.create` mutation — no session row, no draft row, no
  generatedModule, no events, no gallery entry. The generation is not
  stored in the database — including for the special case.
- No `resolvePromptLanguage`, no `enforceUserInputModeration`, no
  `admitModelCall`, no system-prompt read, no `prefetchIntroPhotoUrls`,
  no `startVpsGeneration` — zero model calls and zero model spend.
- The `det-` prefix can never collide with a Convex `Id<'sessions'>`
  (base32, no hyphens), so any code receiving the id can detect it cheaply.

The client treats the response as opaque: it stores the launch handoff
keyed by the synthetic id and navigates to `/generate/<det-id>/` exactly
like a real launch (same view transition, same handoff marker, same
SharedBrandLogo prompt line).

`/generate/$sessionId/$` detects the prefix in
`src/routes/-generate-dashboard-route.tsx` and renders
`DeterministicSessionPage`
(`src/features/generation/components/DeterministicSessionPage.tsx`) instead
of the Convex-backed `Dashboard`. The page reproduces the dashboard's launch
choreography — handoff-gated `IntroLoader`, opacity-gated preview, cockpit
shell, back button — and mounts the fixture document through the real
`GeneratedModulePreview` (which serves it via `/api/preview-doc` and injects
the flyout bridge runtime), so `IntroChipFlyouts` exercises the production
postMessage measure/hide/restore protocol unchanged.

Reloading or directly visiting `/generate/<det-id>` shows the finished site
immediately (no loader) — the document is rebuilt from
`src/shared/deterministic-fixture.ts` on every render, byte-identical.

## The fixture site

- Hero = a compact photo waterfall: a one-line title row, then a CSS
  multi-column masonry of 8 `<img>` tiles with fixed aspect-ratios sized to
  land inside the first viewport, so flyout targets are identical and
  visible on every run.
- Tile `src`s are the same 8 pinned `images.pexels.com` URLs passed to the
  loader — each flyout chip matches its own tile by URL pathname
  (`findFlyoutImage`, largest instance wins), so chip flights land on
  deterministic positions.
- Same dark editorial chrome as a real generated site (header/nav/hero copy/
  notes grid/footer); inline CSS only, no external scripts or fonts →
  byte-identical document on every run.

## Why this shape

The flyout transition's targets are computed at runtime from the generated
HTML's `<img>` layout. Testing it against model output is non-repeatable —
different photos, different rects every run — and storing fixture sessions
in Convex would pollute the gallery, quota, and prompt-cache reuse with
fake data. The fixture pins the inputs (identical links, identical layout),
skips persistence entirely, and keeps the flag at _dispatch_ — not any
brief-specific code — so a regression in `IntroChipFlyouts`, the preview
bridge, or the reveal choreography shows up immediately.

Trade-offs: a `det-` id has no server-side session — no editing, deploy,
share, or preview-raw (`/api/sessions/det-…/preview-raw` 404s); owner-secret
persistence and quota accounting are inert by design. The flag path itself
is what is being tested, not the fixture as a product surface.

## Flag summary

| Key                        | Type    | Default                       | Effect                                                                               |
| -------------------------- | ------- | ----------------------------- | ------------------------------------------------------------------------------------ |
| `generation.deterministic` | boolean | `false` everywhere when unset | On: token-free, DB-free fixture generation returning `det-` ids. Off: normal engine. |
