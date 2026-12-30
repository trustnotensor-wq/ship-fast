# Public Launch Pause Specification

**Status:** Required product contract · **Created:** 2026-08-27

## Scope

The per-deployment public launch control may pause new public acquisition while
keeping current customers and their websites available.

## Required behaviour

- When enabled, the public sign-up entrypoint opens a pause dialog instead of
  launching Clerk sign-up. Existing users retain the sign-in route.
- When enabled, `POST /api/sessions/create` refuses every new session,
  including speculative drafts, with `503`, `Retry-After`, and
  `PUBLIC_LAUNCH_PAUSED`. No moderation, rate-limit capacity, or generation
  work is spent.
- The client converts that response into the same pause dialog.
- The setting is stored in the Convex deployment database. It can be enabled
  in production without affecting staging.
- Direct Clerk provider calls remain outside application control; the current
  Clerk plan cannot disable sign-up alone without also preventing existing
  users from signing in.

## Evidence boundary

- **Observed in source/dev:** per-deployment setting, HTTP admission check,
  signup interception, and reversible development toggle.
- **Not proven:** production rendering and admission response until production
  deployment and setting activation are observed.
