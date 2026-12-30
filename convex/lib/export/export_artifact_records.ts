import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { areExportPaywallsDisabled } from './export_paywall.ts'
import {
  exportArtifactBuildStallMs,
  stalledExportArtifactMessage,
  type ExportTarget,
} from './export_types.ts'

export function toExportPayload(exportRecord: Doc<'exports'>, isAdmin = false) {
  const paymentBypassed =
    (areExportPaywallsDisabled() || isAdmin) &&
    (exportRecord.status === 'payment_required' ||
      exportRecord.requiresPayment === true)

  return {
    exportId: exportRecord._id,
    target: exportRecord.target,
    status: paymentBypassed ? 'ready' : exportRecord.status,
    fileCount: exportRecord.fileCount,
    previewVersion: exportRecord.previewVersion,
    requiresPayment: paymentBypassed ? false : exportRecord.requiresPayment,
    errorMessage: paymentBypassed ? undefined : exportRecord.errorMessage,
    createdAt: exportRecord.createdAt,
    updatedAt: exportRecord.updatedAt,
  }
}

export async function loadExportRecord(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  target: ExportTarget,
  isAdmin = false,
) {
  const exportRecord = await ctx.db
    .query('exports')
    .withIndex('by_sessionId_target', (index) =>
      index.eq('sessionId', sessionId).eq('target', target),
    )
    .first()

  return exportRecord === null ? null : toExportPayload(exportRecord, isAdmin)
}

export function isStalledExportArtifact(artifact: Doc<'exportArtifacts'>) {
  return (
    artifact.status === 'building' &&
    Date.now() - artifact.updatedAt > exportArtifactBuildStallMs
  )
}

export function toArtifactPayload(artifact: Doc<'exportArtifacts'> | null) {
  if (artifact === null) return null
  const stalled = isStalledExportArtifact(artifact)
  return {
    artifactId: artifact._id,
    target: artifact.target,
    status: stalled ? 'failed' : artifact.status,
    previewVersion: artifact.previewVersion,
    filename: artifact.filename,
    contentType: artifact.contentType,
    fileCount: artifact.fileCount,
    byteLength: artifact.byteLength,
    hash: artifact.hash,
    generatorRevision: artifact.generatorRevision,
    errorMessage: stalled
      ? stalledExportArtifactMessage
      : artifact.errorMessage,
    progressStage: artifact.progressStage,
    progressPercent: artifact.progressPercent,
    progressStartedAt: artifact.progressStartedAt,
    progressUpdatedAt: artifact.progressUpdatedAt,
    progressSampleCount: artifact.progressSampleCount,
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt,
  }
}

export async function loadExportArtifactRecord(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  target: ExportTarget,
  previewVersion?: number,
) {
  const query =
    previewVersion === undefined
      ? ctx.db
          .query('exportArtifacts')
          .withIndex('by_sessionId_target', (index) =>
            index.eq('sessionId', sessionId).eq('target', target),
          )
      : ctx.db
          .query('exportArtifacts')
          .withIndex('by_sessionId_target_previewVersion', (index) =>
            index
              .eq('sessionId', sessionId)
              .eq('target', target)
              .eq('previewVersion', previewVersion),
          )

  return previewVersion === undefined
    ? await query.order('desc').first()
    : await query.first()
}

export function normalizeExportLocale(locale: string | undefined): string {
  return locale?.trim().toLowerCase() || 'en'
}

export async function resolveExportArtifactLocale(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  requestedLocale?: string,
): Promise<string> {
  if (requestedLocale !== undefined) {
    return normalizeExportLocale(requestedLocale)
  }

  const session = await ctx.db.get(sessionId)
  return normalizeExportLocale(session?.preferredLanguage)
}

export async function loadLocaleScopedExportArtifactRecord(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  target: ExportTarget,
  previewVersion: number,
  locale: string,
) {
  const normalizedLocale = normalizeExportLocale(locale)
  const scoped = await ctx.db
    .query('exportArtifacts')
    .withIndex('by_sessionId_target_previewVersion_locale', (index) =>
      index
        .eq('sessionId', sessionId)
        .eq('target', target)
        .eq('previewVersion', previewVersion)
        .eq('locale', normalizedLocale),
    )
    .first()

  if (scoped !== null || normalizedLocale !== 'en') return scoped

  const legacy = await loadExportArtifactRecord(
    ctx,
    sessionId,
    target,
    previewVersion,
  )
  return legacy?.locale === undefined ? legacy : null
}
