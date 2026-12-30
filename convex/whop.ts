import { ConvexError, v } from 'convex/values'

import { mutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import {
  getOrBackfillAcquisitionAttribution,
  insertAcquisitionAttribution,
} from './lib/acquisition_attribution'
import { normalizeWhopAffiliateCode } from './lib/whop_affiliate'

async function requireUserId(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity()
  const userId = identity?.tokenIdentifier
  if (userId === undefined) {
    throw new ConvexError({
      code: 'UNAUTHENTICATED',
      message: 'Sign in to continue.',
    })
  }
  return userId
}

/**
 * Record that the signed-in user arrived from a Whop affiliate link
 * (`?a=<code>`). First touch wins across every acquisition source: if the user
 * already has an attribution (native referral, Dub partner, or an earlier Whop
 * affiliate), nothing is written.
 */
export const claimWhopAffiliateAttribution = mutation({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx)
    const code = normalizeWhopAffiliateCode(args.code)
    if (code === null) {
      return { claimed: false, reason: 'invalid_code' as const }
    }

    const existing = await getOrBackfillAcquisitionAttribution(ctx, userId)
    if (existing !== null) {
      return { claimed: false, reason: 'already_attributed' as const }
    }

    await insertAcquisitionAttribution(ctx, {
      claimedAt: Date.now(),
      source: 'whop_affiliate',
      sourceKey: code,
      userId,
    })
    return { claimed: true, reason: 'claimed' as const }
  },
})

/**
 * What the Whop checkout route needs about the signed-in user: the id stored
 * as `metadata.shipfastUserId`, and the affiliate code to hand to Whop when
 * the user's first-touch source is a Whop affiliate.
 */
export const getMyWhopCheckoutContext = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx)
    const attribution = await ctx.db
      .query('acquisitionAttributions')
      .withIndex('by_userId', (index) => index.eq('userId', userId))
      .unique()
    return {
      userId,
      affiliateCode:
        attribution?.source === 'whop_affiliate' ? attribution.sourceKey : null,
    }
  },
})
