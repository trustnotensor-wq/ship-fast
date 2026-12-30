import { internalMutation } from './_generated/server'
import {
  PLAN_CACHE_TTL_MS,
  TRANSLATION_CACHE_TTL_MS,
  cacheExpiryCutoff,
} from './lib/cache_ttl'

/**
 * Deletes cache rows that are already past their TTL.
 *
 * Reads already treat an expired row as a miss, so this job is a storage and
 * retention control rather than a correctness one — which is the right split:
 * correctness must not depend on a cron having run recently, and retention
 * must not depend on a row happening to be read.
 *
 * Bounded per run. An unbounded delete over a large table would exceed the
 * Convex transaction limits and then never make progress at all, so each sweep
 * takes a fixed slice and the next scheduled run continues from where the
 * cutoff leaves off.
 */
const CLEANUP_BATCH_LIMIT = 500

export const purgeExpiredCacheEntries = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()

    // Plan/section content: 24 hours, keyed on `createdAt`.
    const planCutoff = cacheExpiryCutoff(PLAN_CACHE_TTL_MS, now)
    const expiredPlans = await ctx.db
      .query('sectionContentCache')
      .withIndex('by_createdAt', (q) => q.lt('createdAt', planCutoff))
      .take(CLEANUP_BATCH_LIMIT)
    for (const row of expiredPlans) await ctx.db.delete(row._id)

    // Translations: 7 days, keyed on `updatedAt` so a re-write refreshes the
    // row rather than letting its original write date expire live content.
    const translationCutoff = cacheExpiryCutoff(TRANSLATION_CACHE_TTL_MS, now)
    const expiredTranslations = await ctx.db
      .query('translationCache')
      .withIndex('by_updatedAt', (q) => q.lt('updatedAt', translationCutoff))
      .take(CLEANUP_BATCH_LIMIT)
    for (const row of expiredTranslations) await ctx.db.delete(row._id)

    return {
      planRowsDeleted: expiredPlans.length,
      translationRowsDeleted: expiredTranslations.length,
      // Surfaced so an operator can tell "nothing was expired" from "the batch
      // limit was hit and more remain" — the two look identical otherwise.
      planBatchFull: expiredPlans.length === CLEANUP_BATCH_LIMIT,
      translationBatchFull: expiredTranslations.length === CLEANUP_BATCH_LIMIT,
    }
  },
})
