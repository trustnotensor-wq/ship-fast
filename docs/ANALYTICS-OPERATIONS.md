# Analytics and session-replay operations

Operating manual for the two analytics services. Written so a reviewer can
answer, without reading any code: who owns it, what it records, what is masked,
how long it is kept, who can see it, what it is used for, and what to do when it
breaks.

|              | Plausible                                  | LogRocket                                  |
| ------------ | ------------------------------------------ | ------------------------------------------ |
| Purpose      | Aggregate traffic                          | Session replay for diagnostics and support |
| Hosting      | **Self-hosted**, Dokploy on exodus         | Vendor, reached through our own origin     |
| Endpoint     | `https://plausible.ship-fast.ai`           | `/api/logrocket/*` on `ship-fast.ai`       |
| Runs in      | All environments                           | **Production only**                        |
| Owner        | Ship Fast operators (`hello@ship-fast.ai`) | Ship Fast operators                        |
| Disclosed in | Privacy policy §3.4                        | Privacy policy §3.5                        |

## What is recorded

### Plausible

Page URL, referrer, and coarse device and country attributes. No cookies, no
cross-site identifier, no per-user profile. The tag is
`data-domain="ship-fast.ai"` and the script is served from our own subdomain, so
no request reaches a third party.

### LogRocket

DOM mutations and interaction events for the session, plus the request **method,
URL and status** of network calls. Where the customer is signed in, the replay is
tagged with their Clerk id, name and email so a session can be matched to a
support ticket.

**Masked before anything leaves the browser** (`logrocket-privacy.ts`):

| Category                    | Rule                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Everything typed            | `dom.inputSanitizer` masks every input, textarea and select — this is what carries the prompt                  |
| Authority headers           | `authorization`, `cookie`, `set-cookie`, `x-ship-fast-owner-secret`, `x-convex-auth`, `x-api-key` are replaced |
| Request and response bodies | **Dropped** unless the route is on a short known-safe list                                                     |

The body rule is a denylist of what may pass, not an allowlist of what to strip:
a route that is not explicitly safe is private, so a **new endpoint cannot start
leaking because nobody remembered to add it here**. Safe routes today:
`/api/health`, `/api/logrocket/*`, `/api/referrals/status`.

Rendered page text is deliberately **not** masked. Masking it would make a replay
useless for the support case it exists to serve, and the text on screen is the
customer's own generated site, which they can already see.

### What is therefore absent from a replay

Prompts, generated content, payment details, Clerk bearer tokens, the anonymous
owner secret, and moderation-blocked text. Proven by
`src/features/logrocket/client/logrocket-privacy.test.ts` — 28 tests including
the prompt, checkout, webhook, export and rewrite routes, plus an unknown future
route, a safe-path prefix that must not be borrowed
(`/api/healthcheck-internal`), and a safe path smuggled through a query string.

## Retention and access

- **Plausible**: retained in our own Postgres and ClickHouse on exodus. There is
  no third-party processor and no vendor retention clock; deletion is ours to
  perform.
- **LogRocket**: retained by the vendor under the plan's default. Because the
  replay contains no prompt, no payment data and no credential, the exposure of
  that retention is interaction telemetry and an account identifier.
- **Access**: the LogRocket dashboard is operator-only. Nothing in the product
  surfaces a replay to a customer or to another tenant.

## Non-production is off by design

`shouldEnableLogRocket` requires **all** of: a browser, a configured app id, a
production Vite build, and `hostname === 'ship-fast.ai'`. Localhost, staging and
preview deployments therefore cannot record, regardless of configuration. This
is a predicate rather than a flag precisely so it cannot be switched on by an
environment variable in the wrong place.

Verified continuously by `logrocket-init.test.ts`, and on the deployed service by
`bun run verify:release-smoke`, which asserts the replay script is served from
our origin and that the page contains no reference to `cdn.logrocket.com`.

## Analytics can never break the product

Both init paths are wrapped. A throw from the SDK — a blocked proxy, a 500ing
ingest route, a rejected app id — is swallowed rather than escaping the effect
and unmounting the tree. `logrocket-failure-isolation.test.tsx` proves this by
first demonstrating that the unguarded shape really does take the surface down,
so the guarded assertion cannot pass vacuously.

∴ Generation, preview and export do not depend on analytics being reachable.

## Plausible backup and restore

State lives in three Docker volumes on exodus:

```
shipfast-plausible-efcjaf_db-data       # Postgres: sites, users, settings
shipfast-plausible-efcjaf_event-data    # ClickHouse: the events themselves
shipfast-plausible-efcjaf_event-logs
```

**Backup**, verified 2026-08-03 — `pg_dump` produced 1,576,074 bytes and
ClickHouse reported 1,016 rows in `events_v2`:

```bash
ssh exodus 'sudo docker exec shipfast-plausible-efcjaf-plausible_db-1 \
  pg_dump -U postgres plausible_db' > plausible-db.sql

ssh exodus 'sudo docker exec shipfast-plausible-efcjaf-plausible_events_db-1 \
  clickhouse-client --query "SELECT * FROM plausible_events_db.events_v2 FORMAT Native"' \
  > plausible-events.native
```

**Restore** into a replacement stack:

```bash
cat plausible-db.sql | ssh exodus 'sudo docker exec -i <db-container> psql -U postgres plausible_db'
cat plausible-events.native | ssh exodus 'sudo docker exec -i <events-container> \
  clickhouse-client --query "INSERT INTO plausible_events_db.events_v2 FORMAT Native"'
```

**Health**: `https://plausible.ship-fast.ai/api/health` → `200`, and the script
at `/js/script.js` → `200`.

> **Open item.** Dokploy has **no scheduled backup configured for Plausible** —
> `/etc/dokploy/backups` contains only `outline`. The commands above are
> verified working, but nothing runs them on a schedule. Analytics history is
> not customer data and its loss is not a launch blocker, which is why this is
> recorded rather than fixed here; scheduling it is a Dokploy configuration
> change for the operator.

## Alerts

- **Plausible down**: `/api/health` non-200. Traffic figures stop; nothing
  customer-facing is affected.
- **Replay proxy down**: `/api/logrocket/cdn/logger.min.js` non-200. Recording
  stops; nothing customer-facing is affected, and the guard above guarantees it.
- **Replay recording off production**: would mean `shouldEnableLogRocket`
  regressed. The release smoke gate covers the positive case; the predicate
  tests cover the negative one.

Both appear in `bun run verify:release-smoke` as `analytics delivered` and
`replay is first-party`.

## Support use

1. Get the customer's email or Clerk id from the ticket.
2. Search LogRocket by that identifier.
3. The replay shows what they clicked and which requests failed with which
   status. It will **not** show what they typed or what came back — for that,
   read the session in the product as a super-admin, which is audited in
   `adminAuditEvents`.

## Evidence

- Privacy disclosure: `src/routes/privacy/-PrivacyPage.tsx` §3.4 and §3.5,
  asserted against the rendered page by
  `-privacy-analytics-disclosure.test.tsx`.
- No consent prompt is used, and a test asserts none appears.
