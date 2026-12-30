# Admin flags across Clerk environments

## Contract

- A signed-in staging admin can read and update production feature flags from `/admin-flags`.
- The staging page sends its Clerk JWT to the production app's `/api/admin/flags` route. The route accepts only the staging origin and verifies the staging issuer, `convex` audience, and signed `system_role`/`systemRole` admin claim.
- The production route targets only the production Convex deployment and uses its server-side mutation secret. Production Convex auth providers and the existing admin checks remain unchanged.
- Flag reads return the same rows as the direct admin query. Changed writes preserve the history row, actor/note fields, and existing Slack notification template. Repeating the current value is a no-op with no history row or Slack notification.
- Dev and staging flag clients continue to use their existing direct Convex authentication path.

## Evidence

- **Observed in production logs:** request `97ebab40c4d39102` and adjacent `featureFlags:listAll`/`setFlag` requests arrived with `identityType: unknown`; `setFlag` failed with `Admin access required to modify feature flags.`
- **Observed in configuration/source:** staging and production Clerk issuer and publishable-key values differ; each Convex deployment trusts only its configured `CLERK_JWT_ISSUER_DOMAIN`.
- **Observed in source:** the bridge verifies a staging admin JWT before calling secret-gated production flag functions; existing write history and Slack message construction are shared with `setFlag`.
- **Not proven:** deployed production app contains `CLERK_JWT_STAGING_ISSUER_DOMAIN`, and live cross-environment reads/writes succeed. This source candidate has not been deployed or exercised against the new route.
