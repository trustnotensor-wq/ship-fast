#!/usr/bin/env bash
# Source of truth: specs/architecture/dokploy-infisical-env.md (installed copy: /opt/ship-fast/bin/refresh-geolite.sh)
# Weekly GeoLite2-Country refresh for Ship Fast (prod + staging share the file).
# The MaxMind license key is read from Infisical (prod, /MAXMIND_LICENSE_KEY) at
# run time and never written to disk. Credentials: /etc/ship-fast/geolite-infisical.env
# (the Dokploy "prod" Infisical provider identity, root-only).
set -euo pipefail
. /etc/ship-fast/geolite-infisical.env
B=https://infisical.ship-fast.ai
P=4801759a-fe3a-4928-a9fc-10c3991a7d43
TOKEN=$(curl -sf -m 20 -X POST "$B/api/v1/auth/universal-auth/login" -H 'content-type: application/json' \
  -d "{\"clientId\":\"$INFISICAL_CLIENT_ID\",\"clientSecret\":\"$INFISICAL_CLIENT_SECRET\"}" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).accessToken))')
MAXMIND_LICENSE_KEY=$(curl -sf -m 20 -H "Authorization: Bearer $TOKEN" "$B/api/v3/secrets/raw/MAXMIND_LICENSE_KEY?workspaceId=$P&environment=prod&secretPath=/" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).secret.secretValue))')
export MAXMIND_LICENSE_KEY MAXMIND_DB_PATH=/opt/ship-fast/geoip/GeoLite2-Country.mmdb
exec node /opt/ship-fast/bin/fetch-geolite.mjs
