import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'

type PreviewSource = Doc<'previews'>['source']

type PreviewInsertDoc = {
  sessionId: Id<'sessions'>
  version: number
  html?: string
  renderedHtmlStorageId?: Id<'_storage'>
  generatedSource?: string
  compositionSpecJson?: string
  siteSpecJson?: string
  createdAt: number
  source: PreviewSource
}

/**
 * Insert a previews row AND its slim previewIndex row in the same mutation
 * (same transaction — they can never drift).
 *
 * Every previews insert MUST go through this helper: history lists read
 * previewIndex because previews docs carry full html/source/spec payloads
 * (~100s of KB each) and listing them dominated Database I/O.
 */
export async function insertPreviewWithIndex(
  ctx: Pick<MutationCtx, 'db'>,
  doc: PreviewInsertDoc,
): Promise<Id<'previews'>> {
  const previewId = await ctx.db.insert('previews', doc)
  await ctx.db.insert('previewIndex', {
    previewId,
    sessionId: doc.sessionId,
    version: doc.version,
    source: doc.source,
    createdAt: doc.createdAt,
  })
  return previewId
}

export type PreviewHistoryItem = {
  previewId: Id<'previews'>
  version: number
  source: PreviewSource
  createdAt: number
}

/**
 * Preview history for a session, newest first, capped at `limit`.
 *
 * Reads slim previewIndex rows (~100B each) instead of fat previews docs.
 * Rows written before previewIndex existed have no slim entry: the tail is
 * backfilled from previews with a bounded index-range read (only versions
 * older than the oldest indexed one), so legacy sessions still restore.
 */
export async function listSessionPreviewHistoryItems(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  limit = 80,
): Promise<PreviewHistoryItem[]> {
  const indexed = await ctx.db
    .query('previewIndex')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', sessionId),
    )
    .order('desc')
    .take(limit)

  if (indexed.length >= limit) {
    return indexed.map((row) => ({
      previewId: row.previewId,
      version: row.version,
      source: row.source,
      createdAt: row.createdAt,
    }))
  }

  const oldestIndexedVersion = indexed.at(-1)?.version ?? Number.MAX_VALUE
  const legacyRows = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', sessionId).lt('version', oldestIndexedVersion),
    )
    .order('desc')
    .take(limit - indexed.length)

  return [
    ...indexed.map((row) => ({
      previewId: row.previewId,
      version: row.version,
      source: row.source,
      createdAt: row.createdAt,
    })),
    ...legacyRows.map((preview) => ({
      previewId: preview._id,
      version: preview.version,
      source: preview.source,
      createdAt: preview.createdAt,
    })),
  ]
}
