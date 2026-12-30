import type { Doc, Id, TableNames } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/**
 * Tables keyed by `sessionId` that can carry rows left behind after their
 * owning session was hard-deleted (the delete cascade only ever runs from a
 * live session row, so a session removed by an earlier ad-hoc wipe leaves
 * these orphaned). Restricted to exactly the tables observed to hold such
 * orphans in production — this is deliberately not "every session-keyed
 * table in the schema" so the allow-list stays auditable at a glance.
 */
export const ORPHANED_SESSION_ARTIFACT_TABLES = [
  'generatedModules',
  'siteSpecs',
  'generationEvents',
  'tasks',
  'exportArtifacts',
  'galleryPreviewImages',
  'usageMetrics',
] as const

export type OrphanedSessionArtifactTable =
  (typeof ORPHANED_SESSION_ARTIFACT_TABLES)[number]

/**
 * Standalone operational/debris tables with no relationship to a customer's
 * live account state — logs, caches, and one-off queue rows. Deliberately a
 * fixed allow-list (not a generic "clear any table" primitive) so a bad
 * table-name argument fails closed instead of touching real state like
 * `appSettings` or `sessions`.
 */
export const CLEARABLE_STANDALONE_TABLES = [
  'webhookEvents',
  'exportRenderCache',
  'referralCodes',
  'adminAuditEvents',
  'userRegistrationNotifications',
  'shareBonuses',
  'proofEvents',
  'conversionFunnelEvents',
  'deadLetterQueue',
  'contentModerationFlags',
] as const

export type ClearableStandaloneTable =
  (typeof CLEARABLE_STANDALONE_TABLES)[number]

/**
 * Deletes rows from `table` whose `sessionId` does not belong to any live
 * session, up to `limit` rows per call (callers loop until `remaining` is
 * false to stay inside a single mutation's transaction limits).
 */
export async function purgeOrphanedSessionArtifactsBatch(
  ctx: MutationCtx,
  table: OrphanedSessionArtifactTable,
  limit: number,
): Promise<{ deleted: number; remaining: boolean }> {
  const liveSessionIds = new Set(
    (await ctx.db.query('sessions').collect()).map((row) => row._id),
  )

  let deleted = 0
  let sawAny = false
  for await (const row of ctx.db.query(table)) {
    sawAny = true
    if (deleted >= limit) return { deleted, remaining: true }
    const typedRow = row as Doc<TableNames> & {
      sessionId?: Id<'sessions'>
      storageId?: Id<'_storage'>
    }
    if (
      typedRow.sessionId !== undefined &&
      !liveSessionIds.has(typedRow.sessionId)
    ) {
      if (typedRow.storageId !== undefined) {
        await ctx.storage.delete(typedRow.storageId)
      }
      await ctx.db.delete(row._id)
      deleted += 1
    }
  }
  return { deleted, remaining: sawAny && deleted >= limit }
}

/**
 * Deletes up to `limit` rows from a standalone debris table, oldest first.
 * Callers loop until `remaining` is false.
 */
export async function clearStandaloneTableBatch(
  ctx: MutationCtx,
  table: ClearableStandaloneTable,
  limit: number,
): Promise<{ deleted: number; remaining: boolean }> {
  const rows = await ctx.db
    .query(table)
    .order('asc')
    .take(limit + 1)
  const page = rows.slice(0, limit)
  for (const row of page) {
    await ctx.db.delete(row._id)
  }
  return { deleted: page.length, remaining: rows.length > limit }
}
