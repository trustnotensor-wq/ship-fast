import { ConvexError, v } from 'convex/values'

import { mutation, query } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import {
  maintenanceOverview,
  purgeCachesBatch,
  wipeGenerationsBatch,
} from './lib/admin_maintenance_helpers'
import { deleteSessionGraph } from './lib/session/session_delete_helpers'
import {
  recordAdminAuditEvent,
  resolveAdminActor,
} from './lib/admin_audit_helpers'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'

/**
 * Admin-only maintenance operations. Intentionally destructive, and reachable
 * two ways — each with its own independent gate:
 *
 *  1. `wipeGenerations` / `purgeCaches` — gated by the shared server-caller
 *     secret (`SHARE_BONUS_MUTATION_SECRET`). Called server-to-server by the
 *     admin MCP server (`src/routes/api/admin/mcp.ts`), which has already
 *     verified an admin Clerk identity before forwarding. The secret never
 *     leaves the server, so a browser cannot reach these.
 *
 *  2. `adminWipeGenerations` / `adminPurgeCaches` / `adminMaintenanceOverview`
 *     — gated by the *signed Clerk identity on the call*
 *     (`system_role === 'admin'`). These back the in-app admin panel at
 *     `/admin`, which therefore never holds or transmits the shared secret.
 *
 * Gate 2 is enforced here, in the database layer, rather than in the route.
 * A route-level or client-side check can be bypassed by calling Convex
 * directly with any signed-in user's token; this check cannot, because Convex
 * verifies the Clerk JWT itself and the caller cannot forge `system_role`.
 *
 * Both gates converge on the same helpers in
 * `convex/lib/admin_maintenance_helpers.ts`, so behaviour cannot drift between
 * the MCP path and the panel path.
 */

/**
 * Resolves the acting admin or throws. Used by every identity-gated operation
 * below. Throws rather than returning empty, because silently doing nothing on
 * a destructive request is indistinguishable from success to the caller.
 */
async function requireAdminActor(ctx: MutationCtx) {
  const actor = await resolveAdminActor(ctx)
  if (actor === null) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Only administrators can run maintenance operations.',
    })
  }
  return actor
}

// ─── Secret-gated (MCP server-to-server) ────────────────────────────────────

/**
 * Wipes one bounded batch of generation sessions and their dependency graph.
 * Repeat until the returned `remaining` is 0.
 */
export const wipeGenerations = mutation({
  args: {
    secret: v.string(),
    hard: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    return wipeGenerationsBatch(ctx, { hard: args.hard ?? false })
  },
})

/**
 * Deletes specific sessions by id (plus their dependency graph via
 * `deleteSessionGraph`). The targeted counterpart of `wipeGenerations` —
 * use it to remove individual broken/test sessions instead of wiping the
 * whole table.
 */
export const deleteSessions = mutation({
  args: {
    secret: v.string(),
    sessionIds: v.array(v.id('sessions')),
    hard: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    let deleted = 0
    for (const sessionId of args.sessionIds) {
      const session = await ctx.db.get(sessionId)
      if (session === null || session.deletedAt !== undefined) continue
      await deleteSessionGraph(ctx, sessionId, {
        hardDeleteSession: args.hard === true,
      })
      deleted += 1
    }
    return { deleted, requested: args.sessionIds.length }
  },
})

/**
 * Purges one bounded batch of AI content caches. Repeat until every
 * `remaining` count is 0.
 */
export const purgeCaches = mutation({
  args: { secret: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    return purgeCachesBatch(ctx)
  },
})

/**
 * Records one admin role change (grant, revoke, or invite).
 *
 * Secret-gated rather than identity-gated because the caller is our own server
 * — the MCP route and `/api/admin/roles` — which performs the Clerk write and
 * has already verified the acting admin against a Clerk-signed identity. The
 * actor recorded here is that verified subject; it is never taken from a
 * browser or an MCP client, and the shared secret is what makes that claim
 * trustworthy.
 *
 * Role changes live in Clerk, not Convex, so without this row a privilege
 * escalation would leave no trace in the product at all.
 */
export const recordRoleChange = mutation({
  args: {
    secret: v.string(),
    actorSubject: v.string(),
    actorEmail: v.optional(v.string()),
    action: v.string(),
    targetId: v.string(),
    source: v.union(v.literal('app'), v.literal('api')),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)

    const auditId = await ctx.db.insert('adminAuditEvents', {
      actorSubject: args.actorSubject,
      ...(args.actorEmail === undefined ? {} : { actorEmail: args.actorEmail }),
      actorRole: 'admin',
      action: args.action,
      resourceType: 'admin_role',
      resourceId: args.targetId,
      source: args.source,
      createdAt: Date.now(),
    })

    return { recorded: true, auditId }
  },
})

// ─── Identity-gated (in-app admin panel) ────────────────────────────────────

/**
 * Read-only counts for the admin panel. Admin-only: a non-admin caller gets
 * `null` rather than a row census of the deployment.
 */
export const adminMaintenanceOverview = query({
  args: {},
  handler: async (ctx) => {
    if ((await resolveAdminActor(ctx)) === null) return null
    return maintenanceOverview(ctx)
  },
})

/**
 * Panel equivalent of `wipeGenerations`.
 *
 * `confirmation` must be the exact literal `WIPE`. It is not a security
 * control — the identity gate above is — but it makes an accidental click
 * impossible to send, and it is checked server-side so a modified client
 * cannot skip it.
 */
export const adminWipeGenerations = mutation({
  args: {
    confirmation: v.string(),
    hard: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminActor(ctx)

    if (args.confirmation !== 'WIPE') {
      throw new ConvexError({
        code: 'CONFIRMATION_REQUIRED',
        message: 'Type WIPE to confirm this operation.',
      })
    }

    const result = await wipeGenerationsBatch(ctx, { hard: args.hard ?? false })

    await recordAdminAuditEvent(ctx, {
      action: args.hard
        ? 'maintenance.wipe_generations.hard'
        : 'maintenance.wipe_generations',
      resourceType: 'deployment',
      resourceId: 'sessions',
      source: 'app',
    })

    return { ...result, actorSubject: actor.actorSubject }
  },
})

/**
 * Panel equivalent of `purgeCaches`. Caches are regenerated on demand, so this
 * needs no typed confirmation — only the admin identity gate.
 */
export const adminPurgeCaches = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdminActor(ctx)

    const result = await purgeCachesBatch(ctx)

    await recordAdminAuditEvent(ctx, {
      action: 'maintenance.purge_caches',
      resourceType: 'deployment',
      resourceId: 'caches',
      source: 'app',
    })

    return { ...result, actorSubject: actor.actorSubject }
  },
})
