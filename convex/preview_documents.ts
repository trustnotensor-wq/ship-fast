import { v } from 'convex/values'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  httpAction,
  internalMutation,
  internalQuery,
} from './_generated/server'
import type { QueryCtx } from './_generated/server'
import {
  matchesServerSecret,
  SERVER_MUTATION_SECRET_ENV,
} from './lib/server_secret'

/**
 * Durable store behind `/api/preview-doc/<hash>`.
 *
 * The app server keeps a hot in-memory copy of every preview document it
 * registers; this is the copy that survives a deploy, a restart, the hot
 * copy's expiry, or a browser restoring an old frame URL hours later — the
 * cases that used to answer "Preview document expired or not found" for a
 * document whose data still existed.
 *
 * Built for a small app host: each direction is ONE HTTP round trip from the
 * app server (store: `POST /preview-documents`, load: `GET`), and the stored
 * bytes are the brotli body the app serves as-is — nothing is re-encoded on
 * either side. Server-only (shared server secret in a header).
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** Documents nobody served or registered for this long are deleted. */
export const PREVIEW_DOCUMENT_RETENTION_MS = 30 * DAY_MS
/** Matches the app's 2 MB HTML cap; compressed bodies are far smaller. */
const MAX_STORED_BYTES = 2_000_000
const PURGE_BATCH = 100
const SECRET_HEADER = 'x-ship-fast-server-secret'

/** Lowercase hex sha256 of the HTML — the only id shape accepted. */
const isDocumentHash = (hash: string | null): hash is string =>
  hash !== null && /^[0-9a-f]{64}$/.test(hash)

const findByHash = (ctx: QueryCtx, hash: string) =>
  ctx.db
    .query('previewDocuments')
    .withIndex('by_hash', (q) => q.eq('hash', hash))
    .unique()

/**
 * The stored blob of a document, and whether its retention clock is due a
 * refresh. A query: the hot read path commits no write transaction.
 */
export const lookup = internalQuery({
  args: { hash: v.string() },
  returns: v.union(
    v.object({ storageId: v.id('_storage'), refresh: v.boolean() }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const row = await findByHash(ctx, args.hash)
    if (!row) return null
    return {
      storageId: row.storageId,
      refresh: Date.now() - row.lastUsedAt > DAY_MS,
    }
  },
})

/** Refreshes the retention clock (at most daily, see `lookup`). */
export const touch = internalMutation({
  args: { hash: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByHash(ctx, args.hash)
    if (row) {
      await ctx.db.patch('previewDocuments', row._id, {
        lastUsedAt: Date.now(),
      })
    }
    return null
  },
})

/** Records a stored blob; a concurrent duplicate's blob is deleted. */
export const insert = internalMutation({
  args: { hash: v.string(), storageId: v.id('_storage'), size: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now()
    const existing = await findByHash(ctx, args.hash)
    if (existing) {
      if (existing.storageId !== args.storageId) {
        await ctx.storage.delete(args.storageId)
      }
      await ctx.db.patch('previewDocuments', existing._id, { lastUsedAt: now })
      return null
    }
    await ctx.db.insert('previewDocuments', {
      hash: args.hash,
      storageId: args.storageId,
      size: args.size,
      createdAt: now,
      lastUsedAt: now,
    })
    return null
  },
})

/** Daily: deletes documents unused for the retention period, in batches. */
export const purgeUnused = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - PREVIEW_DOCUMENT_RETENTION_MS
    const stale = await ctx.db
      .query('previewDocuments')
      .withIndex('by_lastUsedAt', (q) => q.lt('lastUsedAt', cutoff))
      .take(PURGE_BATCH)
    for (const row of stale) {
      await ctx.storage.delete(row.storageId)
      await ctx.db.delete('previewDocuments', row._id)
    }
    if (stale.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(
        0,
        internal.preview_documents.purgeUnused,
        {},
      )
    }
    return null
  },
})

const status = (code: number) => new Response(null, { status: code })

const authorized = (request: Request) =>
  matchesServerSecret(
    SERVER_MUTATION_SECRET_ENV,
    request.headers.get(SECRET_HEADER),
  )

/** `POST /preview-documents?hash=<sha256>` — body: the encoded document. */
export const storeHttp = httpAction(async (ctx, request) => {
  if (!authorized(request)) return status(403)
  const hash = new URL(request.url).searchParams.get('hash')
  if (!isDocumentHash(hash)) return status(400)
  const existing = await ctx.runQuery(internal.preview_documents.lookup, {
    hash,
  })
  if (existing) {
    // Already stored: nothing to write beyond a (daily) refresh.
    if (existing.refresh) {
      await ctx.runMutation(internal.preview_documents.touch, { hash })
    }
    return status(204)
  }
  const body = await request.blob()
  if (body.size === 0 || body.size > MAX_STORED_BYTES) return status(413)
  const storageId: Id<'_storage'> = await ctx.storage.store(body)
  await ctx.runMutation(internal.preview_documents.insert, {
    hash,
    storageId,
    size: body.size,
  })
  return status(201)
})

/** `GET /preview-documents?hash=<sha256>` — the encoded document, or 404. */
export const loadHttp = httpAction(async (ctx, request) => {
  if (!authorized(request)) return status(403)
  const hash = new URL(request.url).searchParams.get('hash')
  if (!isDocumentHash(hash)) return status(400)
  const found = await ctx.runQuery(internal.preview_documents.lookup, {
    hash,
  })
  if (!found) return status(404)
  const { storageId } = found
  if (found.refresh) {
    // Off the response path: the bytes do not wait for the write.
    await ctx.scheduler.runAfter(0, internal.preview_documents.touch, { hash })
  }
  const blob = await ctx.storage.get(storageId)
  if (!blob) return status(404)
  return new Response(blob, {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream' },
  })
})
