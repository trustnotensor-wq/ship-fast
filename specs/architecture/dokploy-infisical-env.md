# Dokploy runtime env comes from Infisical references

Status: in force since 2026-11-03. Applies to the Dokploy apps `ship-fast-i6bg7c`
(production, ship-fast.ai) and `ship-fast-staging` (staging.ship-fast.ai) on exodus.

## Rule

Infisical is the only copy of every runtime value. Dokploy holds **references**,
never values.

Dokploy's secrets provider ("Settings → Secrets Providers") has three Infisical
providers. Each reads project `4801759a-fe3a-4928-a9fc-10c3991a7d43`, path `/`:

| Dokploy provider | Infisical env | Assigned Dokploy environment |
| ---------------- | ------------- | ---------------------------- |
| `prod`           | `prod`        | production                   |
| `staging`        | `staging`     | staging                      |
| `development`    | `dev`         | development                  |

At deploy time Dokploy resolves `${{vault.<provider>.<KEY>}}` in the app env
and writes the result into the swarm service spec. **It resolves only keys the
app env names.** A key set in Infisical but not referenced in the Dokploy app
env never reaches the container, and every redeploy rebuilds the spec without it.
This is how the Whop and MaxMind keys disappeared on 2026-11-03 at 08:25 UTC
(prod) and 08:49 UTC (staging). A runtime `docker service update --env-add`
survived only until the next deploy.

## Adding or changing a runtime variable

1. Set the value in Infisical (`infisical secrets set KEY=value --env=<prod|staging>`).
   Store it unquoted: Dokploy injects the raw string.
2. Nothing to add in Dokploy: per the owner (2026-11-05) the app receives the
   Infisical environment directly, so a new key needs no Dokploy line. (Older
   setup: one reference line per key, e.g. `KEY=${{vault.prod.KEY}}`.)
3. Redeploy. A reference to a key missing from Infisical fails the deploy with
   `Secret "KEY" not found in vault provider`. It does not silently drop the key.

Changing an existing value needs only step 1 plus a redeploy.

On 2026-11-03 both app envs were migrated to references only. Seven references
were added: `WHOP_API_KEY`, `WHOP_API_BASE_URL`, `WHOP_COMPANY_ID`,
`WHOP_PRO_PLAN_ID`, `WHOP_PRO_PRODUCT_ID`, `WHOP_WEBHOOK_SECRET` and
`MAXMIND_DB_PATH`. The Dokploy-only literals were also converted to references:
`SHARE_BONUS_MUTATION_SECRET` (both apps), and `CONTENT_MODERATION_MUTATION_SECRET`,
`ZAI_API_KEY`, `TYPESAFE_API_KEY` and `INCEPTION_API_KEY` (staging). Each
conversion was made only after confirming that Infisical held the identical
value (SHA-256 match). Staging `VITE_LOGROCKET_APP_ID` had a trailing space
after its reference, which was removed.

On 2026-11-05 the referral reward added two app keys, `WHOP_PRO_REFERRAL_PLAN_ID`
and `RAZORPAY_PRO_REFERRAL_PLAN_ID` (dev, staging and prod in Infisical). If the
app does not receive them, an unlocked referrer checks out on the full plan and
gets the discount afterwards instead (Whop promo, Razorpay plan switch or
per-cycle refund). `bun scripts/verify/verify-price-book.ts` checks the plans
behind both keys.

The Convex deployment's own environment (`bunx convex env list`, not Infisical
injection) must hold `APP_BASE_URL` (the web app's origin) and
`BILLING_WEBHOOK_MUTATION_SECRET` equal to the web app's value: the
`referrals.applyReferralReward` action calls `${APP_BASE_URL}/api/referrals/apply-reward`
with that secret. Both were present and matching on staging and prod on 2026-11-05.

`DUB_PARTNERS_ENABLED` is `false` in prod since 2026-11-05 (the Dub stack was
taken down; no Dub partners or events existed). `VITE_DUB_PARTNERS_ENABLED` is
baked into the client at build time from the `BUILD_ENV_PROD` GitHub secret,
not from Infisical.

## GeoLite2 database mount

Gateway routing (`src/lib/ip-country.ts`) reads the MaxMind database from
`MAXMIND_DB_PATH=/geoip/GeoLite2-Country.mmdb`. Both apps have a Dokploy bind
mount from `/opt/ship-fast/geoip` on exodus to `/geoip`. It is configured in
Dokploy (app → Advanced → Volumes), because it is a host path, not a variable.

The file is refreshed by the systemd timer `ship-fast-geolite.timer` on exodus
(Wed and Sat 06:00 UTC, persistent). The files are in `scripts/ops/geolite/`:

- `refresh-geolite.sh` (installed at `/opt/ship-fast/bin/`) reads
  `MAXMIND_LICENSE_KEY` from Infisical prod at run time and never writes it to
  disk. It then runs `scripts/fetch-geolite.mjs` (installed at
  `/opt/ship-fast/bin/fetch-geolite.mjs`), which verifies the published SHA-256
  and atomically renames the file into place.
- The service authenticates as the Dokploy `prod` provider's Infisical
  identity. Its credentials are in `/etc/ship-fast/geolite-infisical.env`
  (root, 0600). If that identity's client secret is rotated, update this file
  too.

Install or reinstall (as root on exodus):

```sh
install -d -m 755 /opt/ship-fast/bin && install -d -m 700 /etc/ship-fast
install -m 644 scripts/fetch-geolite.mjs /opt/ship-fast/bin/
install -m 700 scripts/ops/geolite/refresh-geolite.sh /opt/ship-fast/bin/
install -m 644 scripts/ops/geolite/ship-fast-geolite.{service,timer} /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now ship-fast-geolite.timer
systemctl start ship-fast-geolite.service && journalctl -u ship-fast-geolite -n 5
```

## Dokploy's own secrets

Until 2026-11-03, Dokploy ran without `BETTER_AUTH_SECRET` or `ENCRYPTION_KEY`
and fell back to its hardcoded public default `better-auth-secret-123456789`.
Anyone who knew that string could forge Dokploy sessions and decrypt every
`enc:v1:` value in its database. Both secrets were rotated:

- New values are stored in Infisical prod, folder `/dokploy`, as
  `DOKPLOY_BETTER_AUTH_SECRET` and `DOKPLOY_ENCRYPTION_KEY`. They are mounted
  into the `dokploy` swarm service as Docker secrets `dokploy-auth-secret` and
  `dokploy-encryption-key`, via `BETTER_AUTH_SECRET_FILE` and
  `ENCRYPTION_KEY_FILE`.
- Dokploy's official `security/0.29.3.sh` rotates only the auth secret, and it
  re-encrypts only 2FA records (there were 0). Without a dedicated
  `ENCRYPTION_KEY`, the env encryption key is derived from the auth secret, so
  that script alone would have made every encrypted env unreadable. Instead,
  all 7 `enc:v1:` values (3 `application.env`, 4 `compose.env`) were
  re-encrypted under the new `ENCRYPTION_KEY` in a single transaction before
  the restart. A pre-rotation `pg_dump` is in `/root/dokploy-backups/` on exodus.
- Dokploy sessions issued before the rotation are invalid, so users must sign
  in again. API keys are unaffected.
- To rotate again: the auth secret can change freely. The encryption key needs
  the same re-encryption step, because Dokploy decrypts with
  `[ENCRYPTION_KEY, derived(BETTER_AUTH_SECRET)]` and nothing older.

## Evidence (2026-11-03)

- After the rotation, every encrypted value decrypted with the new key
  (7/7, 0 failures). The Dokploy UI returned 200, and the deprecated-auth
  warning was gone from its logs.
- Post-rotation webhook redeploys of both apps (Dokploy's
  `/api/deploy/<token>`, the same call CI makes) completed. Production's
  spec gained the seven keys and the Dokploy `/geoip` bind. Nine production
  values (`WHOP_*`, `MAXMIND_DB_PATH`, `SHARE_BONUS_MUTATION_SECRET`,
  `BILLING_WEBHOOK_MUTATION_SECRET`) matched Infisical prod by SHA-256.
  ship-fast.ai and staging.ship-fast.ai returned 200.
- A Standard Webhooks request signed with Infisical's `WHOP_WEBHOOK_SECRET`
  was accepted by both webhooks (`200 {"ignored":true,"reason":"other_company"}`).
  A forged signature was rejected with `400`.
- The CI staging deploy (Build Image run 41607469753, Dokploy deploy at
  09:03:34 UTC) also kept all seven keys and the mount.

- Staging Dokploy deploy at 09:00:19 UTC, the first deploy after the migration,
  produced a spec with all seven keys and the `/geoip` bind (`ReadOnly=false`,
  which is Dokploy's mount, not the earlier hand-made read-only one). The
  container's `WHOP_*`, `MAXMIND_DB_PATH`, `SHARE_BONUS_MUTATION_SECRET` and
  `VITE_LOGROCKET_APP_ID` values matched Infisical staging by SHA-256. The
  GeoLite file was readable in the container.
- `systemctl start ship-fast-geolite.service` installed GeoLite2-Country
  (3,401,659 bytes, checksum verified).
