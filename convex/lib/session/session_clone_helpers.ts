import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { upsertHomeGeneratedModule } from './session_artifact_helpers'
import {
  assertCanMutateSession,
  canReadPrivateSession,
} from './session_access_helpers'
import { scheduleOperationalNotification } from './session_operational_notifications'
import { insertPreviewWithIndex } from './session_preview_index_helpers'

type OperationalNotificationReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]

async function assertSessionExists(
  ctx: Pick<MutationCtx, 'db'> & Pick<MutationCtx, 'auth'>,
  sessionId: Id<'sessions'>,
) {
  const session = await ctx.db.get(sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  return session
}

export type WriteClonePageInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  pathname: string
  title?: string
  // Small docs carry inline html; large verbatim clones (> ~900KB) carry a
  // storageId pointing at a Convex file (no 1 MiB per-document limit).
  html?: string
  storageId?: Id<'_storage'>
  isHome: boolean
  failed: boolean
  order: number
  byteLength: number
  truncated?: boolean
}

// Owned-session guard + upload-url for the large-doc file-storage path. Mirrors
// writeClonePageDoc's ownership check so anonymous owners can upload too.
export async function generateCloneUploadUrl(
  ctx: MutationCtx,
  args: { sessionId: Id<'sessions'>; anonymousOwnerSecret?: string },
) {
  const session = await assertSessionExists(ctx, args.sessionId)
  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)
  return await ctx.storage.generateUploadUrl()
}

export async function writeSessionClonePage(
  ctx: MutationCtx,
  args: WriteClonePageInput,
) {
  const session = await assertSessionExists(ctx, args.sessionId)
  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const now = Date.now()
  const pageFields = {
    pathname: args.pathname,
    title: args.title,
    // html lives in clonePageHtml — keeping it off the clonePages doc keeps
    // list/lookup reads small (docs were ~900KB each with inline markup).
    // Explicitly undefined clears legacy inline html on patch.
    html: undefined,
    storageId: args.storageId,
    isHome: args.isHome,
    failed: args.failed,
    order: args.order,
    byteLength: args.byteLength,
    truncated: args.truncated,
    updatedAt: now,
  }

  const existingPage = await ctx.db
    .query('clonePages')
    .withIndex('by_sessionId_pathname', (index) =>
      index.eq('sessionId', args.sessionId).eq('pathname', args.pathname),
    )
    .first()

  const pageId =
    existingPage === null
      ? await ctx.db.insert('clonePages', {
          sessionId: args.sessionId,
          ...pageFields,
          createdAt: now,
        })
      : (await ctx.db.patch(existingPage._id, pageFields), existingPage._id)

  const existingHtml = await ctx.db
    .query('clonePageHtml')
    .withIndex('by_pageId', (index) => index.eq('pageId', pageId))
    .first()
  if (args.html !== undefined) {
    existingHtml === null
      ? await ctx.db.insert('clonePageHtml', {
          pageId,
          sessionId: args.sessionId,
          pathname: args.pathname,
          html: args.html,
          updatedAt: now,
        })
      : await ctx.db.patch(existingHtml._id, {
          pathname: args.pathname,
          html: args.html,
          updatedAt: now,
        })
  } else if (existingHtml !== null) {
    await ctx.db.delete(existingHtml._id)
  }

  session.cloneMode === true ||
    (await ctx.db.patch(args.sessionId, { cloneMode: true, updatedAt: now }))

  return { sessionId: args.sessionId, pathname: args.pathname }
}

export type ApplyCloneBriefInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  cloneBrief: string
  themeOverride?: unknown
}

export async function applyCloneBriefAndGenerate(
  ctx: MutationCtx,
  args: ApplyCloneBriefInput,
) {
  const session = await assertSessionExists(ctx, args.sessionId)
  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  await ctx.db.patch(args.sessionId, {
    cloneBrief: args.cloneBrief,
    cloneMode: false,
    ...(args.themeOverride !== undefined
      ? { themeOverride: args.themeOverride }
      : {}),
    updatedAt: Date.now(),
  })

  // Generation is now kicked off by the VPS API route — Convex no longer
  // schedules a generation action for clone briefs either.

  return { sessionId: args.sessionId }
}

export type FinalizeClonePreviewInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  sendOperationalNotification: OperationalNotificationReference
}

export async function finalizeSessionClonePreview(
  ctx: MutationCtx,
  args: FinalizeClonePreviewInput,
) {
  const session = await assertSessionExists(ctx, args.sessionId)
  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const homePage =
    (await ctx.db
      .query('clonePages')
      .withIndex('by_sessionId_isHome', (index) =>
        index.eq('sessionId', args.sessionId).eq('isHome', true),
      )
      .first()) ??
    (await ctx.db
      .query('clonePages')
      .withIndex('by_sessionId_order', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('asc')
      .first()) ??
    null

  homePage !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'No clone home page found for session',
      })
    })()

  const now = Date.now()
  // When the home doc lives in file storage, we can't fetch its bytes inside a
  // mutation (no network). Store an empty placeholder for generatedModules/previews
  // and let the client render from the storage url via getCloneHomePreview.
  const homePageHtml =
    homePage.html ??
    (
      await ctx.db
        .query('clonePageHtml')
        .withIndex('by_pageId', (index) => index.eq('pageId', homePage._id))
        .first()
    )?.html ??
    ''
  await upsertHomeGeneratedModule(ctx, args.sessionId, homePageHtml, now)

  const previewVersion = (session.previewVersion ?? 0) + 1

  // A verbatim clone doc carries the full inlined CSS and can approach the
  // ~1 MiB cap on its own. Storing it in `generatedSource` would blow Convex's
  // 1 MiB per-document limit, so the finalize silently fails and the preview
  // never paints. The clone renders from the generated module and from
  // clonePages, so keep `generatedSource` empty for clones.
  await insertPreviewWithIndex(ctx, {
    sessionId: args.sessionId,
    version: previewVersion,
    generatedSource: '',
    source: 'generation',
    createdAt: now,
  })

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'preview_ready',
    message: 'Clone preview ready',
    previewVersion,
    createdAt: now,
  })

  await scheduleOperationalNotification(
    ctx,
    {
      sessionId: args.sessionId,
      eventType: 'run_completed',
      message: 'Clone preview ready',
      provider: 'website-clone',
      cacheHit: false,
    },
    args.sendOperationalNotification,
  )

  await ctx.db.patch(args.sessionId, {
    status: 'preview_ready',
    ready: true,
    previewVersion,
    updatedAt: now,
  })

  return { sessionId: args.sessionId, previewVersion }
}

export async function listSessionClonePages(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
) {
  const session = await ctx.db.get(sessionId)
  if (session === null || !(await canReadPrivateSession(ctx, session))) {
    return []
  }

  const pages = await ctx.db
    .query('clonePages')
    .withIndex('by_sessionId_order', (index) =>
      index.eq('sessionId', sessionId),
    )
    .order('asc')
    .collect()

  // html is intentionally NOT in this payload: markup lives in clonePageHtml /
  // file storage and is fetched per-page via getCloneHomePreview. Returning it
  // here made the nav list read ~900KB per page.
  return pages.map((page) => ({
    pathname: page.pathname,
    title: page.title,
    storageId: page.storageId,
    isHome: page.isHome,
    failed: page.failed,
    byteLength: page.byteLength,
    truncated: page.truncated,
  }))
}

// Resolve the home clone page's renderable content. Returns BOTH a possible
// inline `html` (small docs → iframe srcDoc) and a `url` (large docs in file
// storage → iframe src); the client picks `url` when present, else `html`.
export async function loadClonePagePreview(
  ctx: Pick<QueryCtx, 'db' | 'storage'>,
  lookup: string,
  pathname?: string,
) {
  const sessionId = ctx.db.normalizeId('sessions', lookup)
  const session = sessionId === null ? null : await ctx.db.get(sessionId)
  if (session === null || session.deletedAt !== undefined) return null

  // Private sessions must not be exposed through unauthenticated public
  // preview lookups.
  if (session.isPrivate === true) return null

  const requestedPage =
    pathname === undefined
      ? null
      : await ctx.db
          .query('clonePages')
          .withIndex('by_sessionId_pathname', (index) =>
            index.eq('sessionId', session._id).eq('pathname', pathname),
          )
          .first()
  const homePage =
    requestedPage ??
    (await ctx.db
      .query('clonePages')
      .withIndex('by_sessionId_isHome', (index) =>
        index.eq('sessionId', session._id).eq('isHome', true),
      )
      .first()) ??
    (await ctx.db
      .query('clonePages')
      .withIndex('by_sessionId_order', (index) =>
        index.eq('sessionId', session._id),
      )
      .order('asc')
      .first()) ??
    null

  if (homePage === null) return null

  // Inline html on the doc is the legacy location; new writes put markup in
  // clonePageHtml. Check both so pre-migration pages still render.
  const html =
    homePage.html ??
    (
      await ctx.db
        .query('clonePageHtml')
        .withIndex('by_pageId', (index) => index.eq('pageId', homePage._id))
        .first()
    )?.html ??
    null

  return {
    html,
    url: homePage.storageId
      ? await ctx.storage.getUrl(homePage.storageId)
      : null,
    version: session.previewVersion ?? 0,
  }
}
