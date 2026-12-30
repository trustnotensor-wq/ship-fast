import { v } from 'convex/values'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from './_generated/server'
import {
  isSessionOwner,
  isUserAdmin,
} from './lib/session/session_access_helpers'

const MAX_BATCH_RATINGS = 5
const MAX_TEXT_CHARS = 4_000
const REQUIRED_UNIQUE_BRIEFS = 5

const normalizePrompt = (prompt: string) =>
  prompt.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

const pendingBriefs = (ctx: MutationCtx) =>
  ctx.db
    .query('engineFeedbackBriefs')
    .withIndex('by_status_and_createdAt', (index) =>
      index.eq('status', 'pending'),
    )
    .take(REQUIRED_UNIQUE_BRIEFS)

const hasReadyBatch = async (ctx: MutationCtx): Promise<boolean> => {
  return (await pendingBriefs(ctx)).length >= REQUIRED_UNIQUE_BRIEFS
}

const requireAdmin = async (ctx: Parameters<typeof isUserAdmin>[0]) => {
  if (!(await isUserAdmin(ctx))) throw new Error('Admin access required')
}

type SubmitResult =
  | {
      accepted: true
      duplicate: false
      status: 'pending' | 'claimed' | 'processed'
      ratingId: Id<'engineFeedbackRatings'>
      batchId?: Id<'engineFeedbackBatches'>
    }
  | {
      accepted: false
      duplicate: true
      status: 'pending' | 'claimed' | 'processed'
      batchId?: Id<'engineFeedbackBatches'>
    }
  | { accepted: false; reason: 'invalid_feedback' | 'not_eligible' }

export const submitRating = mutation({
  args: {
    sessionId: v.id('sessions'),
    rating: v.number(),
    rationale: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<SubmitResult> => {
    const rationale = args.rationale.trim()
    if (
      !Number.isInteger(args.rating) ||
      args.rating < 0 ||
      args.rating > 10 ||
      rationale.length === 0 ||
      rationale.length > MAX_TEXT_CHARS
    ) {
      return { accepted: false, reason: 'invalid_feedback' }
    }

    const session = await ctx.db.get(args.sessionId)
    if (
      session === null ||
      session.deletedAt !== undefined ||
      session.status !== 'preview_ready'
    ) {
      return { accepted: false, reason: 'not_eligible' }
    }

    const isOwner = await isSessionOwner(
      ctx,
      session,
      args.anonymousOwnerSecret,
    )
    const isAdmin = isOwner ? false : await isUserAdmin(ctx)
    if (!isOwner && !isAdmin) {
      return { accepted: false, reason: 'not_eligible' }
    }

    const prompt = session.prompt.trim()
    if (!prompt || prompt.length > MAX_TEXT_CHARS) {
      return { accepted: false, reason: 'not_eligible' }
    }

    const existing = await ctx.db
      .query('engineFeedbackRatings')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', session._id))
      .unique()
    if (existing !== null) {
      return {
        accepted: false,
        duplicate: true,
        status: existing.status,
        ...(existing.batchId ? { batchId: existing.batchId } : {}),
      }
    }

    const identity = await ctx.auth.getUserIdentity()
    const normalizedPrompt = normalizePrompt(prompt)
    const submittedAt = Date.now()
    const ratingId = await ctx.db.insert('engineFeedbackRatings', {
      sessionId: session._id,
      prompt,
      normalizedPrompt,
      rating: args.rating,
      rationale,
      status: 'pending',
      submittedAt,
      ...(identity?.tokenIdentifier
        ? { submitterTokenIdentifier: identity.tokenIdentifier }
        : {}),
    })

    const existingBrief = await ctx.db
      .query('engineFeedbackBriefs')
      .withIndex('by_normalizedPrompt', (index) =>
        index.eq('normalizedPrompt', normalizedPrompt),
      )
      .unique()
    if (existingBrief === null) {
      await ctx.db.insert('engineFeedbackBriefs', {
        prompt,
        normalizedPrompt,
        status: 'pending',
        pendingCount: 1,
        createdAt: submittedAt,
        updatedAt: submittedAt,
      })
    } else {
      await ctx.db.patch(existingBrief._id, {
        prompt: existingBrief.prompt || prompt,
        status: 'pending',
        pendingCount: existingBrief.pendingCount + 1,
        updatedAt: submittedAt,
      })
    }

    if (await hasReadyBatch(ctx)) {
      await ctx.scheduler.runAfter(
        0,
        internal.engineFeedbackWorker.processPendingRatings,
        {},
      )
    }

    return {
      accepted: true,
      duplicate: false,
      status: 'pending',
      ratingId,
    }
  },
})

export const kickPending = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx)
    await ctx.scheduler.runAfter(
      0,
      internal.engineFeedbackWorker.processPendingRatings,
      {},
    )
    return { scheduled: true }
  },
})

export const listRatings = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx)
    const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 50)))
    return await ctx.db.query('engineFeedbackRatings').order('desc').take(limit)
  },
})

export const listBatches = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx)
    const limit = Math.min(100, Math.max(1, Math.floor(args.limit ?? 50)))
    return await ctx.db.query('engineFeedbackBatches').order('desc').take(limit)
  },
})

export const getBatch = query({
  args: { batchId: v.id('engineFeedbackBatches') },
  handler: async (ctx, args) => {
    await requireAdmin(ctx)
    const batch = await ctx.db.get(args.batchId)
    if (batch === null) return null
    const ratings = await ctx.db
      .query('engineFeedbackRatings')
      .withIndex('by_batchId_and_submittedAt', (index) =>
        index.eq('batchId', args.batchId),
      )
      .take(MAX_BATCH_RATINGS)
    return { batch, ratings }
  },
})

export const claimNextBatch = internalMutation({
  args: {},
  handler: async (ctx) => {
    const briefs = await ctx.db
      .query('engineFeedbackBriefs')
      .withIndex('by_status_and_createdAt', (index) =>
        index.eq('status', 'pending'),
      )
      .take(REQUIRED_UNIQUE_BRIEFS)
    if (briefs.length < REQUIRED_UNIQUE_BRIEFS) return null

    const selectedRatings = []
    for (const brief of briefs) {
      const rating = await ctx.db
        .query('engineFeedbackRatings')
        .withIndex('by_status_and_normalizedPrompt_and_submittedAt', (index) =>
          index
            .eq('status', 'pending')
            .eq('normalizedPrompt', brief.normalizedPrompt),
        )
        .take(1)
      if (rating[0]) selectedRatings.push({ brief, rating: rating[0] })
    }
    if (selectedRatings.length !== REQUIRED_UNIQUE_BRIEFS) return null

    const now = Date.now()
    const batchId = await ctx.db.insert('engineFeedbackBatches', {
      status: 'running',
      feedbackCount: selectedRatings.length,
      uniqueBriefCount: selectedRatings.length,
      createdAt: now,
      startedAt: now,
    })
    for (const { brief, rating } of selectedRatings) {
      await ctx.db.patch(rating._id, { status: 'claimed', batchId })
      const pendingCount = Math.max(0, brief.pendingCount - 1)
      await ctx.db.patch(brief._id, {
        pendingCount,
        status: pendingCount > 0 ? 'pending' : 'idle',
        updatedAt: now,
      })
    }
    return { batchId }
  },
})

export const loadBatchForSynthesis = internalQuery({
  args: { batchId: v.id('engineFeedbackBatches') },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId)
    if (batch === null || batch.status !== 'running') return null
    const ratings = await ctx.db
      .query('engineFeedbackRatings')
      .withIndex('by_batchId_and_submittedAt', (index) =>
        index.eq('batchId', args.batchId),
      )
      .take(MAX_BATCH_RATINGS)
    if (ratings.length !== REQUIRED_UNIQUE_BRIEFS) return null
    const sessions = await Promise.all(
      ratings.map((rating) => ctx.db.get(rating.sessionId)),
    )
    if (
      sessions.some(
        (session) => session === null || session.deletedAt !== undefined,
      )
    ) {
      return null
    }
    return {
      batch,
      feedback: ratings.map((rating) => ({
        id: String(rating._id),
        prompt: rating.prompt,
        score: rating.rating,
        findings: [],
        suggestion: rating.rationale,
        source: 'human-rating',
      })),
    }
  },
})

export const completeBatch = internalMutation({
  args: {
    batchId: v.id('engineFeedbackBatches'),
    beforeBlocks: v.object({
      universal: v.string(),
      design: v.string(),
      mobile: v.string(),
      prevent: v.string(),
      images: v.string(),
    }),
    afterBlocks: v.object({
      universal: v.string(),
      design: v.string(),
      mobile: v.string(),
      prevent: v.string(),
      images: v.string(),
    }),
    beforeBlockHashes: v.record(v.string(), v.string()),
    afterBlockHashes: v.record(v.string(), v.string()),
    sourceHashes: v.record(v.string(), v.string()),
    action: v.union(v.literal('keep'), v.literal('replace')),
    rationale: v.string(),
    evidenceIds: v.array(v.string()),
    changes: v.array(
      v.object({
        blockKey: v.string(),
        text: v.string(),
        rationale: v.string(),
        evidenceIds: v.array(v.string()),
      }),
    ),
    usage: v.optional(
      v.object({
        promptTokens: v.optional(v.number()),
        completionTokens: v.optional(v.number()),
        totalTokens: v.optional(v.number()),
      }),
    ),
    usageCoverage: v.union(
      v.literal('complete'),
      v.literal('partial'),
      v.literal('unavailable'),
    ),
    elapsedMs: v.number(),
    provider: v.string(),
    model: v.string(),
    attempts: v.array(
      v.object({
        attempt: v.number(),
        elapsedMs: v.number(),
        status: v.optional(v.number()),
        error: v.optional(v.string()),
        usage: v.optional(
          v.object({
            promptTokens: v.optional(v.number()),
            completionTokens: v.optional(v.number()),
            totalTokens: v.optional(v.number()),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId)
    if (batch === null || batch.status !== 'running') return null
    const status = args.action === 'replace' ? 'needs_review' : 'keep'
    await ctx.db.patch(args.batchId, {
      status,
      beforeBlocks: args.beforeBlocks,
      afterBlocks: args.afterBlocks,
      beforeBlockHashes: args.beforeBlockHashes,
      afterBlockHashes: args.afterBlockHashes,
      sourceHashes: args.sourceHashes,
      action: args.action,
      rationale: args.rationale.slice(0, MAX_TEXT_CHARS),
      evidenceIds: args.evidenceIds.slice(0, MAX_BATCH_RATINGS),
      changes: args.changes.map((change) => ({
        ...change,
        rationale: change.rationale.slice(0, MAX_TEXT_CHARS),
      })),
      ...(args.usage ? { usage: args.usage } : {}),
      usageCoverage: args.usageCoverage,
      elapsedMs: args.elapsedMs,
      provider: args.provider.slice(0, 80),
      model: args.model.slice(0, 120),
      attempts: args.attempts.slice(0, 1).map((attempt) => ({
        attempt: attempt.attempt,
        elapsedMs: attempt.elapsedMs,
        ...(attempt.status !== undefined ? { status: attempt.status } : {}),
        ...(attempt.error ? { error: attempt.error.slice(0, 500) } : {}),
        ...(attempt.usage ? { usage: attempt.usage } : {}),
      })),
      finishedAt: Date.now(),
    })

    const ratings = await ctx.db
      .query('engineFeedbackRatings')
      .withIndex('by_batchId_and_submittedAt', (index) =>
        index.eq('batchId', args.batchId),
      )
      .take(MAX_BATCH_RATINGS)
    for (const rating of ratings) {
      if (rating.status === 'claimed') {
        await ctx.db.patch(rating._id, {
          status: 'processed',
          processedAt: Date.now(),
        })
      }
    }
    if (await hasReadyBatch(ctx)) {
      await ctx.scheduler.runAfter(
        0,
        internal.engineFeedbackWorker.processPendingRatings,
        {},
      )
    }
    return { status }
  },
})

export const failBatch = internalMutation({
  args: {
    batchId: v.id('engineFeedbackBatches'),
    error: v.string(),
    attempts: v.array(
      v.object({
        attempt: v.number(),
        elapsedMs: v.number(),
        status: v.optional(v.number()),
        error: v.optional(v.string()),
        usage: v.optional(
          v.object({
            promptTokens: v.optional(v.number()),
            completionTokens: v.optional(v.number()),
            totalTokens: v.optional(v.number()),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const batch = await ctx.db.get(args.batchId)
    if (batch === null || batch.status !== 'running') return null
    await ctx.db.patch(args.batchId, {
      status: 'failed',
      error: args.error.slice(0, 1_000),
      attempts: args.attempts.slice(0, 1).map((attempt) => ({
        attempt: attempt.attempt,
        elapsedMs: attempt.elapsedMs,
        ...(attempt.status !== undefined ? { status: attempt.status } : {}),
        ...(attempt.error ? { error: attempt.error.slice(0, 500) } : {}),
        ...(attempt.usage ? { usage: attempt.usage } : {}),
      })),
      finishedAt: Date.now(),
    })
    const ratings = await ctx.db
      .query('engineFeedbackRatings')
      .withIndex('by_batchId_and_submittedAt', (index) =>
        index.eq('batchId', args.batchId),
      )
      .take(MAX_BATCH_RATINGS)
    for (const rating of ratings) {
      if (rating.status === 'claimed') {
        await ctx.db.patch(rating._id, {
          status: 'processed',
          processedAt: Date.now(),
        })
      }
    }
    return { status: 'failed' }
  },
})
