import type { MutationCtx, QueryCtx } from '../_generated/server'
import { deleteSessionGraph } from './session/session_delete_helpers'

/**
 * Core maintenance operations shared by the two ways they can be invoked:
 *
 *  - `convex/admin.ts` secret-gated mutations, called server-to-server by the
 *    admin MCP server (`src/routes/api/admin/mcp.ts`).
 *  - `convex/admin.ts` identity-gated mutations, called from the in-app admin
 *    panel with the caller's Clerk identity.
 *
 * The logic lives here so the two entry points can never drift apart. Neither
 * helper performs any authorization of its own — that is deliberately the
 * caller's job, so an unauthenticated path can never reach one by accident.
 */

// Convex transaction limits make an unbounded full-table scan + delete unsafe
// on large deployments. Each call takes a bounded slice; the operator repeats
// the call until the returned `remaining` is 0. This mirrors the bounded
// approach used by `cache_cleanup.purgeExpiredCacheEntries`.
//
// The session limit is small on purpose, and is bounded by *reads* rather than
// by writes. `deleteSessionGraph` cascades one session across ~20 tables and
// reads every matching row in each, so the read count per session scales with
// how much work that session accumulated. At 200 this reliably exceeded
// Convex's hard ceiling of 4096 reads per function execution and every call
// failed outright. Raising it back trades a working operation for a faster one
// that does not run — repeat the call instead.
export const WIPE_SESSIONS_BATCH_LIMIT = 10
export const PURGE_CACHE_BATCH_LIMIT = 500

export type WipeGenerationsResult = {
  wiped: number
  sessionIds: string[]
  hard: boolean
  remaining: number
  batchLimit: number
}

export type PurgeCachesResult = {
  sectionContentCache: number
  translationCache: number
  galleryPreviewImages: number
  remaining: {
    sectionContentCache: number
    translationCache: number
    galleryPreviewImages: number
  }
  batchLimit: number
}

/**
 * Deletes one bounded batch of non-deleted generation sessions, cascading each
 * through `deleteSessionGraph` (clonePages, exportArtifacts, userImages,
 * galleryPreviewImages, tasks, generationEvents, usageMetrics,
 * generatedModules, siteSpecs, previews, edits, exports, commerceTenants/
 * Stores/Configs, deployments, genuiModules, previewHistory, sessionData,
 * aiModules, sessionTranslationOverrides + their file storage).
 *
 * Soft-deletes by default (sets `deletedAt`, preserving quota-bypass
 * protection). `hard: true` fully removes the session row.
 */
export async function wipeGenerationsBatch(
  ctx: MutationCtx,
  options: { hard: boolean },
): Promise<WipeGenerationsResult> {
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .filter((q) => q.eq(q.field('deletedAt'), undefined))
    .take(WIPE_SESSIONS_BATCH_LIMIT)

  const wiped: string[] = []
  for (const session of sessions) {
    await deleteSessionGraph(ctx, session._id, {
      hardDeleteSession: options.hard,
    })
    wiped.push(session._id)
  }

  // Probe for remaining non-deleted sessions without consuming them.
  const remainingProbe = await ctx.db
    .query('sessions')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .filter((q) => q.eq(q.field('deletedAt'), undefined))
    .first()

  return {
    wiped: wiped.length,
    sessionIds: wiped,
    hard: options.hard,
    remaining: remainingProbe === null ? 0 : 1,
    batchLimit: WIPE_SESSIONS_BATCH_LIMIT,
  }
}

/**
 * Purges one bounded batch of AI content caches: `sectionContentCache`,
 * `translationCache`, and `galleryPreviewImages` (including the underlying
 * Convex file-storage blobs).
 */
export async function purgeCachesBatch(
  ctx: MutationCtx,
): Promise<PurgeCachesResult> {
  const sectionContentRows = await ctx.db
    .query('sectionContentCache')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .take(PURGE_CACHE_BATCH_LIMIT)
  for (const row of sectionContentRows) await ctx.db.delete(row._id)

  const translationRows = await ctx.db
    .query('translationCache')
    .withIndex('by_updatedAt', (q) => q.gt('updatedAt', 0))
    .take(PURGE_CACHE_BATCH_LIMIT)
  for (const row of translationRows) await ctx.db.delete(row._id)

  // galleryPreviewImages has only a `by_sessionId` index, which requires a
  // concrete session ID. A bounded full scan is the correct way to enumerate
  // rows for a bulk purge.
  const galleryRows = await ctx.db
    .query('galleryPreviewImages')
    .take(PURGE_CACHE_BATCH_LIMIT)
  for (const row of galleryRows) {
    await ctx.storage.delete(row.storageId).catch(() => {
      // Storage blob may already be gone if the session graph delete raced
      // ahead; the row delete below is still correct.
    })
    await ctx.db.delete(row._id)
  }

  const sectionRemaining = await ctx.db
    .query('sectionContentCache')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .first()
  const translationRemaining = await ctx.db
    .query('translationCache')
    .withIndex('by_updatedAt', (q) => q.gt('updatedAt', 0))
    .first()
  const galleryRemaining = await ctx.db.query('galleryPreviewImages').first()

  return {
    sectionContentCache: sectionContentRows.length,
    translationCache: translationRows.length,
    galleryPreviewImages: galleryRows.length,
    remaining: {
      sectionContentCache: sectionRemaining === null ? 0 : 1,
      translationCache: translationRemaining === null ? 0 : 1,
      galleryPreviewImages: galleryRemaining === null ? 0 : 1,
    },
    batchLimit: PURGE_CACHE_BATCH_LIMIT,
  }
}

/**
 * Read-only counts backing the admin panel's "what will this touch?" summary.
 * Each probe is capped so the query stays cheap on a large deployment: the
 * panel needs "how much is left", not an exact census.
 */
const OVERVIEW_PROBE_LIMIT = 1000

export async function maintenanceOverview(ctx: QueryCtx): Promise<{
  activeSessions: number
  sectionContentCache: number
  translationCache: number
  galleryPreviewImages: number
  probeLimit: number
  truncated: boolean
}> {
  const sessions = await ctx.db
    .query('sessions')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .filter((q) => q.eq(q.field('deletedAt'), undefined))
    .take(OVERVIEW_PROBE_LIMIT)
  const sectionRows = await ctx.db
    .query('sectionContentCache')
    .withIndex('by_createdAt', (q) => q.gt('createdAt', 0))
    .take(OVERVIEW_PROBE_LIMIT)
  const translationRows = await ctx.db
    .query('translationCache')
    .withIndex('by_updatedAt', (q) => q.gt('updatedAt', 0))
    .take(OVERVIEW_PROBE_LIMIT)
  const galleryRows = await ctx.db
    .query('galleryPreviewImages')
    .take(OVERVIEW_PROBE_LIMIT)

  return {
    activeSessions: sessions.length,
    sectionContentCache: sectionRows.length,
    translationCache: translationRows.length,
    galleryPreviewImages: galleryRows.length,
    probeLimit: OVERVIEW_PROBE_LIMIT,
    truncated:
      sessions.length === OVERVIEW_PROBE_LIMIT ||
      sectionRows.length === OVERVIEW_PROBE_LIMIT ||
      translationRows.length === OVERVIEW_PROBE_LIMIT ||
      galleryRows.length === OVERVIEW_PROBE_LIMIT,
  }
}
