import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { editedPreviewArtifactFields } from '../edited_preview_artifact_fields'
import {
  createSessionEdit,
  type CreateSessionEditInput,
} from './session_edit_mutation_helpers'
import {
  applySectionEditToArtifacts,
  type ApplySectionEditInput,
} from './session_section_edit_helpers'

type InlineEditBatchCommand =
  | { kind: 'createEdit'; args: CreateSessionEditInput }
  | { kind: 'applySectionEdit'; args: ApplySectionEditInput }

export type InlineEditBatchInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  expectedPreviewVersion: number
  validatedGeneratedSource: string
  commands: InlineEditBatchCommand[]
}

export const applyInlineEditBatchToArtifacts = async (
  ctx: MutationCtx,
  args: InlineEditBatchInput,
  now = Date.now(),
) => {
  if (args.commands.length === 0 || args.commands.length > 10) {
    throw new ConvexError({
      code: 'INVALID_EDIT_BATCH',
      message: 'An edit batch must contain between one and ten commands.',
    })
  }

  const basePreview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()
  const originalPreview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('asc')
    .first()
  if (
    basePreview === null ||
    basePreview.version !== args.expectedPreviewVersion
  ) {
    throw new ConvexError({
      code: 'STALE_EDIT',
      message: 'Preview changed before this validated edit could be saved.',
    })
  }
  for (const [index, command] of args.commands.entries()) {
    const commandNow = now + index
    if (command.kind === 'createEdit') {
      await createSessionEdit(
        ctx,
        {
          ...command.args,
          sessionId: args.sessionId,
          anonymousOwnerSecret: args.anonymousOwnerSecret,
          sourceOnly: true,
        },
        commandNow,
      )
    } else {
      await applySectionEditToArtifacts(
        ctx,
        {
          ...command.args,
          sessionId: args.sessionId,
          anonymousOwnerSecret: args.anonymousOwnerSecret,
          expectedPreviewVersion: undefined,
        },
        commandNow,
      )
    }
  }

  const createdPreviews = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index
        .eq('sessionId', args.sessionId)
        .gt('version', args.expectedPreviewVersion),
    )
    .order('desc')
    .take(10)
  const publishedPreview = createdPreviews[0]
  if (publishedPreview === undefined) {
    throw new ConvexError({
      code: 'EDIT_NOT_APPLIED',
      message: 'No preview revision was produced by the edit batch.',
    })
  }

  const nextPreviewVersion = args.expectedPreviewVersion + 1
  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
    )
    .first()
  const authoritativeSource =
    homeModule?.source ??
    publishedPreview.html ??
    publishedPreview.generatedSource
  if (
    authoritativeSource === undefined ||
    authoritativeSource !== args.validatedGeneratedSource
  ) {
    throw new ConvexError({
      code: 'VALIDATED_SOURCE_MISMATCH',
      message:
        'Persisted command effects did not match the validated generated candidate.',
    })
  }

  for (const preview of createdPreviews.slice(1)) {
    await ctx.db.delete(preview._id)
  }
  const inheritedSource =
    publishedPreview.html ?? basePreview.html ?? originalPreview?.html
  await ctx.db.patch(publishedPreview._id, {
    version: nextPreviewVersion,
    ...editedPreviewArtifactFields(
      {
        ...publishedPreview,
        html: inheritedSource,
        compositionSpecJson:
          publishedPreview.compositionSpecJson ??
          basePreview.compositionSpecJson ??
          originalPreview?.compositionSpecJson,
      },
      authoritativeSource,
    ),
  })

  const recentEdits = await ctx.db
    .query('edits')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .take(20)
  await Promise.all(
    recentEdits
      .filter(
        (edit) =>
          edit.previewVersion > args.expectedPreviewVersion &&
          edit.previewVersion <=
            args.expectedPreviewVersion + args.commands.length,
      )
      .map((edit) =>
        ctx.db.patch(edit._id, { previewVersion: nextPreviewVersion }),
      ),
  )

  const recentEvents = await ctx.db
    .query('generationEvents')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .take(20)
  const previewEvents = recentEvents.filter(
    (event) =>
      event.eventType === 'preview_reload' &&
      event.previewVersion !== undefined &&
      event.previewVersion > args.expectedPreviewVersion &&
      event.previewVersion <=
        args.expectedPreviewVersion + args.commands.length,
  )
  for (const event of previewEvents.slice(1)) {
    await ctx.db.delete(event._id)
  }
  if (previewEvents[0] !== undefined) {
    await ctx.db.patch(previewEvents[0]._id, {
      previewVersion: nextPreviewVersion,
    })
  }

  await ctx.db.patch(args.sessionId, {
    previewVersion: nextPreviewVersion,
    updatedAt: now + args.commands.length,
  })

  return {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    saved: true,
  }
}
