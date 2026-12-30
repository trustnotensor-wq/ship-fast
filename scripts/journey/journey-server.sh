#!/usr/bin/env bash
#
# journey-server.sh — app server for journey tests, on port 3100.
#
# Runs alongside the developer's own server on 3000 and never disturbs it.
# Three things make a journey run isolated and free:
#
#   1. Local Convex backend (127.0.0.1:3210) instead of the shared cloud dev
#      deployment, so each run has its own database and a fresh allowance.
#      The cloud deployment's anonymous and per-account allowances are spent,
#      which blocks generation before it starts.
#   2. Every provider host points at scripts/journey/journey-mock-llm.ts, so the real
#      pipeline runs but no provider is ever billed.
#   3. IPv4 binding. Clerk refuses an IPv6 literal as a sign-in redirect
#      target, and `vite dev` binds IPv6 only unless told otherwise.
#
# VITEST=true is load-bearing: packages/ship-fast-engine/src/env.ts loads
# .env/.env.local with `override: true`, which would clobber the exported
# CONVEX_URL and drag the app back to the cloud deployment. That variable is
# read in exactly one place in the codebase, so it changes nothing else.
#
# Prerequisites (see tests/maestro/JOURNEY-TESTING-STATUS.md):
#   bun run journeys:mock &                 # stub on :4010
#   convex local backend running on :3210 with functions pushed and env mirrored
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

PORT="${JOURNEY_PORT:-3100}"
MOCK_PORT="${JOURNEY_MOCK_PORT:-4010}"
CONVEX_LOCAL="${JOURNEY_CONVEX_URL:-http://127.0.0.1:3210}"

if [ ! -f .env.local ]; then
  echo "error: .env.local is missing; run 'bun run secrets:pull' first" >&2
  exit 1
fi

if ! curl -sf --max-time 3 "http://127.0.0.1:${MOCK_PORT}/__health" >/dev/null; then
  echo "error: mock LLM not reachable on ${MOCK_PORT}. Start it with 'bun run journeys:mock'." >&2
  exit 1
fi

if ! curl -sf --max-time 3 "${CONVEX_LOCAL}/version" >/dev/null; then
  echo "error: local Convex backend not reachable at ${CONVEX_LOCAL}." >&2
  exit 1
fi

# Inherit the developer's secrets (Clerk keys and friends), then override the
# few values that must differ for a journey run.
set -a
# shellcheck disable=SC1091
. ./.env.local
set +a

export VITEST=true

export CONVEX_URL="$CONVEX_LOCAL"
export VITE_CONVEX_URL="$CONVEX_LOCAL"

export GROQ_HOST="http://127.0.0.1:${MOCK_PORT}"
export OPENROUTER_HOST="http://127.0.0.1:${MOCK_PORT}/api"
export CEREBRAS_HOST="http://127.0.0.1:${MOCK_PORT}"
export NVIDIA_HOST="http://127.0.0.1:${MOCK_PORT}"
export POLLINATIONS_HOST="http://127.0.0.1:${MOCK_PORT}"
export GROQ_API_KEY=journey-mock-key
export OPENROUTER_API_KEY=journey-mock-key

# Empty key makes the runner fall back to free picsum images.
export PEXELS_API_KEY=""
export DISABLE_LIMIT=true

# The browser-callable APIs enforce an exact origin allow-list built from
# APP_ALLOWED_ORIGINS + APP_BASE_URL. Without the journey origin in it, the
# homepage Generate button fails with 403 "Origin is not allowed." — the
# request leaves the browser and is rejected, so the page just sits there with
# no visible error. curl is unaffected because it sends no Origin header,
# which is exactly what made this look like a broken button for so long.
export APP_BASE_URL="http://127.0.0.1:${PORT}"
export APP_ALLOWED_ORIGINS="http://127.0.0.1:${PORT},http://localhost:${PORT}"

echo "[journey-server] convex=${CONVEX_LOCAL} mock=:${MOCK_PORT} port=${PORT}"
# --config: the real config with live-reload disabled. A full page reload
# mid-run (Vite issues one for any file that cannot Fast Refresh, such as
# src/routes/__root.tsx) cancels the in-flight request and the run fails
# with no error anywhere.
exec ./node_modules/.bin/vite dev \
  --config scripts/journey/journey-vite.config.ts \
  --mode journey --port "$PORT" --host 127.0.0.1
