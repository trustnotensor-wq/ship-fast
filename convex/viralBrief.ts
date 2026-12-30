/**
 * Viral brief — daily HackUGC snapshot feeding the video flywheel.
 *
 * `refreshViralBrief` (daily cron) fetches HackUGC intelligence, distils it
 * into a ViralBrief and stores it. A failed or empty fetch stores nothing, so
 * `getLatestViralBrief` always returns the last good snapshot (or null before
 * the first successful fetch — the flywheel then keeps its default hook).
 */
import { v } from 'convex/values'
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server'
import { internal } from './_generated/api'
import type { ViralBrief } from '../packages/ship-fast-video/src/viral-brief'

/**
 * Master toggle for viral-brief wiring (cron refresh + flywheel hook/caption
 * steering). A plain const per the repo's no-env-gating rule — flip it here.
 */
export const VIRAL_BRIEF_ENABLED = true

/** How many recent winners' hooks the rotation avoids repeating. */
const RECENT_HOOK_WINDOW = 5

export const refreshViralBrief = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    stored: boolean
    reason?: string
    sourceUpdatedAt?: number
  }> => {
    if (!VIRAL_BRIEF_ENABLED) return { stored: false, reason: 'disabled' }
    const { fetchViralBrief } =
      await import('../packages/ship-fast-video/src/viral-brief')
    const result = await fetchViralBrief()
    if (!result.ok) {
      console.warn(
        `⚠️  Viral brief refresh failed (${result.reason}) — keeping last good snapshot`,
      )
      return { stored: false, reason: result.reason }
    }
    await ctx.runMutation(internal.viralBrief.storeViralBriefSnapshot, {
      sourceUpdatedAt: result.brief.sourceUpdatedAt,
      fetchedAt: result.brief.fetchedAt,
      briefJson: JSON.stringify(result.brief),
    })
    console.log(
      `📈 Viral brief stored: ${result.brief.relevantCount}/${result.brief.totalCount} relevant, top hook "${result.brief.hooks[0]?.label ?? 'n/a'}"${result.brief.stale ? ` (source ${result.brief.ageDays}d old)` : ''}`,
    )
    return { stored: true, sourceUpdatedAt: result.brief.sourceUpdatedAt }
  },
})

/**
 * Per-window brief: fetch HackUGC live and store it as the new snapshot;
 * on any failure fall back to the last good snapshot (null if none ever).
 */
export const loadViralBriefForWindow = async (
  ctx: ActionCtx,
): Promise<{ brief: ViralBrief | null; source: 'live' | 'snapshot' }> => {
  const { fetchViralBrief } =
    await import('../packages/ship-fast-video/src/viral-brief')
  const result = await fetchViralBrief()
  if (result.ok) {
    await ctx.runMutation(internal.viralBrief.storeViralBriefSnapshot, {
      sourceUpdatedAt: result.brief.sourceUpdatedAt,
      fetchedAt: result.brief.fetchedAt,
      briefJson: JSON.stringify(result.brief),
    })
    return { brief: result.brief, source: 'live' }
  }
  console.warn(
    `⚠️  Live HackUGC fetch failed (${result.reason}) — using last good snapshot`,
  )
  const brief = await ctx.runQuery(internal.viralBrief.getLatestViralBrief)
  return { brief, source: 'snapshot' }
}

export const storeViralBriefSnapshot = internalMutation({
  args: {
    sourceUpdatedAt: v.number(),
    fetchedAt: v.number(),
    briefJson: v.string(),
  },
  handler: async (ctx, args) => {
    const latest = await ctx.db
      .query('viralBriefSnapshots')
      .withIndex('by_fetchedAt')
      .order('desc')
      .first()
    // Unchanged source data: refresh the stored brief (age/stale are
    // recomputed against now) and record the check, no new row.
    if (latest && latest.sourceUpdatedAt === args.sourceUpdatedAt) {
      await ctx.db.patch(latest._id, {
        briefJson: args.briefJson,
        checkedAt: args.fetchedAt,
      })
      return latest._id
    }
    return await ctx.db.insert('viralBriefSnapshots', {
      source: 'hackugc',
      sourceUpdatedAt: args.sourceUpdatedAt,
      fetchedAt: args.fetchedAt,
      checkedAt: args.fetchedAt,
      briefJson: args.briefJson,
    })
  },
})

export const getLatestViralBrief = internalQuery({
  args: {},
  handler: async (ctx): Promise<ViralBrief | null> => {
    const latest = await ctx.db
      .query('viralBriefSnapshots')
      .withIndex('by_fetchedAt')
      .order('desc')
      .first()
    if (!latest) return null
    try {
      return JSON.parse(latest.briefJson) as ViralBrief
    } catch {
      return null
    }
  },
})

/** Newest-first hook texts of the most recent flywheel winners. */
export const getRecentFlywheelHookTexts = internalQuery({
  args: {},
  handler: async (ctx): Promise<string[]> => {
    const winners = await ctx.db
      .query('flywheelWinners')
      .withIndex('by_postedAt')
      .order('desc')
      .take(RECENT_HOOK_WINDOW)
    return winners
      .map((w) => w.hookText)
      .filter((h): h is string => typeof h === 'string' && h.length > 0)
  },
})
