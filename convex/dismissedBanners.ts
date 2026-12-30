import { v } from 'convex/values'

import { mutation, query } from './_generated/server'
import { verifyServerSecret } from './lib/server_secret'

/**
 * Resolve the authenticated user's token identifier, if present.
 * Returns `undefined` for anonymous callers.
 */
async function resolveUserId(ctx: {
  auth: { getUserIdentity(): Promise<{ tokenIdentifier: string } | null> }
}): Promise<string | undefined> {
  const identity = await ctx.auth.getUserIdentity()
  return identity?.tokenIdentifier
}

/**
 * Check whether a banner has been dismissed for the given user or IP hash.
 * For authenticated users the userId is resolved from the auth context
 * (never trusted from the client). For anonymous users `clientIpHash` is
 * used, computed server-side in the HTTP route.
 * Requires a server secret to prevent direct client calls.
 */
export const getDismissedBanner = query({
  args: {
    bannerKey: v.string(),
    clientIpHash: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const userId = await resolveUserId(ctx)

    if (userId !== undefined) {
      const row = await ctx.db
        .query('dismissedBanners')
        .withIndex('by_bannerKey_userId', (q) =>
          q.eq('bannerKey', args.bannerKey).eq('userId', userId),
        )
        .first()
      if (row !== null) return true
    }

    if (args.clientIpHash !== undefined) {
      const row = await ctx.db
        .query('dismissedBanners')
        .withIndex('by_bannerKey_clientIpHash', (q) =>
          q
            .eq('bannerKey', args.bannerKey)
            .eq('clientIpHash', args.clientIpHash),
        )
        .first()
      if (row !== null) return true
    }

    return false
  },
})

/**
 * Persist a banner dismissal so it never reappears for the given user or IP.
 * Idempotent — dismissing twice is a no-op. For authenticated users the
 * userId is resolved from the auth context. For anonymous users
 * `clientIpHash` is used, computed server-side in the HTTP route.
 * Requires a server secret to prevent direct client calls.
 */
export const dismissBanner = mutation({
  args: {
    bannerKey: v.string(),
    clientIpHash: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const userId = await resolveUserId(ctx)

    if (userId !== undefined) {
      const existing = await ctx.db
        .query('dismissedBanners')
        .withIndex('by_bannerKey_userId', (q) =>
          q.eq('bannerKey', args.bannerKey).eq('userId', userId),
        )
        .first()
      if (existing !== null) return { dismissed: true }
    }

    if (args.clientIpHash !== undefined) {
      const existing = await ctx.db
        .query('dismissedBanners')
        .withIndex('by_bannerKey_clientIpHash', (q) =>
          q
            .eq('bannerKey', args.bannerKey)
            .eq('clientIpHash', args.clientIpHash),
        )
        .first()
      if (existing !== null) return { dismissed: true }
    }

    await ctx.db.insert('dismissedBanners', {
      bannerKey: args.bannerKey,
      userId,
      clientIpHash: args.clientIpHash,
      dismissedAt: Date.now(),
    })

    return { dismissed: true }
  },
})
