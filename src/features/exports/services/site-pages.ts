/**
 * Multi-page site helpers shared by every export/deploy target.
 *
 * A generated site is home (`artifact.html`, route `/`) plus zero or more
 * subpages (`artifact.pages`). Page routes become file paths (`about/index.html`,
 * `app/about/page.tsx`) and URL keys, so every route is validated here once:
 * a route that is not a plain slug path is rejected instead of being written
 * somewhere unexpected.
 */

import type {
  StableEngineArtifact,
  StableSitePage,
} from './stable-artifact-contract'
import { normalizeZipEntryPath } from './zip-builder'
import { isSiteRoute } from '@ship-fast/engine/site-navigation.js'

export const HOME_ROUTE = '/'

/**
 * Segments of a subpage route; throws for anything that is not a generated
 * page route (`isSiteRoute`: one or two lowercase slug segments), so no
 * route can be written as an unexpected path or collide with `index.html`,
 * `sitemap.xml`, `robots.txt`, `llms.txt` or `README.md`.
 */
export function subpageRouteSegments(route: string): string[] {
  if (!isSiteRoute(route))
    throw new Error(`Unsafe page route for export: ${JSON.stringify(route)}`)
  return route.slice(1).split('/')
}

/** `index.html` for home, `<route>/index.html` for a subpage. */
export function pageHtmlFilePath(route: string): string {
  if (route === HOME_ROUTE) return 'index.html'
  return normalizeZipEntryPath(
    `${subpageRouteSegments(route).join('/')}/index.html`,
  )
}

/**
 * Every page of the artifact, home first, then subpages sorted by route.
 * Validates every subpage route and rejects duplicates.
 */
export function artifactSitePages(
  artifact: Pick<StableEngineArtifact, 'html' | 'pages'>,
): StableSitePage[] {
  const seen = new Set<string>([HOME_ROUTE])
  const subpages: StableSitePage[] = []
  for (const page of artifact.pages ?? []) {
    subpageRouteSegments(page.route)
    if (seen.has(page.route)) {
      throw new Error(`Duplicate page route for export: ${page.route}`)
    }
    seen.add(page.route)
    subpages.push(page)
  }
  subpages.sort((left, right) => left.route.localeCompare(right.route))
  return [{ route: HOME_ROUTE, html: artifact.html }, ...subpages]
}
