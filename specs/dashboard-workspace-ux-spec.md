# Dashboard Workspace UX Specification

**Status:** Required product contract · **Created:** 2026-08-27

## Workspace controls

- The site-tools rail opens expanded by default and can be collapsed with
  `⌘/Ctrl+B`.
- Account controls live at the top of the rail. Plan badges identify only the
  signed-in account; locked-feature crowns appear only for Free users.
- The AI editor is a compact bottom-centred composer. `⌘/Ctrl+K` opens it and
  focuses its input; `Escape` closes it when no inline editor owns the key.
- Element selection is exposed beside the floating AI editor, rather than in
  the rail. Free users may discover it but are gated at the action; Pro and
  Admin users do not see a lock badge.
- Holding `Option/Alt` temporarily enters element-selection mode. `Escape`
  exits selection and clears any active editing surface.

## Generation and publishing

- Regeneration requires an explicit confirmation explaining that it uses one
  credit and creates a separate new generation; current edits do not transfer.
- Publishing exposes the published URL and offers an explicit open action; it
  never opens a new browser tab automatically.
- Free live-preview branding includes the completed build duration when
  recorded, formatted in seconds to one decimal place (for example `12.3s`).
  Legacy sessions without valid duration retain the existing badge text.

## Evidence boundary

- **Observed in source:** dashboard keyboard/rail/composer logic and the
  preview badge query/component.
- **Not proven:** staging render, real keyboard focus, paid entitlement states,
  and deployment-url behavior until directly exercised after deployment.
