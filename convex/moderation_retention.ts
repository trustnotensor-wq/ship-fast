import { v } from 'convex/values'

import { internal } from './_generated/api'
import { env, internalMutation } from './_generated/server'
import {
  fingerprintBlockedPrompt,
  hasValidContentModerationFingerprintSecret,
} from './lib/moderation/content_moderation_fingerprint'
import { CONTENT_MODERATION_RETENTION_MS } from './moderation'

const REDACTION_BATCH_SIZE = 100
const EXPIRY_PURGE_BATCH_SIZE = 100

const fingerprintSecret = (): string => {
  const secret = env.CONTENT_MODERATION_FINGERPRINT_SECRET
  if (!hasValidContentModerationFingerprintSecret(secret)) {
    throw new Error(
      'CONTENT_MODERATION_FINGERPRINT_SECRET must be at least 32 bytes.',
    )
  }
  return secret
}

/**
 * Redacts legacy raw prompts without changing their moderation metadata.
 *
 * New writes never contain a raw prompt. This cursor-chained migration exists
 * solely for rows created before that write boundary was deployed.
 */
export const redactLegacyBlockedPrompts = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const secret = fingerprintSecret()
    const now = Date.now()
    const page = await ctx.db
      .query('contentModerationFlags')
      .withIndex('by_createdAt')
      .paginate({
        cursor: args.cursor ?? null,
        numItems: REDACTION_BATCH_SIZE,
      })

    let deleted = 0
    let redacted = 0
    let retentionPatched = 0

    for (const flag of page.page) {
      const expiresAt = flag.createdAt + CONTENT_MODERATION_RETENTION_MS
      if (expiresAt <= now) {
        await ctx.db.delete(flag._id)
        deleted += 1
        continue
      }

      if (flag.prompt !== undefined) {
        await ctx.db.patch(flag._id, {
          expiresAt,
          prompt: undefined,
          promptFingerprint: await fingerprintBlockedPrompt(
            flag.prompt,
            secret,
          ),
        })
        redacted += 1
        continue
      }

      if (flag.expiresAt === undefined) {
        await ctx.db.patch(flag._id, { expiresAt })
        retentionPatched += 1
      }
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.moderation_retention.redactLegacyBlockedPrompts,
        { cursor: page.continueCursor },
      )
    }

    return {
      deleted,
      hasMore: !page.isDone,
      redacted,
      retentionPatched,
    }
  },
})

/** Deletes expired moderation metadata in bounded, self-chained batches. */
export const purgeExpiredBlockedPromptMetadata = internalMutation({
  args: {},
  handler: async (ctx) => {
    const expired = await ctx.db
      .query('contentModerationFlags')
      .withIndex('by_expiresAt', (index) =>
        index.gte('expiresAt', 0).lte('expiresAt', Date.now()),
      )
      .take(EXPIRY_PURGE_BATCH_SIZE)

    for (const flag of expired) await ctx.db.delete(flag._id)

    const hasMore = expired.length === EXPIRY_PURGE_BATCH_SIZE
    if (hasMore) {
      await ctx.scheduler.runAfter(
        0,
        internal.moderation_retention.purgeExpiredBlockedPromptMetadata,
        {},
      )
    }

    return { deleted: expired.length, hasMore }
  },
})
