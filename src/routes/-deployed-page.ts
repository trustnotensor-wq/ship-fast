import { stripSubdomainRoutePrefix } from '@/features/deployments/server/subdomain-rewrite'
import { extractSubdomainPageSlugFromPath } from '@/lib/preview-page-navigation'

// Kept apart from the site viewer component: the `/deployed/$slug` loader
// imports this, and anything a loader imports ships in the main client chunk.

/**
 * The stored page a `/deployed/<slug>/<rest>` path shows (`null` = home).
 * On a subdomain the server render routes `/deployed/<slug>/deployed/<slug>
 * /<rest>` — the Nitro middleware and the router's `rewrite.input` each add
 * the prefix (and Start's canonical-URL check relies on that) — while the
 * browser routes `/deployed/<slug>/<rest>`; strip up to two prefixes so both
 * sides name the same page.
 */
export const deployedPageFromPathname = (pathname: string): string | null => {
  let path = pathname
  for (let pass = 0; pass < 2; pass += 1) {
    const rest = stripSubdomainRoutePrefix(path)
    if (rest === null) break
    path = rest
  }
  return extractSubdomainPageSlugFromPath(path)
}
