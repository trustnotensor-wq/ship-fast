import { v } from 'convex/values'

import type { MutationCtx } from './_generated/server'
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server'
import { resolveAdminActor } from './lib/admin_audit_helpers'
import {
  evaluateQueueHealth,
  fingerprintPayload,
  isReplayable,
  normalizeClassification,
  redactDeadLetterPayload,
} from './lib/dead_letter_helpers'
import { verifyServerSecret } from './lib/server_secret'

const enqueueArgs = {
  source: v.string(),
  dedupeKey: v.string(),
  payloadJson: v.string(),
  attemptCount: v.number(),
  error: v.string(),
  failedAt: v.number(),
  classification: v.optional(v.string()),
  operation: v.optional(v.string()),
  correlationId: v.optional(v.string()),
}

type EnqueueInput = {
  source: string
  dedupeKey: string
  payloadJson: string
  attemptCount: number
  error: string
  failedAt: number
  classification?: string
  operation?: string
  correlationId?: string
}

/**
 * Parses, redacts, and fingerprints one payload.
 *
 * A payload that will not parse is stored as an opaque marker rather than
 * verbatim: unparseable text is exactly the case where we cannot tell whether
 * it contains a customer's prompt.
 */
async function preparePayload(payloadJson: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(payloadJson)
  } catch {
    return {
      redactedJson: JSON.stringify({ unparseable: true }),
      fingerprint: await fingerprintPayload(payloadJson),
    }
  }
  return {
    redactedJson: JSON.stringify(redactDeadLetterPayload(parsed)),
    fingerprint: await fingerprintPayload(parsed),
  }
}

async function enqueueEntry(ctx: MutationCtx, args: EnqueueInput) {
  const existing = await ctx.db
    .query('deadLetterQueue')
    .withIndex('by_source_and_dedupeKey', (index) =>
      index.eq('source', args.source).eq('dedupeKey', args.dedupeKey),
    )
    .unique()

  const { redactedJson, fingerprint } = await preparePayload(args.payloadJson)

  // The same work failing again bumps the attempt count rather than creating a
  // second row, so one broken job cannot flood the queue.
  if (existing !== null) {
    await ctx.db.patch(existing._id, {
      attemptCount: Math.max(existing.attemptCount, args.attemptCount),
      error: args.error,
      updatedAt: args.failedAt,
    })
    return existing._id
  }

  return ctx.db.insert('deadLetterQueue', {
    source: args.source,
    dedupeKey: args.dedupeKey,
    payloadJson: redactedJson,
    payloadFingerprint: fingerprint,
    attemptCount: args.attemptCount,
    error: args.error,
    failedAt: args.failedAt,
    status: 'open' as const,
    updatedAt: args.failedAt,
    classification: normalizeClassification(args.classification),
    ...(args.operation === undefined ? {} : { operation: args.operation }),
    ...(args.correlationId === undefined
      ? {}
      : { correlationId: args.correlationId }),
    replayCount: 0,
  })
}

export const enqueue = internalMutation({
  args: enqueueArgs,
  handler: async (ctx, args) => enqueueEntry(ctx, args),
})

/**
 * The same enqueue, reachable from the Node server where generation actually
 * runs. Guarded by the shared server secret because it is called without a user
 * identity.
 */
export const recordTerminalFailure = mutation({
  args: { ...enqueueArgs, secret: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(
      'SHARE_BONUS_MUTATION_SECRET',
      args.secret,
      'Dead-letter recording is not authorized.',
    )
    return { entryId: await enqueueEntry(ctx, args) }
  },
})

export const listOpen = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    ctx.db
      .query('deadLetterQueue')
      .withIndex('by_status_and_failedAt', (index) =>
        index.eq('status', 'open'),
      )
      .order('desc')
      .take(Math.min(Math.max(args.limit ?? 50, 1), 100)),
})

/** Operator view. Admin-only, and it never returns a payload at all. */
export const listForOperator = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    if ((await resolveAdminActor(ctx)) === null) return []
    const entries = await ctx.db
      .query('deadLetterQueue')
      .withIndex('by_status_and_failedAt', (index) =>
        index.eq('status', 'open'),
      )
      .order('desc')
      .take(Math.min(Math.max(args.limit ?? 50, 1), 100))

    return entries.map((entry) => {
      const classification = normalizeClassification(entry.classification)
      return {
        id: entry._id,
        source: entry.source,
        operation: entry.operation ?? null,
        classification,
        replayable: isReplayable(classification),
        correlationId: entry.correlationId ?? null,
        payloadFingerprint: entry.payloadFingerprint ?? null,
        attemptCount: entry.attemptCount,
        replayCount: entry.replayCount ?? 0,
        error: entry.error,
        failedAt: entry.failedAt,
      }
    })
  },
})

/** Growth and poison alerts over the currently open entries. */
export const health = query({
  args: {},
  handler: async (ctx) => {
    const open = await ctx.db
      .query('deadLetterQueue')
      .withIndex('by_status_and_failedAt', (index) =>
        index.eq('status', 'open'),
      )
      .take(500)

    const fingerprintCounts: Record<string, number> = {}
    for (const entry of open) {
      const key = entry.payloadFingerprint ?? 'unknown'
      fingerprintCounts[key] = (fingerprintCounts[key] ?? 0) + 1
    }

    return {
      openCount: open.length,
      alerts: evaluateQueueHealth({
        openCount: open.length,
        fingerprintCounts,
      }),
    }
  },
})

export const resolve = internalMutation({
  args: {
    entryId: v.id('deadLetterQueue'),
    resolvedAt: v.number(),
    resolution: v.optional(
      v.union(
        v.literal('replayed'),
        v.literal('discarded'),
        v.literal('fixed'),
      ),
    ),
    resolvedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId)
    if (!entry || entry.status === 'resolved') return false

    await ctx.db.patch(entry._id, {
      resolvedAt: args.resolvedAt,
      status: 'resolved',
      updatedAt: args.resolvedAt,
      resolution: args.resolution ?? 'fixed',
      ...(args.resolvedBy === undefined ? {} : { resolvedBy: args.resolvedBy }),
    })
    return true
  },
})

/**
 * Records that an admin replayed an entry.
 *
 * It records the decision; it does **not** re-run the work. Re-running belongs
 * to the producer, because only the producer knows whether its side effects are
 * safe to repeat — a blind generic replay is how a queue drain turns into a
 * second charge.
 */
export const markReplayed = mutation({
  args: {
    entryId: v.id('deadLetterQueue'),
    now: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await resolveAdminActor(ctx)
    if (actor === null) return { replayed: false, reason: 'forbidden' as const }

    const entry = await ctx.db.get(args.entryId)
    if (entry === null) return { replayed: false, reason: 'not_found' as const }
    // Idempotent: a second click on an already-resolved entry is a no-op, not a
    // second replay.
    if (entry.status === 'resolved') {
      return { replayed: false, reason: 'already_resolved' as const }
    }
    if (!isReplayable(normalizeClassification(entry.classification))) {
      return { replayed: false, reason: 'not_replayable' as const }
    }

    const now = args.now ?? Date.now()
    await ctx.db.patch(entry._id, {
      status: 'resolved',
      resolution: 'replayed',
      resolvedAt: now,
      resolvedBy: actor.actorSubject,
      replayCount: (entry.replayCount ?? 0) + 1,
      lastReplayedAt: now,
      updatedAt: now,
    })
    return { replayed: true, reason: 'ok' as const }
  },
})
