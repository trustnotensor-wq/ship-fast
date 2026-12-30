import { defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  moderationCategory,
  moderationDecisionSource,
  moderationField,
  moderationSurface,
} from './unions.ts'

export const moderationTables = {
  contentModerationFlags: defineTable({
    // Legacy rows retain this only until the bounded redaction migration runs.
    // New writes store `promptFingerprint` instead.
    prompt: v.optional(v.string()),
    promptFingerprint: v.optional(v.string()),
    surface: moderationSurface,
    matchedField: moderationField,
    category: moderationCategory,
    ruleId: v.string(),
    decisionSource: moderationDecisionSource,
    classifierModel: v.optional(v.string()),
    userId: v.optional(v.string()),
    userName: v.optional(v.string()),
    userEmail: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    sessionId: v.optional(v.id('sessions')),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
  })
    .index('by_userId_and_createdAt', ['userId', 'createdAt'])
    .index('by_anonymousClientIdHash_and_createdAt', [
      'anonymousClientIdHash',
      'createdAt',
    ])
    .index('by_clientIpHash_and_createdAt', ['clientIpHash', 'createdAt'])
    .index('by_sessionId_and_createdAt', ['sessionId', 'createdAt'])
    .index('by_category_and_createdAt', ['category', 'createdAt'])
    .index('by_createdAt', ['createdAt'])
    .index('by_expiresAt', ['expiresAt']),
}
