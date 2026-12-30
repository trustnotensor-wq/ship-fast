import { ConvexError, v } from 'convex/values'

import { mutation, query } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'

/**
 * Runtime IP blocklist.
 *
 * The mutations here are the LLM-callable "block an IP everywhere" function.
 * They are guarded by the shared server-caller secret
 * (`SHARE_BONUS_MUTATION_SECRET`) so the CLI script / MCP tool can invoke them
 * without a Clerk session. The Nitro `ip-block` middleware reads
 * `isIpBlocked` / `listBlockedIps` on every request and returns 403 for
 * blocked IPs — no redeploy required.
 */

function verifySecret(secret: string | undefined): void {
  verifyServerSecret(SERVER_MUTATION_SECRET_ENV, secret)
}

const BLOCKLIST_META_KEY = 'blocklist'

/**
 * Bump the blocklist version so middleware instances polling
 * `getBlocklistVersion` know their cached IP set is stale and must refetch.
 * Called inside the same mutation as the block/unblock write — same
 * transaction, so version and list can never diverge.
 */
async function bumpBlocklistVersion(ctx: MutationCtx): Promise<void> {
  const existing = await ctx.db
    .query('blockedIpsMeta')
    .withIndex('by_key', (q) => q.eq('key', BLOCKLIST_META_KEY))
    .unique()
  const now = Date.now()
  existing === null
    ? await ctx.db.insert('blockedIpsMeta', {
        key: BLOCKLIST_META_KEY,
        version: 1,
        updatedAt: now,
      })
    : await ctx.db.patch(existing._id, {
        version: existing.version + 1,
        updatedAt: now,
      })
}

/**
 * Block an IP address. Idempotent — if the IP is already blocked, the reason
 * and blockedBy are updated and `blockedAt` is refreshed.
 */
export const blockIp = mutation({
  args: {
    ip: v.string(),
    reason: v.string(),
    blockedBy: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySecret(args.secret)

    const ip = args.ip.trim()
    if (ip.length === 0) {
      throw new ConvexError({
        code: 'INVALID_IP',
        message: 'IP must not be empty.',
      })
    }

    const existing = await ctx.db
      .query('blockedIps')
      .withIndex('by_ip', (q) => q.eq('ip', ip))
      .unique()

    const now = Date.now()

    if (existing !== null) {
      await ctx.db.patch(existing._id, {
        reason: args.reason,
        blockedBy: args.blockedBy,
        blockedAt: now,
      })
      await bumpBlocklistVersion(ctx)
      return { ip, blocked: true, updated: true }
    }

    await ctx.db.insert('blockedIps', {
      ip,
      reason: args.reason,
      blockedBy: args.blockedBy,
      blockedAt: now,
    })
    await bumpBlocklistVersion(ctx)

    return { ip, blocked: true, updated: false }
  },
})

/**
 * Unblock an IP address. Idempotent — no error if the IP was not blocked.
 */
export const unblockIp = mutation({
  args: {
    ip: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySecret(args.secret)

    const ip = args.ip.trim()
    const existing = await ctx.db
      .query('blockedIps')
      .withIndex('by_ip', (q) => q.eq('ip', ip))
      .unique()

    if (existing !== null) {
      await ctx.db.delete(existing._id)
      await bumpBlocklistVersion(ctx)
      return { ip, unblocked: true }
    }

    return { ip, unblocked: false }
  },
})

/**
 * List all blocked IPs, newest first. Used by the CLI `--list` flag and by
 * the middleware to refresh its in-memory cache.
 */
export const listBlockedIps = query({
  args: {
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySecret(args.secret)
    const rows = await ctx.db.query('blockedIps').order('desc').collect()
    return rows.map((row) => ({
      ip: row.ip,
      reason: row.reason,
      blockedBy: row.blockedBy,
      blockedAt: row.blockedAt,
    }))
  },
})

/**
 * Blocklist version for the ip-block middleware's refresh tick: one indexed
 * ~50B read per poll instead of a full blockedIps collect. The middleware
 * refetches the list only when this differs from its cached version.
 * Returns 0 when no block/unblock has ever bumped the marker.
 */
export const getBlocklistVersion = query({
  args: {
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySecret(args.secret)
    const meta = await ctx.db
      .query('blockedIpsMeta')
      .withIndex('by_key', (q) => q.eq('key', BLOCKLIST_META_KEY))
      .unique()
    return meta?.version ?? 0
  },
})

/**
 * Check whether a single IP is blocked. The middleware uses `listBlockedIps`
 * (cached) instead of this per-IP query to avoid a Convex round-trip on every
 * request, but this query is available for ad-hoc checks.
 */
export const isIpBlocked = query({
  args: {
    ip: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifySecret(args.secret)
    const existing = await ctx.db
      .query('blockedIps')
      .withIndex('by_ip', (q) => q.eq('ip', args.ip.trim()))
      .unique()
    return existing !== null
  },
})
