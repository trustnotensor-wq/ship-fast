import { v } from 'convex/values'

import type { Doc } from './_generated/dataModel'
import { internalMutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import {
  getUserId,
  hashOwnerSecret,
} from './lib/session/session_access_helpers'
import { verifyServerSecret } from './lib/server_secret'

export const JOURNEY_VERSION = 1

type FunnelEventStage = Doc<'conversionFunnelEvents'>['eventStage']
type EvidenceClass = 'server' | 'client'

type EmitFunnelEventInput = {
  eventStage: FunnelEventStage
  experimentArm?: string
  userId?: string
  anonymousClientIdHash?: string
  clientIpHash?: string
  sessionId?: Doc<'conversionFunnelEvents'>['sessionId']
  siteKind?: string
  acquisitionSource?: string
  evidenceClass: EvidenceClass
}

/**
 * Emit a conversion funnel event. Called from both server (HTTP routes,
 * Convex mutations) and client (UI impressions, interactions).
 *
 * No raw prompts, secrets, or unnecessary personal data are stored.
 */
export async function emitFunnelEvent(
  ctx: Pick<MutationCtx, 'db'>,
  input: EmitFunnelEventInput,
): Promise<void> {
  await ctx.db.insert('conversionFunnelEvents', {
    journeyVersion: JOURNEY_VERSION,
    eventStage: input.eventStage,
    experimentArm: input.experimentArm,
    userId: input.userId,
    anonymousClientIdHash: input.anonymousClientIdHash,
    clientIpHash: input.clientIpHash,
    sessionId: input.sessionId,
    siteKind: input.siteKind,
    acquisitionSource: input.acquisitionSource,
    evidenceClass: input.evidenceClass,
    createdAt: Date.now(),
  })
}

/**
 * Server-side mutation to emit a funnel event. Called from HTTP routes
 * and other Convex mutations.
 */
export const emitFunnelEventMutation = internalMutation({
  args: {
    eventStage: v.union(
      v.literal('landing'),
      v.literal('prompt_submitted'),
      v.literal('proof_1_complete'),
      v.literal('preview_interaction'),
      v.literal('proof_2_submitted'),
      v.literal('proof_2_complete'),
      v.literal('value_receipt_impression'),
      v.literal('claim_start'),
      v.literal('account_complete'),
      v.literal('checkout_start'),
      v.literal('paid_entitlement'),
      v.literal('first_launch_action'),
      v.literal('site_published'),
      v.literal('subscription_retained_30d'),
      v.literal('subscription_retained_60d'),
    ),
    experimentArm: v.optional(v.string()),
    userId: v.optional(v.string()),
    anonymousClientId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    sessionId: v.optional(v.id('sessions')),
    siteKind: v.optional(v.string()),
    acquisitionSource: v.optional(v.string()),
    evidenceClass: v.union(v.literal('server'), v.literal('client')),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.serverSecret)

    const anonymousClientIdHash =
      args.anonymousClientId !== undefined
        ? await hashOwnerSecret(args.anonymousClientId)
        : undefined

    return emitFunnelEvent(ctx, {
      eventStage: args.eventStage,
      experimentArm: args.experimentArm,
      userId: args.userId,
      anonymousClientIdHash,
      clientIpHash: args.clientIpHash,
      sessionId: args.sessionId,
      siteKind: args.siteKind,
      acquisitionSource: args.acquisitionSource,
      evidenceClass: args.evidenceClass,
    })
  },
})

type FunnelStageCount = {
  eventStage: FunnelEventStage
  count: number
}

/**
 * Query funnel event counts by stage for a date range. Used by the
 * weekly cohort report and experiment dashboards.
 *
 * Requires a server secret — this is admin/analytics-only.
 */
export const getFunnelStageCounts = query({
  args: {
    startDate: v.number(),
    endDate: v.number(),
    experimentArm: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const events = await ctx.db.query('conversionFunnelEvents').take(10000)

    const filtered = events.filter(
      (event) =>
        event.createdAt >= args.startDate &&
        event.createdAt <= args.endDate &&
        (args.experimentArm === undefined ||
          event.experimentArm === args.experimentArm),
    )

    const stageCounts = new Map<string, number>()
    for (const event of filtered) {
      const key = event.eventStage
      stageCounts.set(key, (stageCounts.get(key) ?? 0) + 1)
    }

    return Array.from(stageCounts.entries()).map(([eventStage, count]) => ({
      eventStage: eventStage as FunnelEventStage,
      count,
    })) satisfies FunnelStageCount[]
  },
})

/**
 * Query the funnel events for the current caller — used by the
 * frontend to track which journey stages the user has completed.
 */
export const getMyFunnelEvents = query({
  args: {
    anonymousClientId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const userId = await getUserId(ctx)
    const anonymousClientIdHash =
      args.anonymousClientId !== undefined
        ? await hashOwnerSecret(args.anonymousClientId)
        : undefined

    return getFunnelEventsForOwner(ctx, {
      userId,
      anonymousClientIdHash,
      clientIpHash: args.clientIpHash,
    })
  },
})

async function getFunnelEventsForOwner(
  ctx: QueryCtx,
  owner: {
    userId?: string
    anonymousClientIdHash?: string
    clientIpHash?: string
  },
): Promise<Doc<'conversionFunnelEvents'>[]> {
  const events: Doc<'conversionFunnelEvents'>[] = []

  if (owner.userId !== undefined) {
    const userEvents = await ctx.db
      .query('conversionFunnelEvents')
      .withIndex('by_userId_createdAt', (index) =>
        index.eq('userId', owner.userId!),
      )
      .take(100)
    events.push(...userEvents)
  }

  if (owner.anonymousClientIdHash !== undefined) {
    const anonEvents = await ctx.db
      .query('conversionFunnelEvents')
      .withIndex('by_anonymousClientIdHash_createdAt', (index) =>
        index.eq('anonymousClientIdHash', owner.anonymousClientIdHash!),
      )
      .take(100)
    events.push(...anonEvents)
  }

  const seenIds = new Set<string>()
  return events.filter((event) => {
    if (seenIds.has(event._id)) return false
    seenIds.add(event._id)
    return true
  })
}

export { JOURNEY_VERSION as CONVERSION_JOURNEY_VERSION }
