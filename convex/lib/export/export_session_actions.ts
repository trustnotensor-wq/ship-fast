import { ConvexError } from 'convex/values'

import type { Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'
import {
  assertCanMutateSession,
  assertCanReadOwnedSession,
  getUserId,
  getUserEmail,
  getUserName,
  isUserAdmin,
} from '../session/session_access_helpers'
import { applyEditsToSource } from '../edit_helpers'
import { loadCachedTranslationsForSource } from '../session/session_translation_cache_helpers'
import { isUnsafePublicPreviewHtml } from '../preview_html_safety'
import { areExportPaywallsDisabled } from './export_paywall.ts'
import {
  exportArtifactPath,
  exportDownloadUrl,
  exportTargetFileCount,
} from './export_paths.ts'
import {
  isHtmlDocumentSource,
  resolveExportGeneratedSource,
} from './export_source.ts'
import {
  loadLocaleScopedExportArtifactRecord,
  normalizeExportLocale,
  toArtifactPayload,
  toExportPayload,
} from './export_artifact_records.ts'
import {
  checkExportEntitlementReadOnly,
  getExportEntitlement,
} from './export_entitlement.ts'
import { queueSessionExportArtifactBuild } from './export_artifact_build.ts'
import {
  loadExportSubpages,
  loadSiteTranslations,
} from './export_site_pages.ts'
import {
  exportTargets,
  type CreateSessionExportInput,
  type EnsureExportArtifactBuildInput,
  type ExportArtifactBuildInput,
  type ExportEntitlement,
  type OwnedExportDownloadInput,
  type OwnedExportForGitHubPushInput,
  type RecordGitHubExportRepositoryInput,
} from './export_types.ts'

function readAppliedIsDark(session: { themeMode?: string }): boolean {
  return session.themeMode !== 'light'
}

export async function loadSessionExportTargets(
  ctx: QueryCtx,
  sessionId: Id<'sessions'>,
) {
  const session = await ctx.db.get(sessionId)
  const previewReady = session?.status === 'preview_ready'
  const currentPreviewVersion = session?.previewVersion
  const currentLocale = normalizeExportLocale(session?.preferredLanguage)
  const isAdmin = await isUserAdmin(ctx)
  const paywallBypassed = areExportPaywallsDisabled() || isAdmin
  // Live, read-only entitlement verdict (does NOT consume credits). The
  // stored export record's `requiresPayment` flag only flips true AFTER a
  // paywalled create-export attempt, so reading it directly would hide the
  // crown from non-subscribers who haven't clicked yet. Evaluating the
  // entitlement live — the same call Lakebed deploy uses — makes the crown
  // appear upfront across every target, matching the siderail's other
  // premium indicators.
  const liveEntitlement = paywallBypassed
    ? null
    : await checkExportEntitlementReadOnly(
        ctx,
        session?.userId ?? undefined,
        isAdmin,
      )
  const liveRequiresPayment = liveEntitlement?.requiresPayment ?? false

  const targets = await Promise.all(
    exportTargets.map(async (target) => {
      const [record, artifact] = await Promise.all([
        ctx.db
          .query('exports')
          .withIndex('by_sessionId_target', (index) =>
            index.eq('sessionId', sessionId).eq('target', target),
          )
          .first(),
        currentPreviewVersion === undefined
          ? Promise.resolve(null)
          : loadLocaleScopedExportArtifactRecord(
              ctx,
              sessionId,
              target,
              currentPreviewVersion,
              currentLocale,
            ),
      ])
      const isStale =
        record?.previewVersion !== undefined &&
        currentPreviewVersion !== undefined &&
        record.previewVersion !== currentPreviewVersion
      const ready = (record?.status === 'ready' || paywallBypassed) && !isStale
      const artifactPayload = toArtifactPayload(artifact)

      return {
        target,
        label:
          target === 'html'
            ? 'HTML'
            : target === 'react'
              ? 'React'
              : target === 'next'
                ? 'Next.js'
                : 'Lakebed',
        ready,
        status: isStale
          ? 'stale'
          : paywallBypassed && record?.status === 'payment_required'
            ? 'ready'
            : (record?.status ?? (previewReady ? 'available' : 'not_ready')),
        requiresPayment: paywallBypassed
          ? false
          : record?.status === 'ready' && !isStale
            ? false
            : (record?.requiresPayment ?? liveRequiresPayment),
        fileCount: record?.fileCount ?? artifactPayload?.fileCount ?? null,
        previewVersion: record?.previewVersion ?? null,
        currentPreviewVersion: currentPreviewVersion ?? null,
        downloadUrl:
          ready && artifactPayload?.status === 'ready'
            ? (record?.downloadUrl ?? exportDownloadUrl(sessionId, target))
            : null,
        githubUrl: record?.githubUrl ?? record?.url ?? null,
        githubRepoUrl: record?.githubUrl ?? record?.url ?? null,
        deployedUrl: record?.deployedUrl ?? null,
        artifact: artifactPayload,
        artifactReady: artifactPayload?.status === 'ready',
        artifactStatus:
          artifactPayload?.status ?? (previewReady ? 'queued' : 'not_ready'),
        artifactError: artifactPayload?.errorMessage,
        artifactProgressStage: artifactPayload?.progressStage,
        artifactProgressPercent: artifactPayload?.progressPercent,
        artifactProgressStartedAt: artifactPayload?.progressStartedAt,
        artifactProgressUpdatedAt: artifactPayload?.progressUpdatedAt,
        artifactProgressSampleCount: artifactPayload?.progressSampleCount,
      }
    }),
  )

  return {
    sessionId,
    previewReady,
    isPrivate: session?.isPrivate ?? null,
    targets,
  }
}

export async function createSessionExport(
  ctx: MutationCtx,
  args: CreateSessionExportInput,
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

  session.status === 'preview_ready' ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  const isAdmin = await isUserAdmin(ctx)
  const userInfo =
    session.userId !== undefined
      ? {
          userName: await getUserName(ctx),
          userEmail: await getUserEmail(ctx),
        }
      : undefined

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()

  preview !== null ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  // Exports render from generated source (homeModule.source or
  // preview.generatedSource) or raw HTML (preview.html).
  // A stale/empty preview without either cannot be exported.
  const hasGeneratedSource = (preview.generatedSource ?? '').trim().length > 0
  const hasHtmlSource = (preview.html ?? '').trim().length > 0
  if (!hasGeneratedSource && !hasHtmlSource) {
    throw new ConvexError({
      code: 'PREVIEW_NOT_READY',
      message: 'Preview is not ready to export',
    })
  }

  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
    )
    .first()

  // HTML-first previews may not have a separate generated module source.
  if (!hasHtmlSource) {
    homeModule?.source.trim().length ||
      (() => {
        throw new ConvexError({
          code: 'ARTIFACT_NOT_READY',
          message: 'generated source is not ready to export',
        })
      })()
  }

  const existingExport = await ctx.db
    .query('exports')
    .withIndex('by_sessionId_target', (index) =>
      index.eq('sessionId', args.sessionId).eq('target', args.target),
    )
    .first()

  const pageCount = 1 + (await loadExportSubpages(ctx, args.sessionId)).length
  const fileCount = exportTargetFileCount(args.target, pageCount)
  const downloadUrl = exportDownloadUrl(args.sessionId, args.target)
  const alreadyReadyForCurrentPreview =
    existingExport?.status === 'ready' &&
    existingExport.requiresPayment === false &&
    existingExport.previewVersion === preview.version
  const existingExportStatus = 'ready'
  const existingExportRequiresPayment = false
  const existingExportEntitlement = 'existing'
  const entitlement: ExportEntitlement = alreadyReadyForCurrentPreview
    ? {
        status: existingExportStatus,
        requiresPayment: existingExportRequiresPayment,
        entitlement: existingExportEntitlement,
      }
    : await getExportEntitlement(
        ctx,
        session.userId,
        args.sessionId,
        isAdmin,
        userInfo,
      )

  const exportId =
    existingExport !== null
      ? existingExport._id
      : await ctx.db.insert('exports', {
          sessionId: args.sessionId,
          target: args.target,
          status: entitlement.status,
          artifactPath: exportArtifactPath(
            args.target,
            preview.version,
            pageCount,
          ),
          previewVersion: preview.version,
          downloadUrl: entitlement.status === 'ready' ? downloadUrl : undefined,
          fileCount,
          requiresPayment: entitlement.requiresPayment,
          errorMessage:
            entitlement.status === 'payment_required'
              ? entitlement.message
              : undefined,
          createdAt: now,
          updatedAt: now,
        })

  if (existingExport !== null) {
    await ctx.db.patch(exportId, {
      status: entitlement.status,
      artifactPath: exportArtifactPath(args.target, preview.version, pageCount),
      previewVersion: preview.version,
      downloadUrl: entitlement.status === 'ready' ? downloadUrl : undefined,
      fileCount,
      requiresPayment: entitlement.requiresPayment,
      errorMessage:
        entitlement.status === 'payment_required'
          ? entitlement.message
          : undefined,
      updatedAt: now,
    })
  }

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType:
      entitlement.status === 'ready'
        ? 'export_ready'
        : 'export_payment_required',
    message:
      entitlement.status === 'ready'
        ? `Export ready for ${args.target}`
        : entitlement.message,
    previewVersion: preview.version,
    createdAt: now,
  })

  return {
    exportId,
    target: args.target,
    status: entitlement.status,
    previewVersion: preview.version,
    downloadUrl: entitlement.status === 'ready' ? downloadUrl : undefined,
    fileCount,
    requiresPayment: entitlement.requiresPayment,
    entitlement: entitlement.entitlement,
    remainingCredits:
      entitlement.status === 'ready' && entitlement.entitlement === 'credits'
        ? entitlement.remainingCredits
        : undefined,
  }
}

export async function recordGitHubExportRepository(
  ctx: MutationCtx,
  args: RecordGitHubExportRepositoryInput,
) {
  const session = await ctx.db.get(args.sessionId)
  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  await assertCanMutateSession(ctx, session, args.anonymousOwnerSecret)

  const exportRecord = await ctx.db
    .query('exports')
    .withIndex('by_sessionId_target', (index) =>
      index.eq('sessionId', args.sessionId).eq('target', args.target),
    )
    .first()

  exportRecord !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Export not found',
      })
    })()

  const now = Date.now()
  await ctx.db.patch(exportRecord._id, {
    githubUrl: args.repoUrl,
    url: args.repoUrl,
    updatedAt: now,
  })

  return {
    target: args.target,
    githubUrl: args.repoUrl,
    updatedAt: now,
  }
}

export async function ensureExportArtifactBuild(
  ctx: MutationCtx,
  args: EnsureExportArtifactBuildInput,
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

  session.status === 'preview_ready' ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()

  preview !== null ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  // Exports render from generated source (homeModule.source or
  // preview.generatedSource) or raw HTML (preview.html).
  // A stale/empty preview without either cannot be exported.
  const hasGeneratedSource = (preview.generatedSource ?? '').trim().length > 0
  const hasHtmlSource = (preview.html ?? '').trim().length > 0
  if (!hasGeneratedSource && !hasHtmlSource) {
    throw new ConvexError({
      code: 'PREVIEW_NOT_READY',
      message: 'Preview is not ready to export',
    })
  }

  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
    )
    .first()

  // HTML-first previews may not have a separate generated module source.
  if (!hasHtmlSource) {
    homeModule?.source.trim().length ||
      (() => {
        throw new ConvexError({
          code: 'ARTIFACT_NOT_READY',
          message: 'generated source is not ready to export',
        })
      })()
  }

  return await queueSessionExportArtifactBuild(ctx, {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: preview.version,
    isPrivate: session.isPrivate === true,
    now,
    buildExportArtifact: args.buildExportArtifact,
    force: false,
    generatorRevision: args.generatorRevision,
    locale: normalizeExportLocale(session.preferredLanguage),
  })
}

export async function prepareExportArtifactBuild(
  ctx: QueryCtx,
  args: ExportArtifactBuildInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  session.status === 'preview_ready' ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  const locale = normalizeExportLocale(session.preferredLanguage)
  if (
    args.locale !== undefined &&
    normalizeExportLocale(args.locale) !== locale
  ) {
    return null
  }

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()

  if (preview === null) {
    throw new ConvexError({
      code: 'PREVIEW_NOT_READY',
      message: 'Preview is not ready to export',
    })
  }

  if (preview.version !== args.previewVersion) return null

  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
    )
    .first()

  const siteSpec = await ctx.db
    .query('siteSpecs')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', args.sessionId))
    .first()

  const latestCompletion = await ctx.db
    .query('generationEvents')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .filter((query) => query.eq(query.field('eventType'), 'run_completed'))
    .order('desc')
    .first()

  const edits = await ctx.db
    .query('edits')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .collect()

  const canonicalSource = resolveExportGeneratedSource(
    preview,
    homeModule,
    siteSpec,
  )

  // Only the module source gates the build — artifacts render from source,
  // so a stale handoff/error preview (e.g. stored by a skewed deploy) must
  // not permanently block re-export of an otherwise healthy session.
  if (isUnsafePublicPreviewHtml(canonicalSource)) {
    throw new ConvexError({
      code: 'ARTIFACT_NOT_READY',
      message: 'generated source is not ready to export',
    })
  }

  // Return raw source + html + edits + translations — the server-side
  // prepareSessionRender function bakes them in. This avoids duplicating
  // transformation logic across Convex and the server runtime.
  const hasSource = canonicalSource.trim().length > 0
  if (!hasSource) {
    throw new ConvexError({
      code: 'ARTIFACT_NOT_READY',
      message: 'generated source is not ready to export',
    })
  }

  const siteSpecJson =
    preview.siteSpecJson ?? siteSpec?.specJson ?? siteSpec?.spec
  const themeName = session.themeOverride ?? undefined
  const isDark = readAppliedIsDark(session)
  const html = isHtmlDocumentSource(canonicalSource) ? canonicalSource : ''
  // Load translations for the EDITED source — translation cache keys are
  // edited text, not raw text. Edits are applied here ONLY to determine
  // which translations to load; the final source is prepared server-side
  // by prepareSessionRender (which applies edits → translations in order).
  const editedSourceForTranslations = applyEditsToSource(
    canonicalSource,
    edits,
    locale,
  )
  // Every other page of a multi-page site ships too. Edits target home only
  // (they carry no page key); translations cover every page.
  const pages = await loadExportSubpages(ctx, args.sessionId)
  const translations = await loadSiteTranslations(
    ctx,
    session.preferredLanguage,
    editedSourceForTranslations,
    pages,
    args.sessionId,
  )
  const prepared = {
    sessionId: args.sessionId,
    prompt: session.prompt,
    target: args.target,
    previewVersion: preview.version,
    source: canonicalSource,
    html,
    pages,
    edits,
    translations,
    ...(siteSpecJson === undefined ? {} : { siteSpecJson }),
    ...(preview.compositionSpecJson === undefined
      ? {}
      : { compositionSpecJson: preview.compositionSpecJson }),
    ...(themeName === undefined ? {} : { themeName }),
    isDark,
    locale,
    selectedBrandLogo: session.selectedBrandLogo ?? null,
    isPrivate: session.isPrivate === true,
    // Branding is locked to the entitlement at creation. A paid project stays
    // unbranded after its subscription expires; a free project keeps the
    // promotion badge after its owner later upgrades.
    includeBadge: session.isPrivate !== true,
    ...(latestCompletion?.elapsedMs === undefined
      ? {}
      : { buildDurationMs: latestCompletion.elapsedMs }),
  }

  return prepared
}

export async function loadOwnedExportBuildInput(
  ctx: QueryCtx,
  args: OwnedExportDownloadInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  const isAdmin = await isUserAdmin(ctx)
  if (!areExportPaywallsDisabled() && !isAdmin) {
    await assertCanReadOwnedSession(ctx, session, args.anonymousOwnerSecret)
  }

  const latestPreview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()

  latestPreview !== null ||
    (() => {
      throw new ConvexError({
        code: 'PREVIEW_NOT_READY',
        message: 'Preview is not ready to export',
      })
    })()

  return await prepareExportArtifactBuild(ctx, {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: latestPreview.version,
  })
}

export async function loadOwnedExportArtifactDownload(
  ctx: QueryCtx,
  args: OwnedExportDownloadInput,
) {
  const session = await ctx.db.get(args.sessionId)

  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  const isAdmin = await isUserAdmin(ctx)
  if (!areExportPaywallsDisabled() && !isAdmin) {
    await assertCanReadOwnedSession(ctx, session, args.anonymousOwnerSecret)
  }

  const exportRecord = await ctx.db
    .query('exports')
    .withIndex('by_sessionId_target', (index) =>
      index.eq('sessionId', args.sessionId).eq('target', args.target),
    )
    .first()

  if (exportRecord === null) return null

  const exportPayload = toExportPayload(exportRecord, isAdmin)
  const latestPreview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()
  const latestPreviewVersion = latestPreview?.version

  const locale = normalizeExportLocale(session.preferredLanguage)
  const artifact =
    latestPreviewVersion === undefined
      ? null
      : await loadLocaleScopedExportArtifactRecord(
          ctx,
          args.sessionId,
          args.target,
          latestPreviewVersion,
          locale,
        )
  const artifactPayload = toArtifactPayload(artifact)
  const storageUrl =
    artifact?.status === 'ready' && artifact.storageId !== undefined
      ? await ctx.storage.getUrl(artifact.storageId)
      : null
  const filesUrl =
    artifact?.status === 'ready' && artifact.filesStorageId !== undefined
      ? await ctx.storage.getUrl(artifact.filesStorageId)
      : null

  return {
    export: exportPayload,
    artifact: artifactPayload,
    storageUrl,
    filesUrl,
    latestPreviewVersion,
  }
}

export async function loadOwnedExportForGitHubPush(
  ctx: QueryCtx,
  args: OwnedExportForGitHubPushInput,
) {
  const userId = await getUserId(ctx)

  userId !== undefined ||
    (() => {
      throw new ConvexError({
        code: 'AUTH_REQUIRED',
        message: 'Sign in before pushing to GitHub.',
      })
    })()

  const session = await ctx.db.get(args.sessionId)
  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  const isAdmin = await isUserAdmin(ctx)
  if (!areExportPaywallsDisabled() && !isAdmin) {
    await assertCanReadOwnedSession(ctx, session, args.anonymousOwnerSecret)
  }

  const exportRecord = await ctx.db
    .query('exports')
    .withIndex('by_sessionId_target', (index) =>
      index.eq('sessionId', args.sessionId).eq('target', args.target),
    )
    .first()

  exportRecord !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Generate this export before pushing it to GitHub.',
      })
    })()

  const exportPayload = toExportPayload(exportRecord, isAdmin)

  exportPayload.status === 'ready' ||
    (() => {
      throw new ConvexError({
        code:
          exportRecord.status === 'payment_required'
            ? 'PAYMENT_REQUIRED'
            : 'NOT_READY',
        message:
          exportRecord.status === 'payment_required'
            ? (exportRecord.errorMessage ??
              'Subscribe to Pro or purchase download credits before pushing to GitHub.')
            : 'Export is not ready for GitHub push.',
      })
    })()

  exportPayload.requiresPayment !== true ||
    (() => {
      throw new ConvexError({
        code: 'PAYMENT_REQUIRED',
        message:
          exportRecord.errorMessage ??
          'Subscribe to Pro or purchase download credits before pushing to GitHub.',
      })
    })()

  const preview = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .order('desc')
    .first()

  preview !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Preview not found',
      })
    })()

  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('moduleKey', 'home'),
    )
    .first()
  const siteSpec = await ctx.db
    .query('siteSpecs')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', args.sessionId))
    .first()
  const edits = await ctx.db
    .query('edits')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', args.sessionId),
    )
    .collect()
  const locale = normalizeExportLocale(session.preferredLanguage)
  // Return raw source + edits + translations — the server-side
  // prepareSessionRender function bakes them in.
  const rawSource = resolveExportGeneratedSource(preview, homeModule, siteSpec)
  // Load translations for the EDITED source — translation cache keys are
  // edited text, not raw text. Edits are applied here ONLY to determine
  // which translations to load.
  const editedSourceForTranslations = applyEditsToSource(
    rawSource,
    edits,
    locale,
  )
  const translations = await loadCachedTranslationsForSource(
    ctx,
    session.preferredLanguage,
    editedSourceForTranslations,
    args.sessionId,
  )
  // Only the module source gates the build — artifacts render from source,
  // so a stale handoff/error preview (e.g. stored by a skewed deploy) must
  // not permanently block re-export of an otherwise healthy session.
  if (isUnsafePublicPreviewHtml(rawSource)) {
    throw new ConvexError({
      code: 'ARTIFACT_NOT_READY',
      message: 'generated source is not ready to export',
    })
  }
  const themeName = session.themeOverride ?? undefined
  const isDark = readAppliedIsDark(session)
  const html = isHtmlDocumentSource(rawSource) ? rawSource : ''

  const exportPreviewVersion = exportRecord.previewVersion
  if (
    exportPreviewVersion !== undefined &&
    exportPreviewVersion !== preview.version
  ) {
    throw new ConvexError({
      code: 'EXPORT_STALE',
      message: 'Regenerate this export before pushing it to GitHub.',
    })
  }

  const artifact = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    preview.version,
    locale,
  )
  const filesUrl =
    artifact?.status === 'ready' && artifact.filesStorageId !== undefined
      ? await ctx.storage.getUrl(artifact.filesStorageId)
      : null

  return {
    sessionId: args.sessionId,
    prompt: session.prompt,
    target: exportPayload.target,
    previewVersion: preview.version,
    html,
    source: rawSource,
    edits,
    translations,
    siteSpecJson: preview.siteSpecJson ?? siteSpec?.specJson ?? siteSpec?.spec,
    previewHtml: html,
    ...(themeName === undefined ? {} : { themeName }),
    isDark,
    locale,
    selectedBrandLogo: session.selectedBrandLogo ?? null,
    // Do not infer branding from the current export-payment record. Credit
    // purchases and subscription changes happen after generation; visibility
    // is the durable paid/free entitlement captured at session creation.
    includeBadge: session.isPrivate !== true,
    artifact: toArtifactPayload(artifact),
    filesUrl,
  }
}
