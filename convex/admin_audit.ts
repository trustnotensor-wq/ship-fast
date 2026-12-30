import { v } from 'convex/values'

import { mutation, query } from './_generated/server'
import {
  recordAdminAuditEvent,
  resolveAdminActor,
} from './lib/admin_audit_helpers'

/**
 * Records one privileged admin access.
 *
 * No shared secret guards this mutation because none is needed: the row is
 * written from the Clerk-signed identity on the call, so a caller who is not a
 * signed admin cannot produce a row at all — they get `recorded: false`. That
 * also means a forged `source`/`correlationId` can never fabricate an audit
 * entry for somebody else's account.
 */
export const recordAccess = mutation({
  args: {
    action: v.string(),
    resourceType: v.string(),
    resourceId: v.string(),
    source: v.optional(v.string()),
    correlationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const auditId = await recordAdminAuditEvent(ctx, args)
    return { recorded: auditId !== null }
  },
})

/**
 * Operator review query. Admin-only: a non-admin caller gets an empty list
 * rather than a partial view of who accessed what.
 */
export const listRecent = query({
  args: {
    limit: v.optional(v.number()),
    resourceType: v.optional(v.string()),
    resourceId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if ((await resolveAdminActor(ctx)) === null) return []
    const limit = Math.max(1, Math.min(args.limit ?? 50, 200))

    if (args.resourceType !== undefined && args.resourceId !== undefined) {
      return ctx.db
        .query('adminAuditEvents')
        .withIndex('by_resource_createdAt', (index) =>
          index
            .eq('resourceType', args.resourceType!)
            .eq('resourceId', args.resourceId!),
        )
        .order('desc')
        .take(limit)
    }

    return ctx.db
      .query('adminAuditEvents')
      .withIndex('by_createdAt')
      .order('desc')
      .take(limit)
  },
})
