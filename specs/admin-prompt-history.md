# Admin prompt history

## Requirement

Admins can see how the generation prompts changed over time, as side-by-side
diffs between any two committed versions. The page is available on localhost
and staging only, never in production.

- Route: `/admin-prompt-history`, linked from the dev-tools bar as "Prompts".
- Prompts covered, picked with segmented buttons grouped by status, with a line
  saying when the selected prompt is used:
  - Live: main writer (`cinematic.ts`, `cinematic-craft.ts`), site type picker
    (`decide.ts`).
  - Sometimes: fallback rules and contracts (`rubric.ts`, `contracts.ts`), for
    app, social, media, form, game and 3D sites and non-Latin languages.
  - Not used: art director and simple prompts (`generation-prompts.ts`), never
    sent to the model.
    Each file's history follows renames.
- The page fills the window. Every version is a card in a horizontal snap
  carousel, oldest on the left, opening on the newest, with as many cards side
  by side as fit (up to 6, each at least 420 px wide); slide left and right (or
  use the arrow keys) to move through versions without clicking. Resizing the
  window keeps the current versions.
- Each card shows that version's changes against its previous one in a single
  column. Controls: pick a
  prompt, jump to a date (the latest change on or before it), or compare every
  slide against one chosen version. Changes are highlighted word by word;
  unchanged lines collapse unless "Full file" is on.

## Access

- `adminRouteGuard` blocks navigation in production and for non-admins.
- `GET /api/admin/prompt-history` enforces it server-side: 404 on the
  production Convex deployment and for any request without a verified admin
  Clerk token.

## Data

The deployed image has no `.git`, so `scripts/generate-prompt-history.ts`
(`bun run prompt-history:generate`) writes
`src/features/admin/server/prompt-history.generated.json`. The image build
regenerates it from full git history before building.

## Evidence

| Claim                                                                                     | Status                                                             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Diff rebuilds the newest version exactly from the oldest, for all 4 files                 | Observed 2026-11-09 (script on the real snapshot)                  |
| Unauthenticated and invalid-token requests get 404 locally                                | Observed 2026-11-09                                                |
| Page renders for a signed-in admin                                                        | Observed 2026-11-09 (Comet, localhost)                             |
| Page equals the window, no side strip or sideways overflow, at 3830, 1280 and 760 px wide | Observed 2026-11-09 (measured)                                     |
| 6 cards at 3830 px, 3 at 1280 px, on the 50-version prompt                                | Observed 2026-11-09 (measured)                                     |
| A partial slide snaps to a version; resize keeps the version                              | Observed 2026-11-09 (scripted, background tab)                     |
| Arrow keys and go-to-date request the right slide                                         | Observed 2026-11-09 (scroll calls recorded; animation not watched) |
| Real trackpad swipe                                                                       | Not proven                                                         |
| Staging availability, production 404, CI snapshot refresh                                 | Not proven                                                         |
| Snapshot absent from production client bundles                                            | Not proven (no production build run)                               |
