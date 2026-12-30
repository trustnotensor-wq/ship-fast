import { internalMutation } from './_generated/server'
import {
  getGalleryCategoryOptions,
  isPublicShowcaseSession,
} from './lib/gallery_helpers'

export const GALLERY_STATS_KEY = 'gallery'

/**
 * Materialized public-gallery totals + category counts.
 *
 * `listPublicSessions` paginates the sessions index per call instead of
 * collect()-ing the whole table — but the UI still needs accurate `total`,
 * `totalPages` and `availableCategories`. Those aggregates come from this doc,
 * refreshed on a 5-minute cron: one table scan per interval instead of one per
 * call (was the dominant Database I/O consumer on the deployment).
 *
 * Freshness bound: totals/categories lag reality by ≤ the cron interval;
 * list items themselves are always live from the paginated index read.
 */
export const refreshGalleryStats = internalMutation({
  args: {},
  handler: async (ctx) => {
    const allSessions = await ctx.db
      .query('sessions')
      .withIndex('by_createdAt')
      .collect()
    const visible = allSessions.filter(isPublicShowcaseSession)
    // Mirrors the by_public_createdAt (isPrivate === false) index range the
    // public gallery reads — docs where isPrivate is unset are not public.
    const publicVisible = visible.filter(
      (session) => session.isPrivate === false,
    )

    const stats = {
      publicTotal: publicVisible.length,
      adminTotal: visible.length,
      publicCategories: getGalleryCategoryOptions(publicVisible),
      adminCategories: getGalleryCategoryOptions(visible),
      updatedAt: Date.now(),
    }

    const existing = await ctx.db
      .query('galleryStats')
      .withIndex('by_key', (index) => index.eq('key', GALLERY_STATS_KEY))
      .unique()

    existing === null
      ? await ctx.db.insert('galleryStats', {
          key: GALLERY_STATS_KEY,
          ...stats,
        })
      : await ctx.db.patch(existing._id, stats)

    return stats
  },
})
