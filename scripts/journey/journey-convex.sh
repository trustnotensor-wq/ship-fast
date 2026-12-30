#!/usr/bin/env bash
#
# journey-convex.sh — run a Convex CLI command against the LOCAL journey
# backend without letting it touch the developer's .env.local.
#
# Why this exists
# ---------------
# The Convex CLI records "which deployment am I talking to" by editing
# .env.local in the working directory. Pointed at a local backend it will
# either DELETE the CONVEX_DEPLOYMENT line or REWRITE it to `local:…` —
# both behaviours were observed. Either one silently repoints the developer's
# own dev server at the local backend the next time it restarts.
#
# Guarding a single line is not enough: a guard that only re-adds a *missing*
# line leaves a *rewritten* one in place, which is exactly how this slipped
# through once. So this takes the strongest position available — the CLI is
# never allowed to leave any edit behind:
#
#   1. snapshot .env.local byte-for-byte
#   2. run the command
#   3. restore the snapshot unconditionally, and report if anything differed
#
# Write-protecting the file instead does not work: the CLI hard-fails with
# EACCES rather than skipping the write.
#
#   bash scripts/journey/journey-convex.sh dev --once      # push functions to local
#   bash scripts/journey/journey-convex.sh env list        # inspect local env
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

ENV_FILE=".env.local"
LOCAL_DEPLOYMENT="${JOURNEY_CONVEX_DEPLOYMENT:-local:local-livio_gamassia_bd4c0-ship_fast}"
SELECTOR_FILE="$(mktemp -t journey-convex-selector)"
SNAPSHOT="$(mktemp -t journey-env-snapshot)"

# Node 20/22/24 is required to deploy "use node" actions; the default runtime
# here is newer than Convex supports.
NODE22="$HOME/.nvm/versions/node/v22.22.3/bin"
[ -d "$NODE22" ] && export PATH="$NODE22:$PATH"

cleanup() { rm -f "$SELECTOR_FILE" "$SNAPSHOT"; }
trap cleanup EXIT

if [ ! -f "$ENV_FILE" ]; then
  echo "error: $ENV_FILE is missing; run 'bun run secrets:pull' first" >&2
  exit 1
fi

cp "$ENV_FILE" "$SNAPSHOT"
printf 'CONVEX_DEPLOYMENT=%s\n' "$LOCAL_DEPLOYMENT" > "$SELECTOR_FILE"

# Run the CLI in the background and keep watch over .env.local for as long as
# it lives. Restoring only after the command exits is not enough: `convex dev`
# is a watch process that never exits, and it writes to .env.local at startup —
# so the file would stay corrupted for the whole session. That is precisely how
# this slipped through the first time.
bunx convex "$@" --env-file "$SELECTOR_FILE" &
cli_pid=$!

restores=0
while kill -0 "$cli_pid" 2>/dev/null; do
  if ! cmp -s "$SNAPSHOT" "$ENV_FILE"; then
    cp "$SNAPSHOT" "$ENV_FILE"
    restores=$((restores + 1))
    echo "[journey-convex] reverted a Convex CLI edit to $ENV_FILE (#$restores)" >&2
  fi
  sleep 1
done

wait "$cli_pid"
code=$?

# Final sweep: the CLI may have written on its way out.
if ! cmp -s "$SNAPSHOT" "$ENV_FILE"; then
  cp "$SNAPSHOT" "$ENV_FILE"
  restores=$((restores + 1))
  echo "[journey-convex] reverted a Convex CLI edit to $ENV_FILE (#$restores, on exit)" >&2
fi

exit $code
