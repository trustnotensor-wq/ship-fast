import { v } from 'convex/values'

import { internal } from './_generated/api'
import { internalMutation } from './_generated/server'
import { MAX_COMPILED_SITE_CSS_LENGTH, SITE_CSS_COMPILER } from './lib/site_css'
import { scheduleSiteCssCompile } from './lib/site_css_schedule'

/** Page modules one backfill batch schedules at most. */
const BACKFILL_BATCH_SIZE = 25
/** Pause between backfill batches, so compiles trickle instead of bursting. */
const BACKFILL_BATCH_DELAY_MS = 5_000

/**
 * Store the stylesheet the Node compile action produced for one page source
 * (`css: null`: the page cannot be precompiled) and clear its pending job.
 * Idempotent: the first write for a source wins, since every compile of it
 * produces the same output. Internal: only `siteCssCompiler.compile` writes.
 */
export const storeCompiledSiteCss = internalMutation({
  args: {
    sourceHash: v.string(),
    css: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { sourceHash, css }) => {
    const jobs = await ctx.db
      .query('siteCssCompileJobs')
      .withIndex('by_sourceHash', (index) => index.eq('sourceHash', sourceHash))
      .take(10)
    for (const job of jobs) await ctx.db.delete('siteCssCompileJobs', job._id)
    // Only stylesheets of the current compiler, within the size bound.
    if (!sourceHash.startsWith(`${SITE_CSS_COMPILER}:`)) return null
    const stored =
      css !== null && css.length > MAX_COMPILED_SITE_CSS_LENGTH ? null : css
    const existing = await ctx.db
      .query('compiledSiteCss')
      .withIndex('by_sourceHash', (index) => index.eq('sourceHash', sourceHash))
      .first()
    if (existing !== null) return null
    await ctx.db.insert('compiledSiteCss', {
      sourceHash,
      css: stored,
      createdAt: Date.now(),
    })
    return null
  },
})

/**
 * Operator backfill for pages stored before compiles were scheduled on write:
 * walks every page module in batches and schedules the compile of each
 * finished page that has no stylesheet yet (deduped exactly like a write).
 * Run once per deployment with the deploy key
 * (`bunx convex run siteCss:backfillCompiledSiteCss '{}'`); it continues
 * itself batch by batch until every module was visited.
 */
export const backfillCompiledSiteCss = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ visited: v.number(), isDone: v.boolean() }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query('generatedModules')
      .paginate({ cursor: cursor ?? null, numItems: BACKFILL_BATCH_SIZE })
    for (const module of page.page) {
      if (module.status !== 'succeeded') continue
      await scheduleSiteCssCompile(ctx, module.source)
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        BACKFILL_BATCH_DELAY_MS,
        internal.siteCss.backfillCompiledSiteCss,
        { cursor: page.continueCursor },
      )
    }
    return { visited: page.page.length, isDone: page.isDone }
  },
})
