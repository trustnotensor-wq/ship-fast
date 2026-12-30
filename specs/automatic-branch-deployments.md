# Automatic Branch Deployments

## Contract

- A push to `develop` builds the `staging` image and triggers the existing Dokploy staging webhook.
- A push to `main` builds the `prod` image and triggers the existing Dokploy production webhook.
- Each webhook keeps its dedicated CI-only virtual ref (`ci/deploy` for staging and `ci/deploy-prod` for production), preventing one environment's deployment signal from matching the other app.
- Manual workflow dispatch remains available. Dispatching a `prod` image continues to use the production webhook; `staging` and `dev` tags continue to use the staging webhook.
- Deployment steps fail when the corresponding webhook rejects the request or the configured webhook secret is missing.

## Evidence

- Source behavior: observed in `.github/workflows/build-image.yml`.
- Automatic deployment after a merged PR: not proven by this source change alone; verify from a successful `main` and `develop` workflow run and the resulting application releases.
