import { defineTable } from 'convex/server'
import { v } from 'convex/values'

export const engineFeedbackTables = {
  engineFeedbackBriefs: defineTable({
    prompt: v.string(),
    normalizedPrompt: v.string(),
    status: v.union(v.literal('pending'), v.literal('idle')),
    pendingCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_normalizedPrompt', ['normalizedPrompt'])
    .index('by_status_and_createdAt', ['status', 'createdAt']),

  engineFeedbackRatings: defineTable({
    sessionId: v.id('sessions'),
    prompt: v.string(),
    normalizedPrompt: v.string(),
    rating: v.number(),
    rationale: v.string(),
    status: v.union(
      v.literal('pending'),
      v.literal('claimed'),
      v.literal('processed'),
    ),
    batchId: v.optional(v.id('engineFeedbackBatches')),
    submittedAt: v.number(),
    submitterTokenIdentifier: v.optional(v.string()),
    processedAt: v.optional(v.number()),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_status_and_submittedAt', ['status', 'submittedAt'])
    .index('by_status_and_normalizedPrompt_and_submittedAt', [
      'status',
      'normalizedPrompt',
      'submittedAt',
    ])
    .index('by_batchId_and_submittedAt', ['batchId', 'submittedAt']),

  engineFeedbackBatches: defineTable({
    status: v.union(
      v.literal('running'),
      v.literal('needs_review'),
      v.literal('keep'),
      v.literal('failed'),
    ),
    feedbackCount: v.number(),
    uniqueBriefCount: v.number(),
    createdAt: v.number(),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    beforeBlocks: v.optional(
      v.object({
        universal: v.string(),
        design: v.string(),
        mobile: v.string(),
        prevent: v.string(),
        images: v.string(),
      }),
    ),
    afterBlocks: v.optional(
      v.object({
        universal: v.string(),
        design: v.string(),
        mobile: v.string(),
        prevent: v.string(),
        images: v.string(),
      }),
    ),
    beforeBlockHashes: v.optional(v.record(v.string(), v.string())),
    afterBlockHashes: v.optional(v.record(v.string(), v.string())),
    sourceHashes: v.optional(v.record(v.string(), v.string())),
    action: v.optional(v.union(v.literal('keep'), v.literal('replace'))),
    rationale: v.optional(v.string()),
    evidenceIds: v.optional(v.array(v.string())),
    changes: v.optional(
      v.array(
        v.object({
          blockKey: v.string(),
          text: v.string(),
          rationale: v.string(),
          evidenceIds: v.array(v.string()),
        }),
      ),
    ),
    usage: v.optional(
      v.object({
        promptTokens: v.optional(v.number()),
        completionTokens: v.optional(v.number()),
        totalTokens: v.optional(v.number()),
      }),
    ),
    usageCoverage: v.optional(
      v.union(
        v.literal('complete'),
        v.literal('partial'),
        v.literal('unavailable'),
      ),
    ),
    elapsedMs: v.optional(v.number()),
    provider: v.optional(v.string()),
    model: v.optional(v.string()),
    attempts: v.optional(
      v.array(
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
    ),
    error: v.optional(v.string()),
  }).index('by_status_and_createdAt', ['status', 'createdAt']),
}
