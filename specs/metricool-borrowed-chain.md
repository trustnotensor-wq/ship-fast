# Metricool borrowed chain (dev)

Dev (`adventurous-mastiff-582`) does not hold its own Metricool OAuth chain. It borrows staging's (`lovable-lark-258`) through staging's single writer, so dev never needs a browser consent. Decided by the user on 2026-11-06, after the dev `not_seeded` alert. A refresh-token copy was ruled out: the chain rotates on every use, so a second holder kills the first one on its next rotation.

This adds a dev exception to `specs/metricool-automatic-token-refresh.md` requirements 1 (`not_seeded` alert) and 6 (flywheel preflight alert). Staging and prod behave as that spec says.

## Requirements

1. **Upstream config.** A deployment borrows when both `METRICOOL_UPSTREAM_CONVEX_URL` and `METRICOOL_UPSTREAM_SECRET` are set (declared in `convex/convex.config.ts`). These are the Convex URL and server secret of the deployment that owns the chain. They are set on dev only, from dev Infisical, and point at staging. When unset, the deployment owns its own chain, as before.
2. **Token requests forward.** `metricoolAuth:getFreshMetricoolAccessToken` still checks the caller's local server secret. On a borrowing deployment it then forwards `rejectedAccessToken` to the upstream action of the same name over the Convex HTTP API (30 s timeout) and returns the upstream result unchanged. It never reads or writes the local `metricoolAuth` row and never calls Metricool's token endpoint.
3. **No local keep-alive.** On a borrowing deployment, `metricoolAuth.keepAlive` returns `{ status: 'borrowed' }` without rotating or alerting. The upstream's keep-alive owns the chain.
4. **Flywheel preflight.** On a borrowing deployment, `flywheel.runFlywheel` reads health from the upstream's `metricoolAuth:getMetricoolAuthHealth`. If the status is not `ok`, it skips with reason `metricool_not_ready`, logs a warning, and posts no Slack alert (the upstream sends its own). It never forces a rotation.
5. **Shared account.** Dev and staging post through the same Metricool grant and therefore the same connected brands.

## Evidence

| Requirement          | Source                                                             | Live                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Upstream config    | Observed in source (`convex/metricoolAuth.ts`, `convex.config.ts`) | Values set in dev Infisical and on the dev Convex deployment on 2026-11-06                                                                                                                      |
| 2 Forwarding         | Observed in source                                                 | The exact upstream calls (`getMetricoolAuthHealth`, `getFreshMetricoolAccessToken` over `/api/query` and `/api/action`) returned `ok` from staging on 2026-11-06 (staging rotated v42 → v43)    |
| 3 Keep-alive         | Observed in source                                                 | Proven on dev 2026-11-06: `metricoolAuth:keepAlive` returned `{ status: 'borrowed' }`. Dev's `getFreshMetricoolAccessToken` returned `ok` with staging's chain version 43 and no extra rotation |
| 4 Flywheel preflight | Observed in source                                                 | **Not proven**                                                                                                                                                                                  |
| 5 Shared account     | n/a                                                                | **Not proven**                                                                                                                                                                                  |
