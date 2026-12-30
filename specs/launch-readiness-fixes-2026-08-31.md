# Launch Readiness Fixes — 2026-08-31

Status: Implemented on `develop`; staging-verified where noted · Date: 2026-08-31

## Scope

One delivery covering the P0/P1 items of the launch-readiness plan: revenue-path
guards, cost control, server observability, conversion-funnel repairs, and
QA-gate/SEO hygiene. Production deploys from `main`; these changes reach
production when `develop` is merged (owner decision, pending).

## Delivered behavior

### Revenue guards

- Boot-time Razorpay credential probe (`server/plugins/razorpay-credential-probe.ts`
  → `src/features/billing/server/razorpay-credential-probe.ts`): one authenticated
  GET at server startup; on 401/failure logs and sends a Slack alert through the
  existing shared notifier. Skips silently when billing env is absent. Never
  blocks startup; never logs the secret.
- Billing webhook alerting (`webhook-api-response.ts`): every lost-payment-event
  path (missing mutation secret 503, mutation-failure 502s) now logs and alerts
  Slack with provider, verified event type, and status. Signature 400s excluded.
  Per-kind 15-minute alert throttle.

### Cost control

- `TRUSTED_PROXY_IP_HEADERS` (empty = trust-none) and `MODEL_DAILY_CALL_CAP=2000`
  are required prod configuration, enforced by `scripts/lib/config-drift-lib.mjs`.
  Values live in Infisical prod/staging and both Dokploy app envs.
- `admitModelCall` now guards every LLM-dispatching route: session create
  (non-draft), clone, section-edit, random-prompt — in addition to the three
  routes that already had it.
- Rate-limit maps self-clean (lazy sweep, ≤1 full sweep per map per 10 min).

### Observability

- Export money-path logging migrated from `console.*` to the OTLP logger
  (23 sites in `create-export-response.ts`).
- `scripts/verify/verify-post-deploy-smoke.mjs`: post-deploy gate for `/`, `/pricing`,
  robots, sitemap, and a draft `POST /api/sessions/create` (drafts consume no
  quota and start no generation). Non-zero exit on any failure.
- Proof/funnel event recording failures are no longer swallowed silently.

### Conversion funnel

- Anonymous→signed-in sign-in now closes the paywall and resubmits the stashed
  prompt (previously a dead end that discarded the prompt).
- Quota display: shown to anonymous visitors only (spec §Conversion bans
  pre-generation allowance messaging for signed-in users); live quota reflects
  min(daily, per-IP monthly); both quota queries filter non-counting drafts
  BEFORE applying the cap (undercount fix). _Superseded 2026-10-19: signed-in
  free users are now counted per account only (daily + monthly per userId);
  the per-IP cap applies to anonymous visitors only (CGNAT)._
- FirstGenToast: share step still never appears before deployment `ready`; a
  60-second readiness timeout (or a failed deploy) advances directly to the
  "Generate another" step; anonymous shares claim the +1 share bonus; a
  localStorage seen-guard prevents re-showing.
- Value receipt: weekly price reframe works for ₹ (e.g. "Less than ₹231/week");
  the signed-in "Share & earn" paywall variant was removed (the backend has no
  authenticated share bonus — the promise could not be honored).
- `POST /api/sessions/create` returns 400 (not 500) for a non-draft request
  with an empty prompt.

### Hygiene

- Dead test wiring removed from `package.json`, git hooks, `ci.yml`,
  `journey-tests.yml`, `verify-quality-exit.ts` (tests were deliberately
  deleted in `ba069af52`; the gates now run their remaining real checks).
- Static `public/robots.txt` and `public/sitemap.xml` deleted; the dynamic
  routes are the single source. App robots policy gained `/playground`,
  `/eval`, `/feedback`, `/health` disallows and exact-page (no trailing slash)
  matching.

## Evidence

- Type evidence: `bun run typecheck` → exit 0 on the full tree.
- Staging (develop code + new env, after redeploy): spoofed
  `cf-connecting-ip` values and a clean request all resolve to the same
  anonymous quota bucket (header no longer trusted); draft
  `POST /api/sessions/create` → 200 `{sessionId, remaining}`.
- Production (main + new env, after redeploy): container env contains
  `TRUSTED_PROXY_IP_HEADERS=`, `MODEL_DAILY_CALL_CAP=2000`,
  `OTEL_EXPORTER_OTLP_ENDPOINT`; smoke gate 7/8 (the failing check is the
  pre-existing `main` session-create 500, fixed by merging `develop`).
- Razorpay: prod live key authenticates (HTTP 200) and the configured plan is
  ₹999.00/month INR monthly; both webhook routes reject bad signatures with 400.
  Owner confirmed the dashboard webhook URL and a past successful checkout.
- Not proven: funnel UI flows in a live browser session; the Nitro startup
  probe on a real production boot; Slack alert delivery from production.

## Known drift (reported, not resolved here)

`specs/PRODUCT-SPEC.md` §Pricing mandates a two-proof-event free allowance with
no daily/monthly resets; the shipped product meters 2/day anonymous, 5/day
signed-in, 10/month. This predates this delivery and requires an owner decision
before either the spec or the metering model changes.
