import { internal } from '../_generated/api'
import type { MutationCtx } from '../_generated/server'
import { siteCssSourceHash, TAILWIND_PLAY_CDN_SCRIPT } from './site_css'

/**
 * A compile scheduled this long ago without a stored result is presumed lost
 * (the action crashed) and may be scheduled again by the next write.
 */
export const SITE_CSS_COMPILE_RETRY_MS = 5 * 60_000

/**
 * Schedule the Tailwind compile of a page source the mutation just stored
 * (`generatedModules.source`), so the page's first view is served with its
 * stylesheet. Called by every mutation that writes or replaces a page source.
 *
 * Deduped by the source key: nothing is scheduled when the stylesheet (or an
 * "unsupported" marker) is already stored or a compile of the same source is
 * pending. Pages without the Play CDN are skipped (nothing to compile). The
 * compile runs in the Convex Node runtime (`siteCssCompiler.compile`), never
 * on the app server, and only once the calling mutation commits.
 */
export async function scheduleSiteCssCompile(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  source: string,
): Promise<void> {
  if (!TAILWIND_PLAY_CDN_SCRIPT.test(source)) return
  const sourceHash = siteCssSourceHash(source)
  const stored = await ctx.db
    .query('compiledSiteCss')
    .withIndex('by_sourceHash', (index) => index.eq('sourceHash', sourceHash))
    .first()
  if (stored !== null) return
  const now = Date.now()
  const pending = await ctx.db
    .query('siteCssCompileJobs')
    .withIndex('by_sourceHash', (index) => index.eq('sourceHash', sourceHash))
    .first()
  if (pending !== null) {
    if (now - pending.scheduledAt < SITE_CSS_COMPILE_RETRY_MS) return
    await ctx.db.patch('siteCssCompileJobs', pending._id, { scheduledAt: now })
  } else {
    await ctx.db.insert('siteCssCompileJobs', { sourceHash, scheduledAt: now })
  }
  await ctx.scheduler.runAfter(0, internal.siteCssCompiler.compile, {
    sourceHash,
    source,
  })
}
