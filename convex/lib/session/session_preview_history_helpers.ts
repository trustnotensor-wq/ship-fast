import { compilePageSource } from './site_navigation_helpers'
import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import {
  upsertHomeGeneratedModule,
  upsertSiteSpec,
} from './session_artifact_helpers'
import { assertCanMutateSession } from './session_access_helpers'
import {
  insertPreviewWithIndex,
  listSessionPreviewHistoryItems,
} from './session_preview_index_helpers'
import {
  deleteModuleRevisionsAtVersion,
  restoreModuleRevisions,
} from './session_site_page_edit_helpers'

export function serializePreviewHistoryItem(preview: Doc<'previews'>) {
  return {
    previewId: preview._id,
    version: preview.version,
    source: preview.source,
    createdAt: preview.createdAt,
  }
}

export async function listSessionPreviewHistory(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
) {
  // Slim previewIndex read + bounded legacy tail — see
  // session_preview_index_helpers for why this no longer take(80)s fat docs.
  return listSessionPreviewHistoryItems(ctx, sessionId, 80)
}

export function serializeSessionEdit(edit: Doc<'edits'>) {
  return {
    editId: edit._id,
    editType: edit.editType,
    targetLabel: edit.targetLabel,
    beforeText: edit.beforeText,
    afterText: edit.afterText,
    afterHtml: edit.afterHtml,
    instruction: edit.instruction,
    occurrenceIndex: edit.occurrenceIndex,
    previewVersion: edit.previewVersion,
    createdAt: edit.createdAt,
    userId: edit.userId,
    ...(edit.locale === undefined ? {} : { locale: edit.locale }),
  }
}

export async function listSessionEdits(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
) {
  const edits = await ctx.db
    .query('edits')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', sessionId),
    )
    .order('desc')
    .take(80)

  return edits.map(serializeSessionEdit)
}

export async function restorePreviewHistoryVersion(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  args: {
    sessionId: Id<'sessions'>
    session: Doc<'sessions'>
    preview: Doc<'previews'>
    restoredVersion: number
    now: number
  },
) {
  const nextPreviewVersion =
    (args.session.previewVersion ?? args.preview.version) + 1

  // An old version can predate pages that exist now or link pages that
  // never did: it is restored compiled against today's pages.
  const compileRestored = async (source: string | undefined) =>
    source === undefined
      ? undefined
      : await compilePageSource(ctx, {
          sessionId: args.sessionId,
          moduleKey: 'home',
          after: source,
          now: args.now,
        })
  const restoredHtml = await compileRestored(args.preview.html)
  const restoredGeneratedSource = await compileRestored(
    args.preview.generatedSource,
  )
  const restoredSource = restoredHtml ?? restoredGeneratedSource
  if (restoredSource !== undefined) {
    await upsertHomeGeneratedModule(
      ctx,
      args.sessionId,
      restoredSource,
      args.now,
    )
  }

  if (args.preview.siteSpecJson !== undefined) {
    await upsertSiteSpec(
      ctx,
      args.sessionId,
      args.preview.siteSpecJson,
      args.now,
    )
  }
  // Pages other than home live in their own modules; put them back too.
  await restoreModuleRevisions(ctx, {
    sessionId: args.sessionId,
    version: args.restoredVersion,
    now: args.now,
    recordAsVersion: nextPreviewVersion,
  })

  await insertPreviewWithIndex(ctx, {
    sessionId: args.sessionId,
    version: nextPreviewVersion,
    html: restoredHtml,
    generatedSource: restoredGeneratedSource,
    compositionSpecJson: args.preview.compositionSpecJson,
    siteSpecJson: args.preview.siteSpecJson,
    source: 'history_restore',
    createdAt: args.now,
  })

  await ctx.db.patch(args.sessionId, {
    previewVersion: nextPreviewVersion,
    updatedAt: args.now,
  })

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'preview_reload',
    message: `Restored preview version ${args.restoredVersion}`,
    previewVersion: nextPreviewVersion,
    createdAt: args.now,
  })

  return {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    saved: true,
  }
}

export async function restoreOwnedPreviewVersion(
  ctx: MutationCtx,
  args: {
    sessionId: Id<'sessions'>
    anonymousOwnerSecret?: string
    expectedCurrentVersion?: number
    version: number
  },
) {
  const session = await ctx.db.get(args.sessionId)
  const now = Date.now()

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const expectedCurrentVersion = args.expectedCurrentVersion
  if (
    expectedCurrentVersion !== undefined &&
    session.previewVersion !== expectedCurrentVersion
  ) {
    throw new ConvexError({
      code: 'STALE_EDIT',
      message: 'Preview changed before the failed edit could be rolled back.',
    })
  }

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId).eq('version', args.version),
    )
    .first()

  preview !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Preview version not found',
      })
    })()

  if (expectedCurrentVersion !== undefined) {
    const failedPreview = await ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index
          .eq('sessionId', args.sessionId)
          .eq('version', expectedCurrentVersion),
      )
      .first()
    if (failedPreview === null) {
      throw new ConvexError({
        code: 'STALE_EDIT',
        message: 'Failed preview revision is no longer current.',
      })
    }

    const storedSource = preview.html ?? preview.generatedSource
    if (storedSource !== undefined) {
      const restoredSource = await compilePageSource(ctx, {
        sessionId: args.sessionId,
        moduleKey: 'home',
        after: storedSource,
        now,
      })
      await upsertHomeGeneratedModule(ctx, args.sessionId, restoredSource, now)
    }
    if (preview.siteSpecJson !== undefined) {
      await upsertSiteSpec(ctx, args.sessionId, preview.siteSpecJson, now)
    }
    await restoreModuleRevisions(ctx, {
      sessionId: args.sessionId,
      version: args.version,
      now,
    })
    await deleteModuleRevisionsAtVersion(
      ctx,
      args.sessionId,
      expectedCurrentVersion,
    )

    const recentEdits = await ctx.db
      .query('edits')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('desc')
      .take(20)
    const recentEvents = await ctx.db
      .query('generationEvents')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('desc')
      .take(20)
    await Promise.all([
      ...recentEdits
        .filter((edit) => edit.previewVersion === expectedCurrentVersion)
        .map((edit) => ctx.db.delete(edit._id)),
      ...recentEvents
        .filter((event) => event.previewVersion === expectedCurrentVersion)
        .map((event) => ctx.db.delete(event._id)),
    ])
    await ctx.db.delete(failedPreview._id)
    await ctx.db.patch(args.sessionId, {
      previewVersion: args.version,
      updatedAt: now,
    })
    return {
      sessionId: args.sessionId,
      previewVersion: args.version,
      saved: true,
    }
  }

  return restorePreviewHistoryVersion(ctx, {
    sessionId: args.sessionId,
    session,
    preview,
    restoredVersion: args.version,
    now,
  })
}
