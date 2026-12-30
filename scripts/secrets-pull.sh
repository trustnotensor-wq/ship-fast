#!/usr/bin/env bash
#
# Pull an Infisical environment into a dotenv file, atomically.
#
# Why this exists instead of a one-liner in package.json:
#
#   infisical export --env=dev --format=dotenv > .env.local
#
# The shell creates and TRUNCATES `.env.local` before `infisical` has even
# started, let alone succeeded. An expired login, a network blip, or a typo in
# the environment name therefore leaves a ZERO-BYTE env file behind — which is
# exactly the empty-secret failure mode the application code guards against,
# arrived at by the tooling meant to prevent it. The redirection also swallows
# the exit status, so the command reports success.
#
# This writes to a temp file, checks the exit status AND that the output is
# non-empty and dotenv-shaped, and only then moves it into place. On any
# failure the previous file is left untouched.
#
# Usage: scripts/secrets-pull.sh <env> <destination>
set -euo pipefail

ENVIRONMENT="${1:?usage: secrets-pull.sh <env> <destination>}"
DESTINATION="${2:?usage: secrets-pull.sh <env> <destination>}"

if [ "$ENVIRONMENT" = "prod" ]; then
  cat >&2 <<'WARNING'

  ############################################################################
  WARNING: this materialises PRODUCTION secrets to a plaintext file on disk.

  Prefer running the command against Infisical directly, so the values only
  ever exist in the process environment:

      infisical run --env=prod -- <your command>

  If you genuinely need the file, delete it the moment you are done. It is
  gitignored, but a plaintext production secret on a laptop is a laptop-shaped
  breach.
  ############################################################################

WARNING
fi

TEMP_FILE="$(mktemp "${DESTINATION}.XXXXXX.tmp")"
cleanup() { rm -f "$TEMP_FILE"; }
trap cleanup EXIT

if ! infisical export --env="$ENVIRONMENT" --format=dotenv > "$TEMP_FILE"; then
  echo "[secrets-pull] infisical export failed for env=$ENVIRONMENT — '$DESTINATION' left unchanged." >&2
  exit 1
fi

if [ ! -s "$TEMP_FILE" ]; then
  echo "[secrets-pull] infisical returned an EMPTY export for env=$ENVIRONMENT — '$DESTINATION' left unchanged." >&2
  echo "[secrets-pull] Check that you are logged in (\`infisical login\`) and that the environment exists." >&2
  exit 1
fi

if ! grep -qE '^[A-Za-z_][A-Za-z0-9_]*=' "$TEMP_FILE"; then
  echo "[secrets-pull] infisical output for env=$ENVIRONMENT is not dotenv-shaped — '$DESTINATION' left unchanged." >&2
  exit 1
fi

mv "$TEMP_FILE" "$DESTINATION"
trap - EXIT
chmod 600 "$DESTINATION"

echo "[secrets-pull] wrote $(grep -cE '^[A-Za-z_][A-Za-z0-9_]*=' "$DESTINATION") variables to $DESTINATION (env=$ENVIRONMENT)"
