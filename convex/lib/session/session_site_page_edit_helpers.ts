import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import { editedPreviewArtifactFields } from '../edited_preview_artifact_fields'
import { hashSource } from '../source_hash'
import { assertCanMutateSession } from './session_access_helpers'
import { insertPreviewWithIndex } from './session_preview_index_helpers'
import { assertAiEditEntitlement } from './session_section_edit_helpers'
import {
  compilePageSource,
  loadSiteNavigationContext,
} from './site_navigation_helpers'
import { scheduleSiteCssCompile } from '../site_css_schedule'

/**
 * Persistence for site edits. A generated site is one `generatedModules` row
 * per page (see packages/ship-fast-engine/src/site-model.ts). A site edit may
 * change several pages; they are written in ONE mutation (Convex mutations are
 * transactions) as ONE new preview version, so the edit lands atomically and
 * undo reverts it as a unit.
 *
 * `home` stays snapshotted on the `previews` row as before. Every other page
 * gets `generatedModuleRevisions` rows so restore/rollback can put it back.
 */

export const HOME_MODULE_KEY = 'home'
export const MAX_SITE_EDIT_PAGES = 24

export type SitePageEditInput = {
  sessionId: Id<'sessions'>
  anonymousOwnerSecret?: string
  expectedPreviewVersion: number
  instruction: string
  /** Short human summary of the edited units, stored on the edit row. */
  targetLabel?: string
  pages: Array<{
    moduleKey: string
    /** `hashSource` of the page source the editor read. */
    baseSourceHash: string
    source: string
  }>
}

type Db = Pick<MutationCtx, 'db'>

const loadModule = (
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  moduleKey: string,
) =>
  ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', sessionId).eq('moduleKey', moduleKey),
    )
    .first()

const hasAnyRevision = async (
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  moduleKey: string,
) =>
  (await ctx.db
    .query('generatedModuleRevisions')
    .withIndex('by_sessionId_moduleKey_previewVersion', (index) =>
      index.eq('sessionId', sessionId).eq('moduleKey', moduleKey),
    )
    .first()) !== null

/**
 * Record a page's source at `previewVersion`; the first time a page is
 * recorded, also record its previous source at `baseVersion` so versions
 * before the first edit restore to the generated page.
 */
export const recordModuleRevision = async (
  ctx: Db,
  args: {
    sessionId: Id<'sessions'>
    moduleKey: string
    baseVersion: number
    previousSource: string
    previewVersion: number
    source: string
    now: number
  },
) => {
  if (!(await hasAnyRevision(ctx, args.sessionId, args.moduleKey))) {
    await ctx.db.insert('generatedModuleRevisions', {
      sessionId: args.sessionId,
      moduleKey: args.moduleKey,
      previewVersion: args.baseVersion,
      source: args.previousSource,
      createdAt: args.now,
    })
  }
  await ctx.db.insert('generatedModuleRevisions', {
    sessionId: args.sessionId,
    moduleKey: args.moduleKey,
    previewVersion: args.previewVersion,
    source: args.source,
    createdAt: args.now,
  })
}

/** A page's source as of `version`: latest revision <= version, else baseline. */
const revisionSourceAt = async (
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  moduleKey: string,
  version: number,
) => {
  const atOrBefore = await ctx.db
    .query('generatedModuleRevisions')
    .withIndex('by_sessionId_moduleKey_previewVersion', (index) =>
      index
        .eq('sessionId', sessionId)
        .eq('moduleKey', moduleKey)
        .lte('previewVersion', version),
    )
    .order('desc')
    .first()
  if (atOrBefore !== null) return atOrBefore.source
  const earliest = await ctx.db
    .query('generatedModuleRevisions')
    .withIndex('by_sessionId_moduleKey_previewVersion', (index) =>
      index.eq('sessionId', sessionId).eq('moduleKey', moduleKey),
    )
    .order('asc')
    .first()
  return earliest?.source
}

/**
 * Put every edited non-home page back to its source at `version`. With
 * `recordAsVersion`, changed pages are also recorded at that new version (a
 * history restore creates a new version that later restores must find).
 */
export const restoreModuleRevisions = async (
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  args: {
    sessionId: Id<'sessions'>
    version: number
    now: number
    recordAsVersion?: number
  },
) => {
  const modules = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .collect()
  const navigation = await loadSiteNavigationContext(
    ctx,
    args.sessionId,
    args.now,
  )
  for (const module of modules) {
    if (module.moduleKey === HOME_MODULE_KEY) continue
    const revision = await revisionSourceAt(
      ctx,
      args.sessionId,
      module.moduleKey,
      args.version,
    )
    if (revision === undefined) continue
    // Restored compiled against today's pages, like the homepage.
    const source = await compilePageSource(ctx, {
      sessionId: args.sessionId,
      moduleKey: module.moduleKey,
      after: revision,
      now: args.now,
      context: navigation,
    })
    if (source === module.source) continue
    await ctx.db.patch(module._id, {
      source,
      status: 'succeeded',
      errorMessage: undefined,
      updatedAt: args.now,
    })
    await scheduleSiteCssCompile(ctx, source)
    if (args.recordAsVersion !== undefined) {
      await ctx.db.insert('generatedModuleRevisions', {
        sessionId: args.sessionId,
        moduleKey: module.moduleKey,
        previewVersion: args.recordAsVersion,
        source,
        createdAt: args.now,
      })
    }
  }
}

/** Drop the revisions written for a preview version that is being rolled back. */
export const deleteModuleRevisionsAtVersion = async (
  ctx: Db,
  sessionId: Id<'sessions'>,
  version: number,
) => {
  const rows = await ctx.db
    .query('generatedModuleRevisions')
    .withIndex('by_sessionId_previewVersion', (index) =>
      index.eq('sessionId', sessionId).eq('previewVersion', version),
    )
    .collect()
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)))
}

const conflict = (message: string) =>
  new ConvexError({ code: 'STALE_EDIT', message })

/**
 * Apply a validated site edit: write every changed page module, one preview
 * version, one edit row. All-or-nothing: any conflict throws before a write.
 */
export async function applySitePageEditsToArtifacts(
  ctx: MutationCtx,
  args: SitePageEditInput,
  now = Date.now(),
) {
  const session = await ctx.db.get(args.sessionId)
  if (session === null) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
  }
  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)
  await assertAiEditEntitlement(ctx, args.sessionId)

  if (args.pages.length === 0 || args.pages.length > MAX_SITE_EDIT_PAGES) {
    throw new ConvexError({
      code: 'INVALID_EDIT',
      message: `A site edit must change between 1 and ${MAX_SITE_EDIT_PAGES} pages.`,
    })
  }
  const keys = new Set(args.pages.map((page) => page.moduleKey))
  if (keys.size !== args.pages.length) {
    throw new ConvexError({
      code: 'INVALID_EDIT',
      message: 'A site edit lists the same page twice.',
    })
  }

  const latestPreview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()
  if (latestPreview === null) {
    throw new ConvexError({
      code: 'PREVIEW_NOT_READY',
      message: 'Preview is not ready',
    })
  }
  if (latestPreview.version !== args.expectedPreviewVersion) {
    throw conflict('Preview changed before this site edit could be saved.')
  }

  const navigation = await loadSiteNavigationContext(ctx, args.sessionId, now)
  // Validate every page before writing any of them.
  const loaded: Array<{
    module: Doc<'generatedModules'>
    source: string
  }> = []
  for (const page of args.pages) {
    const module = await loadModule(ctx, args.sessionId, page.moduleKey)
    if (module === null) {
      throw new ConvexError({
        code: 'PAGE_NOT_FOUND',
        message: `Page "${page.moduleKey}" does not exist; site edits cannot create pages.`,
      })
    }
    if (hashSource(module.source) !== page.baseSourceHash) {
      throw conflict(
        `Page "${page.moduleKey}" changed before this site edit could be saved.`,
      )
    }
    // Every edited page is compiled against the site's pages, so an edit
    // can never persist a link to a page that does not exist.
    loaded.push({
      module,
      source: await compilePageSource(ctx, {
        sessionId: args.sessionId,
        moduleKey: module.moduleKey,
        before: module.source,
        after: page.source,
        now,
        context: navigation,
      }),
    })
  }

  const nextPreviewVersion = latestPreview.version + 1
  const changed = loaded.filter(
    ({ module, source }) => source !== module.source,
  )
  if (changed.length === 0) {
    throw new ConvexError({
      code: 'INVALID_EDIT',
      message: 'The site edit changes no page.',
    })
  }
  let newHomeSource: string | undefined
  for (const { module, source } of changed) {
    if (module.moduleKey === HOME_MODULE_KEY) {
      newHomeSource = source
    } else {
      await recordModuleRevision(ctx, {
        sessionId: args.sessionId,
        moduleKey: module.moduleKey,
        baseVersion: latestPreview.version,
        previousSource: module.source,
        previewVersion: nextPreviewVersion,
        source,
        now,
      })
    }
    await ctx.db.patch(module._id, {
      source,
      status: 'succeeded',
      errorMessage: undefined,
      updatedAt: now,
    })
    await scheduleSiteCssCompile(ctx, source)
  }

  await insertPreviewWithIndex(ctx, {
    sessionId: args.sessionId,
    version: nextPreviewVersion,
    ...editedPreviewArtifactFields(latestPreview, newHomeSource),
    siteSpecJson: latestPreview.siteSpecJson,
    source: 'edit',
    createdAt: now,
  })
  await ctx.db.patch(args.sessionId, {
    previewVersion: nextPreviewVersion,
    updatedAt: now,
  })
  await ctx.db.insert('edits', {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    editType: 'ai_rewrite',
    instruction: args.instruction,
    ...(args.targetLabel ? { targetLabel: args.targetLabel } : {}),
    createdAt: now,
    userId: session.userId,
  })
  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'preview_reload',
    message: 'AI site edit applied',
    previewVersion: nextPreviewVersion,
    createdAt: now,
  })

  return {
    sessionId: args.sessionId,
    previewVersion: nextPreviewVersion,
    saved: true,
    changedModuleKeys: changed.map(({ module }) => module.moduleKey),
  }
}

/** Every page module of a session (sources included). */
export const listSessionPageModules = async (
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
) =>
  (
    await ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', sessionId),
      )
      .collect()
  )
    .filter((module) => module.status === 'succeeded')
    .map((module) => ({
      moduleKey: module.moduleKey,
      source: module.source,
      updatedAt: module.updatedAt,
    }))
