import { v } from 'convex/values'

import { internalMutation, internalQuery } from './_generated/server'
import {
  CLEARABLE_STANDALONE_TABLES,
  clearStandaloneTableBatch,
  ORPHANED_SESSION_ARTIFACT_TABLES,
  purgeOrphanedSessionArtifactsBatch,
} from './lib/prod_cleanup_helpers'

/**
 * One-time launch-prep cleanup surface. Every table this can touch is a
 * fixed literal allow-list (see prod_cleanup_helpers.ts) so a bad argument
 * fails validation instead of reaching an unintended table. Internal only —
 * callable exclusively with the deploy key, via scripts/prod-launch-cleanup.mjs.
 */

const orphanedTableValidator = v.union(
  ...ORPHANED_SESSION_ARTIFACT_TABLES.map((name) => v.literal(name)),
)
const standaloneTableValidator = v.union(
  ...CLEARABLE_STANDALONE_TABLES.map((name) => v.literal(name)),
)

export const countTableRowsInternal = internalQuery({
  args: {
    table: v.union(orphanedTableValidator, standaloneTableValidator),
  },
  handler: async (ctx, args) => {
    let count = 0
    for await (const _row of ctx.db.query(args.table)) count += 1
    return count
  },
})

export const purgeOrphanedSessionArtifactsBatchInternal = internalMutation({
  args: {
    table: orphanedTableValidator,
    limit: v.number(),
  },
  handler: (ctx, args) =>
    purgeOrphanedSessionArtifactsBatch(ctx, args.table, args.limit),
})

export const clearStandaloneTableBatchInternal = internalMutation({
  args: {
    table: standaloneTableValidator,
    limit: v.number(),
  },
  handler: (ctx, args) =>
    clearStandaloneTableBatch(ctx, args.table, args.limit),
})
