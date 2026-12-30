# Reopen saved feedback previews without regeneration

This companion specification adds reuse to the existing development/admin feedback
surface. It does not change the feedback access requirements in
`specs/PRODUCT-SPEC.md` or introduce a personal session-history service.

## Required behavior

- Saved feedback entries are selectable before a new generation is started.
- Opening an entry uses its saved prompt, session ID, and preview source. Opening
  does not submit a generation or request a replacement preview.
- A reopened preview starts with an empty score and rationale so the reviewer
  supplies a fresh judgment. The save uses the selected entry's session and the
  existing owner-secret/admin authorization path.
- Missing prompt, session ID, or preview source prevents selection. Selection is
  disabled during generation and feedback saving.
- Reopened previews do not inherit another generation's site specification.
- Generate and Random leave saved-preview mode and retain the existing generation
  flow. Durable rating admission still deduplicates an already-admitted session.
- Existing `/api/feedback` read access remains development-only or verified-admin.
  No new public history, session access, or learning eligibility is granted.

## Evidence boundary

The implementation reuses the current feedback entries and save authorization
path. Source inspection shows that selecting an entry does not invoke generation,
and that selected entries supply the prompt, session ID, and saved preview HTML.
The prior local copy reported a successful typecheck and route availability, but
those checks have not been rerun on this develop-based candidate.

Interactive selection, rendering of a retained preview, and a genuine successful
rating submission through this surface remain **Not proven**. No generation or
paid Kimi call has been made for this candidate. Fresh paid synthesis and improved
future website quality retain the evidence boundary in
`kimi-rating-trigger-2026-10-17.md`.
