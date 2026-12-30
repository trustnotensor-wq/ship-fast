import { ConvexError } from 'convex/values'
import {
  collectFragmentIds,
  compileEditedPage,
  compileSiteNavigation,
} from '@ship-fast/engine/site-navigation.js'
import {
  HOME_MODULE_KEY,
  moduleKeyToRoute,
} from '@ship-fast/engine/site-model.js'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { scheduleSiteCssCompile } from '../site_css_schedule'

/**
 * How long a generation's planned subpage routes count as pages that exist
 * before they persist. Generation records them with the homepage and clears
 * them when its subpages settle; the bound only matters when a generation
 * dies before settling, so a dead run cannot keep links to pages that will
 * never exist.
 */
export const PENDING_SITE_ROUTES_TTL_MS = 15 * 60 * 1000

type SiteNavigationContext = {
  /**
   * Website clones keep their pages in `clonePages` with their own
   * navigation, not in `generatedModules`; their sources are never compiled.
   */
  cloned: boolean
  modules: Doc<'generatedModules'>[]
  /** Routes of every persisted page plus routes still being generated. */
  routes: string[]
  homeFragmentIds: Set<string>
}

const pendingRoutes = (session: Doc<'sessions'> | null, now: number) =>
  session?.pendingSiteRoutes !== undefined &&
  session.pendingSiteRoutesAt !== undefined &&
  now - session.pendingSiteRoutesAt < PENDING_SITE_ROUTES_TTL_MS
    ? session.pendingSiteRoutes
    : []

/**
 * Only complete HTML documents are page sources the compiler understands;
 * legacy generated-TSX sources (`href={...}`) pass through untouched.
 */
export const isHtmlPageSource = (source: string): boolean =>
  /^\s*(?:<!--[\s\S]*?-->\s*)*(?:<!doctype html\b|<html[\s>])/i.test(source)

export async function loadSiteNavigationContext(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  now: number,
): Promise<SiteNavigationContext> {
  const [modules, session] = await Promise.all([
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', sessionId),
      )
      .collect(),
    ctx.db.get(sessionId),
  ])
  const persisted = modules
    .filter((module) => module.status === 'succeeded')
    .map((module) => moduleKeyToRoute(module.moduleKey))
  const home = modules.find((module) => module.moduleKey === HOME_MODULE_KEY)
  return {
    cloned: session?.cloneMode === true,
    modules,
    routes: [...new Set([...persisted, ...pendingRoutes(session, now)])],
    homeFragmentIds: home ? collectFragmentIds(home.source) : new Set(),
  }
}

/**
 * The chokepoint every Convex write of a page source goes through (edits,
 * restores, clones, site edits, imports): the source is compiled against the
 * site's pages so every in-site link on it resolves.
 *
 * `rejectIntroducedDeadLinks` is for edits a person makes: a link they just
 * wrote to a page that does not exist is refused with `DEAD_PAGE_LINK`
 * instead of being silently deleted. Links that were already dead before the
 * write are pruned either way.
 */
export async function compilePageSource(
  ctx: Pick<QueryCtx, 'db'>,
  args: {
    sessionId: Id<'sessions'>
    moduleKey: string
    before?: string
    after: string
    now: number
    rejectIntroducedDeadLinks?: boolean
    context?: SiteNavigationContext
  },
): Promise<string> {
  if (!isHtmlPageSource(args.after)) return args.after
  const context =
    args.context ??
    (await loadSiteNavigationContext(ctx, args.sessionId, args.now))
  if (context.cloned) return args.after
  const currentRoute = moduleKeyToRoute(args.moduleKey)
  const result = compileEditedPage(args.before, args.after, {
    routes: [...context.routes, currentRoute],
    currentRoute,
    homeFragmentIds:
      args.moduleKey === HOME_MODULE_KEY ? undefined : context.homeFragmentIds,
  })
  if (args.rejectIntroducedDeadLinks && result.introducedDeadLinks.length > 0)
    throw new ConvexError({
      code: 'DEAD_PAGE_LINK',
      message: `This site has no page at ${result.introducedDeadLinks.join(', ')}. Link to one of its pages, a section, or an external URL.`,
      links: result.introducedDeadLinks,
    })
  return result.html
}

/**
 * Generation's final step: recompile every page's CURRENT source against the
 * pages that actually persisted, and stop treating planned routes as pages.
 * Runs atomically on the stored sources, so a user edit made while subpages
 * were generating is kept and still loses links to pages that failed.
 */
export async function settleSiteNavigation(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  sessionId: Id<'sessions'>,
  now: number,
): Promise<{ changed: string[]; routes: string[] }> {
  const session = await ctx.db.get(sessionId)
  if (session === null || session.cloneMode === true)
    return { changed: [], routes: [] }
  if (session.pendingSiteRoutes !== undefined)
    await ctx.db.patch(sessionId, {
      pendingSiteRoutes: undefined,
      pendingSiteRoutesAt: undefined,
    })
  const context = await loadSiteNavigationContext(ctx, sessionId, now)
  const persisted = context.modules.filter(
    (module) => module.status === 'succeeded',
  )
  const routes = persisted.map((module) => moduleKeyToRoute(module.moduleKey))
  const changed: string[] = []
  for (const module of persisted) {
    if (!isHtmlPageSource(module.source)) continue
    const compiled = compileSiteNavigation(module.source, {
      routes,
      currentRoute: moduleKeyToRoute(module.moduleKey),
      homeFragmentIds:
        module.moduleKey === HOME_MODULE_KEY
          ? undefined
          : context.homeFragmentIds,
    })
    if (compiled.html === module.source) continue
    changed.push(module.moduleKey)
    await ctx.db.patch(module._id, { source: compiled.html, updatedAt: now })
    await scheduleSiteCssCompile(ctx, compiled.html)
    if (module.moduleKey !== HOME_MODULE_KEY) continue
    // The current preview row mirrors the homepage source.
    if (session.previewVersion === undefined || session.previewVersion < 1)
      continue
    const preview = await ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', sessionId).eq('version', session.previewVersion!),
      )
      .first()
    if (preview === null) continue
    const compileHome = (source: string) =>
      compileSiteNavigation(source, { routes, currentRoute: '/' }).html
    await ctx.db.patch(preview._id, {
      ...(preview.generatedSource !== undefined
        ? { generatedSource: compileHome(preview.generatedSource) }
        : {}),
      ...(preview.html !== undefined
        ? { html: compileHome(preview.html) }
        : {}),
    })
  }
  return { changed, routes }
}
