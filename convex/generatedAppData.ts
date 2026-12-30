/**
 * Convex CRUD functions for generated app data.
 *
 * Generated HTML apps call these via /api/convex-proxy to persist
 * app data (todos, inventory items, notes, etc.) scoped to their session.
 *
 * SECURITY: every export here is a PUBLIC internet endpoint — `VITE_CONVEX_URL`
 * ships in the browser bundle, so "only our proxy calls it" is not a control.
 * These functions used to take a caller-supplied `sessionId` and trust it,
 * which let anyone read, overwrite, or wipe any other session's stored app
 * data (cross-tenant IDOR). Reads now go through `canReadPrivateSession` (so
 * public sessions stay readable and private ones do not leak) and writes
 * through `assertCanMutateSession` (owner or admin only).
 */

import { ConvexError, v } from 'convex/values'

import type { Doc } from './_generated/dataModel'
import { mutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import {
  assertCanMutateSession,
  canReadPrivateSession,
} from './lib/session/session_access_helpers'

/**
 * `generatedAppData.sessionId` is a plain string column, so a caller can send
 * anything. Normalize it to a real session document before any access check.
 */
const loadSession = async (
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: string,
): Promise<Doc<'sessions'>> => {
  // `normalizeId` returns null for a malformed / wrong-table id instead of
  // throwing, so a garbage `sessionId` becomes a clean NOT_FOUND.
  const id = ctx.db.normalizeId('sessions', sessionId)
  const session = id === null ? null : await ctx.db.get(id)
  if (session === null) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
  }
  return session
}

const assertCanReadSessionData = async (
  ctx: QueryCtx,
  sessionId: string,
  anonymousOwnerSecret: string | undefined,
): Promise<void> => {
  const session = await loadSession(ctx, sessionId)
  if (await canReadPrivateSession(ctx, session, anonymousOwnerSecret)) return
  throw new ConvexError({
    code: 'FORBIDDEN',
    message: 'You do not have access to this session',
  })
}

const assertCanWriteSessionData = async (
  ctx: MutationCtx,
  sessionId: string,
  anonymousOwnerSecret: string | undefined,
): Promise<void> => {
  const session = await loadSession(ctx, sessionId)
  await assertCanMutateSession(ctx, session, anonymousOwnerSecret)
}

/**
 * Get all data for a session+namespace.
 * Returns array of {key, value, _id, updatedAt}.
 */
export const list = query({
  args: {
    sessionId: v.string(),
    namespace: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanReadSessionData(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const rows = await ctx.db
      .query('generatedAppData')
      .withIndex('by_session_namespace', (q) =>
        q.eq('sessionId', args.sessionId).eq('namespace', args.namespace),
      )
      .collect()
    return rows.map((r) => ({
      _id: r._id,
      key: r.key,
      value: r.value,
      updatedAt: r.updatedAt,
    }))
  },
})

/**
 * Get a single value by session+namespace+key.
 */
export const get = query({
  args: {
    sessionId: v.string(),
    namespace: v.string(),
    key: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanReadSessionData(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const row = await ctx.db
      .query('generatedAppData')
      .withIndex('by_session_namespace_key', (q) =>
        q
          .eq('sessionId', args.sessionId)
          .eq('namespace', args.namespace)
          .eq('key', args.key),
      )
      .first()
    if (!row) return null
    return {
      _id: row._id,
      key: row.key,
      value: row.value,
      updatedAt: row.updatedAt,
    }
  },
})

/**
 * Upsert a value by session+namespace+key.
 * If the key exists, update the value. Otherwise, insert a new row.
 */
export const upsert = mutation({
  args: {
    sessionId: v.string(),
    namespace: v.string(),
    key: v.string(),
    value: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWriteSessionData(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const now = Date.now()
    const existing = await ctx.db
      .query('generatedAppData')
      .withIndex('by_session_namespace_key', (q) =>
        q
          .eq('sessionId', args.sessionId)
          .eq('namespace', args.namespace)
          .eq('key', args.key),
      )
      .first()

    if (existing) {
      await ctx.db.patch(existing._id, {
        value: args.value,
        updatedAt: now,
      })
      return { _id: existing._id, updatedAt: now, created: false }
    }

    const id = await ctx.db.insert('generatedAppData', {
      sessionId: args.sessionId,
      namespace: args.namespace,
      key: args.key,
      value: args.value,
      createdAt: now,
      updatedAt: now,
    })
    return { _id: id, updatedAt: now, created: true }
  },
})

/**
 * Delete a value by session+namespace+key.
 */
export const remove = mutation({
  args: {
    sessionId: v.string(),
    namespace: v.string(),
    key: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWriteSessionData(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const row = await ctx.db
      .query('generatedAppData')
      .withIndex('by_session_namespace_key', (q) =>
        q
          .eq('sessionId', args.sessionId)
          .eq('namespace', args.namespace)
          .eq('key', args.key),
      )
      .first()
    if (!row) return { deleted: false }
    await ctx.db.delete(row._id)
    return { deleted: true }
  },
})

/**
 * Delete all data for a session+namespace.
 */
export const clearNamespace = mutation({
  args: {
    sessionId: v.string(),
    namespace: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertCanWriteSessionData(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const rows = await ctx.db
      .query('generatedAppData')
      .withIndex('by_session_namespace', (q) =>
        q.eq('sessionId', args.sessionId).eq('namespace', args.namespace),
      )
      .collect()
    for (const row of rows) {
      await ctx.db.delete(row._id)
    }
    return { deleted: rows.length }
  },
})
