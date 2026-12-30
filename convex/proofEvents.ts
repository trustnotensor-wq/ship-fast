import { v } from 'convex/values'

import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import {
  getUserId,
  hashOwnerSecret,
} from './lib/session/session_access_helpers'
import { verifyServerSecret } from './lib/server_secret'

export const PROOF_EVENT_ACTION_CLASSES = ['proof-1', 'proof-2'] as const
export const MAX_PROOF_EVENTS = 2

type ProofEventOwner = {
  userId?: string
  anonymousClientIdHash?: string
  clientIpHash?: string
}

type RecordProofEventInput = {
  actionId: string
  actionClass: (typeof PROOF_EVENT_ACTION_CLASSES)[number]
  sessionId: Doc<'sessions'>['_id']
  succeeded: boolean
  owner: ProofEventOwner
  serverSecret?: string
}

/**
 * Idempotently record a proof event. If an event with the same `actionId`
 * already exists, it is not duplicated — retries within the same action
 * consume no additional proof allowance.
 *
 * Only successful events count toward the proof allowance. Failed work
 * is recorded for audit but `succeeded: false` events are not counted.
 */
export async function recordProofEvent(
  ctx: Pick<MutationCtx, 'db'>,
  input: RecordProofEventInput,
): Promise<Id<'proofEvents'> | Doc<'proofEvents'>> {
  const existing = await ctx.db
    .query('proofEvents')
    .withIndex('by_actionId', (index) => index.eq('actionId', input.actionId))
    .first()

  if (existing !== null) return existing

  return ctx.db.insert('proofEvents', {
    actionId: input.actionId,
    actionClass: input.actionClass,
    sessionId: input.sessionId,
    userId: input.owner.userId,
    anonymousClientIdHash: input.owner.anonymousClientIdHash,
    clientIpHash: input.owner.clientIpHash,
    succeeded: input.succeeded,
    createdAt: Date.now(),
  })
}

type ProofEventCountResult = {
  completedProofEvents: number
  remaining: number
  hasProof1: boolean
  hasProof2: boolean
}

/**
 * Count successful proof events for an owner identity. The owner is the
 * union of userId and anonymousClientIdHash — matching the session
 * ownership model. Anonymous users are identified by anonymousClientIdHash;
 * signed-in users by userId.
 */
export async function getProofEventCount(
  ctx: Pick<QueryCtx, 'db'>,
  owner: ProofEventOwner,
): Promise<ProofEventCountResult> {
  const events: Doc<'proofEvents'>[] = []

  if (owner.userId !== undefined) {
    const userEvents = await ctx.db
      .query('proofEvents')
      .withIndex('by_userId_createdAt', (index) =>
        index.eq('userId', owner.userId!),
      )
      .take(MAX_PROOF_EVENTS)
    events.push(...userEvents.filter((event) => event.succeeded === true))
  }

  if (owner.anonymousClientIdHash !== undefined) {
    const anonEvents = await ctx.db
      .query('proofEvents')
      .withIndex('by_anonymousClientIdHash_createdAt', (index) =>
        index.eq('anonymousClientIdHash', owner.anonymousClientIdHash!),
      )
      .take(MAX_PROOF_EVENTS)
    events.push(...anonEvents.filter((event) => event.succeeded === true))
  }

  const seenActionIds = new Set<string>()
  const uniqueEvents = events.filter((event) => {
    if (seenActionIds.has(event.actionId)) return false
    seenActionIds.add(event.actionId)
    return true
  })

  const completedProofEvents = Math.min(uniqueEvents.length, MAX_PROOF_EVENTS)
  const hasProof1 = uniqueEvents.some(
    (event) => event.actionClass === 'proof-1',
  )
  const hasProof2 = uniqueEvents.some(
    (event) => event.actionClass === 'proof-2',
  )

  return {
    completedProofEvents,
    remaining: Math.max(0, MAX_PROOF_EVENTS - completedProofEvents),
    hasProof1,
    hasProof2,
  }
}

/**
 * Transfer proof events from an anonymous identity to a signed-in user
 * when the user claims their anonymous sessions. Called during the
 * claim flow to preserve the proof journey state.
 */
export async function transferProofEventsOnClaim(
  ctx: MutationCtx,
  args: {
    userId: string
    anonymousClientIdHash: string
  },
): Promise<void> {
  const anonEvents = await ctx.db
    .query('proofEvents')
    .withIndex('by_anonymousClientIdHash_createdAt', (index) =>
      index.eq('anonymousClientIdHash', args.anonymousClientIdHash),
    )
    .take(MAX_PROOF_EVENTS)

  for (const event of anonEvents) {
    if (event.userId === undefined) {
      await ctx.db.patch(event._id, { userId: args.userId })
    }
  }
}

/**
 * Server-side mutation to record a proof event. Called from the HTTP
 * API route after a generation or refinement completes successfully.
 */
export const recordProofEventMutation = internalMutation({
  args: {
    actionId: v.string(),
    actionClass: v.union(v.literal('proof-1'), v.literal('proof-2')),
    sessionId: v.id('sessions'),
    succeeded: v.boolean(),
    userId: v.optional(v.string()),
    anonymousClientId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.serverSecret)

    const anonymousClientIdHash =
      args.anonymousClientId !== undefined
        ? await hashOwnerSecret(args.anonymousClientId)
        : undefined

    return recordProofEvent(ctx, {
      actionId: args.actionId,
      actionClass: args.actionClass,
      sessionId: args.sessionId,
      succeeded: args.succeeded,
      owner: {
        userId: args.userId,
        anonymousClientIdHash,
        clientIpHash: args.clientIpHash,
      },
      serverSecret: args.serverSecret,
    })
  },
})

/**
 * Query the proof event count for the current caller. Used by the
 * frontend to derive the conversion journey state.
 */
export const getMyProofEvents = query({
  args: {
    anonymousClientId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getUserId(ctx)
    const anonymousClientIdHash =
      args.anonymousClientId !== undefined
        ? await hashOwnerSecret(args.anonymousClientId)
        : undefined

    return getProofEventCount(ctx, {
      userId,
      anonymousClientIdHash,
      clientIpHash: args.clientIpHash,
    })
  },
})

/**
 * Query the proof event count for any owner — used by the admission
 * gate in the HTTP route. Requires a server secret.
 */
export const getProofEventCountQuery = query({
  args: {
    userId: v.optional(v.string()),
    anonymousClientId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret('SHARE_BONUS_MUTATION_SECRET', args.secret)

    const anonymousClientIdHash =
      args.anonymousClientId !== undefined
        ? await hashOwnerSecret(args.anonymousClientId)
        : undefined

    return getProofEventCount(ctx, {
      userId: args.userId,
      anonymousClientIdHash,
      clientIpHash: args.clientIpHash,
    })
  },
})

export { MAX_PROOF_EVENTS as FREE_PROOF_ACTIONS }
