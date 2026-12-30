'use node'

import { v } from 'convex/values'

import { internal } from './_generated/api'
import { internalAction } from './_generated/server'
import { createConvexLogger } from './lib/logger'
import { compileSiteCss } from './lib/site_css_compile'

const logger = createConvexLogger('site_css')

/**
 * Compile one stored page source's Tailwind CSS and store it (or the
 * "unsupported" marker). Scheduled by `scheduleSiteCssCompile` from the
 * mutations that write page sources; the app server never compiles.
 */
export const compile = internalAction({
  args: { sourceHash: v.string(), source: v.string() },
  returns: v.null(),
  handler: async (ctx, { sourceHash, source }) => {
    const startedAt = performance.now()
    const result = await compileSiteCss(source)
    await ctx.runMutation(internal.siteCss.storeCompiledSiteCss, {
      sourceHash,
      css: result.ok ? result.css : null,
    })
    logger.info(result.ok ? 'site css compiled' : 'site css not precompiled', {
      sourceHash,
      sourceBytes: source.length,
      ...(result.ok
        ? { compileMs: result.ms, cssBytes: result.css.length }
        : { reason: result.reason }),
      totalMs: Math.round(performance.now() - startedAt),
    })
    return null
  },
})
