import { ConvexError, v } from 'convex/values'

import type { Doc, Id } from './_generated/dataModel'
import { mutation, query } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import { insertPreviewWithIndex } from './lib/session/session_preview_index_helpers'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
} from './lib/server_secret'
import {
  buildImportedSessionDoc,
  collectShowcaseProblems,
  pickShowcaseSessionFields,
  readShowcaseEligibility,
  rewriteStorageUrls,
  sessionCacheVersion,
  type ShowcaseExport,
} from './lib/showcase_import_helpers'
import { generationStatus, taskStatus } from './schema/unions'
import { scheduleSiteCssCompile } from './lib/site_css_schedule'

/**
 * Showcase transfer: copy a finished public generation from one deployment
 * (staging) into another (production) so the production gallery can show it.
 *
 * Every function here is gated on the shared server secret — the runner
 * (scripts/showcase-transfer.ts) is the only intended caller:
 *   1. `exportShowcaseSession` on the SOURCE deployment returns an allow-listed
 *      bundle (no owner identity, IPs, cost or Slack payloads).
 *   2. The runner re-uploads blobs to the TARGET via `generateShowcaseUploadUrl`.
 *   3. `importShowcaseSession` on the TARGET writes the session and all its
 *      render artifacts in ONE mutation (one transaction: a failed import
 *      leaves nothing half-written), with fresh ids and storage references
 *      remapped. Keyed by (sourceDeployment, sourceSessionId): re-running
 *      refreshes the same target session instead of duplicating it.
 *   4. `removeShowcaseImport` deletes exactly what an import wrote (rollback).
 */

const secretArg = { secret: v.string() }

const sessionFieldsValidator = v.object({
  prompt: v.string(),
  preferredLanguage: v.string(),
  preferredExportTarget: v.string(),
  status: v.optional(generationStatus),
  genuiStatus: v.optional(v.string()),
  homepageReady: v.optional(v.boolean()),
  siteSpecReady: v.optional(v.boolean()),
  ready: v.optional(v.boolean()),
  elapsed: v.optional(v.number()),
  themeOverride: v.optional(v.any()),
  themeMode: v.optional(v.union(v.literal('light'), v.literal('dark'))),
  selectedBrandLogo: v.optional(v.any()),
  previewVersion: v.optional(v.number()),
  engineVersion: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.optional(v.number()),
})

const moduleValidator = v.object({
  moduleKey: v.string(),
  source: v.string(),
  status: taskStatus,
  createdAt: v.number(),
  updatedAt: v.number(),
})

const previewSourceValidator = v.union(
  v.literal('generation'),
  v.literal('edit'),
  v.literal('rewrite'),
  v.literal('history_restore'),
  v.literal('cms'),
)

const previewValidator = v.object({
  version: v.number(),
  html: v.optional(v.string()),
  generatedSource: v.optional(v.string()),
  compositionSpecJson: v.optional(v.string()),
  siteSpecJson: v.optional(v.string()),
  createdAt: v.number(),
  source: previewSourceValidator,
})

const siteSpecValidator = v.object({
  specJson: v.optional(v.string()),
  spec: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.optional(v.number()),
})

// editType is enforced by the edits table schema on insert.
const editValidator = v.object({
  previewVersion: v.number(),
  editType: v.string(),
  targetLabel: v.optional(v.string()),
  beforeText: v.optional(v.string()),
  afterText: v.optional(v.string()),
  afterHtml: v.optional(v.string()),
  instruction: v.optional(v.string()),
  occurrenceIndex: v.optional(v.number()),
  locale: v.optional(v.string()),
  canonicalSourceText: v.optional(v.string()),
  materializedInSource: v.optional(v.boolean()),
  createdAt: v.number(),
})

const runCompletedValidator = v.object({
  createdAt: v.number(),
  elapsedMs: v.optional(v.number()),
  previewVersion: v.optional(v.number()),
})

// ─── Source side ────────────────────────────────────────────────────────────

export const exportShowcaseSession = query({
  args: { ...secretArg, sessionId: v.string() },
  handler: async (ctx, args): Promise<ShowcaseExport | null> => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const sessionId = ctx.db.normalizeId('sessions', args.sessionId)
    if (sessionId === null) return null
    const session = await ctx.db.get(sessionId)
    if (session === null) return null

    const [modules, previewRow, siteSpecRow, editRows, runCompletedRow] =
      await Promise.all([
        ctx.db
          .query('generatedModules')
          .withIndex('by_sessionId_moduleKey', (index) =>
            index.eq('sessionId', sessionId),
          )
          .collect(),
        ctx.db
          .query('previews')
          .withIndex('by_sessionId_version', (index) =>
            index.eq('sessionId', sessionId),
          )
          .order('desc')
          .first(),
        ctx.db
          .query('siteSpecs')
          .withIndex('by_sessionId', (index) =>
            index.eq('sessionId', sessionId),
          )
          .first(),
        ctx.db
          .query('edits')
          .withIndex('by_sessionId_createdAt', (index) =>
            index.eq('sessionId', sessionId),
          )
          .collect(),
        ctx.db
          .query('generationEvents')
          .withIndex('by_sessionId_createdAt', (index) =>
            index.eq('sessionId', sessionId),
          )
          .filter((q) => q.eq(q.field('eventType'), 'run_completed'))
          .order('desc')
          .first(),
      ])

    const thumbnailRow = await ctx.db
      .query('galleryPreviewImages')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .unique()
    const thumbnailUrl =
      thumbnailRow === null
        ? null
        : await ctx.storage.getUrl(thumbnailRow.storageId)

    return {
      sourceSessionId: session._id,
      session: pickShowcaseSessionFields(session),
      eligibility: readShowcaseEligibility(session),
      modules: modules.map((module) => ({
        moduleKey: module.moduleKey,
        source: module.source,
        status: module.status,
        createdAt: module.createdAt,
        updatedAt: module.updatedAt,
      })),
      preview:
        previewRow === null
          ? null
          : stripUndefined({
              version: previewRow.version,
              html: previewRow.html,
              generatedSource: previewRow.generatedSource,
              compositionSpecJson: previewRow.compositionSpecJson,
              siteSpecJson: previewRow.siteSpecJson,
              createdAt: previewRow.createdAt,
              source: previewRow.source,
            }),
      siteSpec:
        siteSpecRow === null
          ? null
          : stripUndefined({
              specJson: siteSpecRow.specJson,
              spec: siteSpecRow.spec,
              createdAt: siteSpecRow.createdAt,
              updatedAt: siteSpecRow.updatedAt,
            }),
      edits: editRows.map(
        ({ _id, _creationTime, sessionId: _s, userId: _u, ...edit }) => edit,
      ),
      runCompleted:
        runCompletedRow === null
          ? null
          : stripUndefined({
              createdAt: runCompletedRow.createdAt,
              elapsedMs: runCompletedRow.elapsedMs,
              previewVersion: runCompletedRow.previewVersion,
            }),
      thumbnail:
        thumbnailRow === null || thumbnailUrl === null
          ? null
          : {
              url: thumbnailUrl,
              contentType: thumbnailRow.contentType,
              size: thumbnailRow.size,
              cacheVersion: thumbnailRow.cacheVersion,
            },
    }
  },
})

// ─── Target side ────────────────────────────────────────────────────────────

export const generateShowcaseUploadUrl = mutation({
  args: secretArg,
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    return await ctx.storage.generateUploadUrl()
  },
})

export const importShowcaseSession = mutation({
  args: {
    ...secretArg,
    sourceDeployment: v.string(),
    sourceSessionId: v.string(),
    session: sessionFieldsValidator,
    modules: v.array(moduleValidator),
    preview: v.union(previewValidator, v.null()),
    siteSpec: v.union(siteSpecValidator, v.null()),
    edits: v.array(editValidator),
    runCompleted: v.union(runCompletedValidator, v.null()),
    thumbnail: v.union(
      v.object({
        storageId: v.id('_storage'),
        contentType: v.string(),
        size: v.number(),
        cacheVersion: v.string(),
      }),
      v.null(),
    ),
    // Source-deployment storage URL → blob already re-uploaded to this one.
    storageUrlRewrites: v.array(
      v.object({ fromUrl: v.string(), storageId: v.id('_storage') }),
    ),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)

    const problems = collectShowcaseProblems(
      args as unknown as ShowcaseExport,
      new Set(args.storageUrlRewrites.map((rewrite) => rewrite.fromUrl)),
    )
    if (args.thumbnail !== null) {
      if (args.thumbnail.cacheVersion !== sessionCacheVersion(args.session))
        problems.push('thumbnail cacheVersion does not match session version')
    }
    const uploadedIds = [
      ...args.storageUrlRewrites.map((rewrite) => rewrite.storageId),
      ...(args.thumbnail === null ? [] : [args.thumbnail.storageId]),
    ]
    for (const storageId of uploadedIds) {
      if ((await ctx.db.system.get(storageId)) === null)
        problems.push(`uploaded blob ${storageId} not found`)
    }
    if (problems.length > 0) {
      throw new ConvexError({
        code: 'SHOWCASE_IMPORT_REJECTED',
        message: problems.join('; '),
      })
    }

    const urlMap = new Map<string, string>()
    for (const rewrite of args.storageUrlRewrites) {
      const url = await ctx.storage.getUrl(rewrite.storageId)
      if (url === null) throw new ConvexError('re-uploaded blob has no URL')
      urlMap.set(rewrite.fromUrl, url)
    }

    const existing = await ctx.db
      .query('showcaseImports')
      .withIndex('by_source', (index) =>
        index
          .eq('sourceDeployment', args.sourceDeployment)
          .eq('sourceSessionId', args.sourceSessionId),
      )
      .unique()
    const existingSession =
      existing === null ? null : await ctx.db.get(existing.targetSessionId)

    const sessionDoc = buildImportedSessionDoc(args.session)
    let sessionId: Id<'sessions'>
    if (existing !== null && existingSession !== null) {
      sessionId = existingSession._id
      await clearImportedArtifacts(ctx, sessionId, existing.storageIds)
      await ctx.db.replace(sessionId, sessionDoc)
    } else {
      if (existing !== null) {
        // Target session was deleted out from under the mapping: start over.
        await deleteBlobs(ctx, existing.storageIds)
        await ctx.db.delete(existing._id)
      }
      sessionId = await ctx.db.insert('sessions', sessionDoc)
    }

    for (const module of args.modules) {
      const source = rewriteStorageUrls(module.source, urlMap)
      await ctx.db.insert('generatedModules', {
        ...module,
        sessionId,
        source,
      })
      if (module.status === 'succeeded') {
        await scheduleSiteCssCompile(ctx, source)
      }
    }
    if (args.preview !== null) {
      await insertPreviewWithIndex(ctx, {
        ...args.preview,
        sessionId,
        html: rewriteStorageUrls(args.preview.html, urlMap),
        generatedSource: rewriteStorageUrls(
          args.preview.generatedSource,
          urlMap,
        ),
        siteSpecJson: rewriteStorageUrls(args.preview.siteSpecJson, urlMap),
      })
    }
    if (args.siteSpec !== null) {
      await ctx.db.insert('siteSpecs', {
        ...args.siteSpec,
        sessionId,
        specJson: rewriteStorageUrls(args.siteSpec.specJson, urlMap),
        spec: rewriteStorageUrls(args.siteSpec.spec, urlMap),
      })
    }
    for (const edit of args.edits) {
      await ctx.db.insert('edits', {
        ...(edit as Omit<Doc<'edits'>, '_id' | '_creationTime' | 'sessionId'>),
        sessionId,
        afterHtml: rewriteStorageUrls(edit.afterHtml, urlMap),
        afterText: rewriteStorageUrls(edit.afterText, urlMap),
      })
    }
    if (args.runCompleted !== null) {
      // Feeds the "Built with Ship Fast · N.Ns" badge on /preview.
      await ctx.db.insert('generationEvents', {
        sessionId,
        eventType: 'run_completed',
        message: 'Generation completed',
        ...args.runCompleted,
      })
    }
    const now = Date.now()
    if (args.thumbnail !== null) {
      await ctx.db.insert('galleryPreviewImages', {
        sessionId,
        storageId: args.thumbnail.storageId,
        cacheVersion: args.thumbnail.cacheVersion,
        contentType: args.thumbnail.contentType,
        size: args.thumbnail.size,
        createdAt: now,
        updatedAt: now,
      })
    }

    const mapping = {
      sourceDeployment: args.sourceDeployment,
      sourceSessionId: args.sourceSessionId,
      targetSessionId: sessionId,
      storageIds: uploadedIds,
      updatedAt: now,
    }
    if (existing !== null && existingSession !== null) {
      await ctx.db.patch(existing._id, mapping)
    } else {
      await ctx.db.insert('showcaseImports', { ...mapping, importedAt: now })
    }

    return {
      targetSessionId: sessionId,
      created: !(existing !== null && existingSession !== null),
      modules: args.modules.length,
    }
  },
})

export const listShowcaseImports = query({
  args: secretArg,
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const rows = await ctx.db.query('showcaseImports').collect()
    return rows.map((row) => ({
      sourceDeployment: row.sourceDeployment,
      sourceSessionId: row.sourceSessionId,
      targetSessionId: row.targetSessionId,
      importedAt: row.importedAt,
      updatedAt: row.updatedAt,
    }))
  },
})

/** Rollback: deletes the imported session, its artifacts, blobs and mapping. */
export const removeShowcaseImport = mutation({
  args: {
    ...secretArg,
    sourceDeployment: v.string(),
    sourceSessionId: v.string(),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const existing = await ctx.db
      .query('showcaseImports')
      .withIndex('by_source', (index) =>
        index
          .eq('sourceDeployment', args.sourceDeployment)
          .eq('sourceSessionId', args.sourceSessionId),
      )
      .unique()
    if (existing === null) return { removed: false }
    const session = await ctx.db.get(existing.targetSessionId)
    if (session !== null) {
      await clearImportedArtifacts(ctx, session._id, existing.storageIds)
      await ctx.db.delete(session._id)
    } else {
      await deleteBlobs(ctx, existing.storageIds)
    }
    await ctx.db.delete(existing._id)
    return { removed: true, targetSessionId: existing.targetSessionId }
  },
})

// ─── helpers ────────────────────────────────────────────────────────────────

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T
}

async function deleteBlobs(
  ctx: Pick<MutationCtx, 'db' | 'storage'>,
  storageIds: Id<'_storage'>[],
) {
  for (const storageId of storageIds) {
    if ((await ctx.db.system.get(storageId)) !== null)
      await ctx.storage.delete(storageId)
  }
}

/**
 * Deletes every artifact row of an IMPORTED session (never call this for a
 * user's session) plus the blobs the import uploaded. Rows other code added
 * later (e.g. a regenerated gallery thumbnail) are removed too, so a refresh
 * starts from a clean slate.
 */
async function clearImportedArtifacts(
  ctx: Pick<MutationCtx, 'db' | 'storage'>,
  sessionId: Id<'sessions'>,
  importedStorageIds: Id<'_storage'>[],
) {
  const [modules, previews, previewIndexRows, siteSpecs, edits, events] =
    await Promise.all([
      ctx.db
        .query('generatedModules')
        .withIndex('by_sessionId_moduleKey', (i) =>
          i.eq('sessionId', sessionId),
        )
        .collect(),
      ctx.db
        .query('previews')
        .withIndex('by_sessionId_version', (i) => i.eq('sessionId', sessionId))
        .collect(),
      ctx.db
        .query('previewIndex')
        .withIndex('by_sessionId_version', (i) => i.eq('sessionId', sessionId))
        .collect(),
      ctx.db
        .query('siteSpecs')
        .withIndex('by_sessionId', (i) => i.eq('sessionId', sessionId))
        .collect(),
      ctx.db
        .query('edits')
        .withIndex('by_sessionId_createdAt', (i) =>
          i.eq('sessionId', sessionId),
        )
        .collect(),
      ctx.db
        .query('generationEvents')
        .withIndex('by_sessionId_createdAt', (i) =>
          i.eq('sessionId', sessionId),
        )
        .collect(),
    ])
  for (const row of [
    ...modules,
    ...previews,
    ...previewIndexRows,
    ...siteSpecs,
    ...edits,
    ...events,
  ]) {
    await ctx.db.delete(row._id)
  }

  const thumbnails = await ctx.db
    .query('galleryPreviewImages')
    .withIndex('by_sessionId', (i) => i.eq('sessionId', sessionId))
    .collect()
  const blobIds = new Set<Id<'_storage'>>(importedStorageIds)
  for (const thumbnail of thumbnails) {
    blobIds.add(thumbnail.storageId)
    await ctx.db.delete(thumbnail._id)
  }
  await deleteBlobs(ctx, [...blobIds])
}
