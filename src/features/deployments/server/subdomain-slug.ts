import { BASE_DOMAIN } from '@/lib/site-config'

import { deploymentSlugFromHostname } from './subdomain-slug-core'

export { RESERVED_HOST_LABELS } from './subdomain-slug-core'

/**
 * Client-safe base domain for subdomain slug resolution.
 *
 * `BASE_DOMAIN` from `site-config` reads `process.env.NEXT_PUBLIC_BASE_DOMAIN`,
 * which Vite does NOT replace in client bundles (only `import.meta.env.*` is
 * replaced). On the client, `BASE_DOMAIN` falls back to `'ship-fast.ai'`
 * regardless of the actual env, so subdomain detection fails on `.ship-fast.test`
 * or other non-default base domains.
 *
 * This reads `import.meta.env.NEXT_PUBLIC_BASE_DOMAIN` first (which Vite DOES
 * replace via `envPrefix`), then falls back to `BASE_DOMAIN` for SSR.
 */
const CLIENT_BASE_DOMAIN: string =
  (import.meta.env.NEXT_PUBLIC_BASE_DOMAIN as string | undefined)?.trim() ||
  BASE_DOMAIN

/**
 * Resolve a Ship Fast deployment slug from a hostname (or any host string).
 * Returns `undefined` for the base domain, `www`, reserved host labels,
 * multi-label subdomains, or non-matching hosts.
 *
 * Pure / client-safe — only depends on `BASE_DOMAIN`. Shared by the public
 * metadata routes, the router-level subdomain rewrite, and tests so every
 * path derives the slug from the exact same logic.
 */
export function getDeploymentSlugFromHostname(
  hostname: string,
): string | undefined {
  return deploymentSlugFromHostname(hostname, CLIENT_BASE_DOMAIN)
}
