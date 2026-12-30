# Built by CI (.github/workflows/durable-agents-image.yml), never on exodus.
# Build context: the repository checkout (.dockerignore keeps .git, env files
# and keys out of every layer).
FROM node:24-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl imagemagick jq ripgrep \
  && rm -rf /var/lib/apt/lists/* \
  && command -v setpriv \
  && mkdir -p /data

# Trust boundary. The daemon runs as root and holds the secrets (Slack, Wafer,
# GitHub App). Every shell command the MODEL runs goes through this wrapper
# and executes as the unprivileged `node` user with no capabilities, so it
# cannot read the daemon's environment (/proc/1/environ), its SQLite, or
# write the root-owned repository snapshot.
RUN printf '%s\n' '#!/bin/sh' \
    'exec setpriv --reuid=node --regid=node --clear-groups --inh-caps=-all /bin/bash "$@"' \
    > /usr/local/bin/agent-shell \
  && chmod 755 /usr/local/bin/agent-shell

WORKDIR /repo/ops/durable-agents
COPY ops/durable-agents/package.json ops/durable-agents/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# The agents read the skill, the commands and the source they trace bugs to.
# Root-owned: readable by the model's shell, not writable.
COPY . /repo

ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA \
    REPO_DIR=/repo \
    DATA_DIR=/data \
    NODE_ENV=production

VOLUME /data
EXPOSE 4790
CMD ["node", "--disable-warning=ExperimentalWarning", "src/main.ts"]
