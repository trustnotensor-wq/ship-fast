import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { progressForStage } from './export_progress_stages'
import {
  loadLocaleScopedExportArtifactRecord,
  normalizeExportLocale,
  resolveExportArtifactLocale,
  toArtifactPayload,
} from './export_artifact_records.ts'
import {
  exportArtifactBuildStallMs,
  exportTargets,
  stalledExportArtifactMessage,
  type ExportArtifactBuildInput,
  type ExportArtifactBuildReference,
  type ExportArtifactFailureInput,
  type ExportArtifactReadyInput,
  type ExportArtifactStalledInput,
  type ExportArtifactStalledReference,
  type ExportTarget,
} from './export_types.ts'

/**
 * Record that a real pipeline stage just completed, deriving the display
 * label + percent from convex/lib/export_progress_stages.ts. Scoped by the
 * exact (sessionId, target, previewVersion, locale) of the build in flight,
 * so this can never touch a different build's row — including the
 * `willDeploy` deploy sub-stages, which fire after this exact row already
 * flipped from 'building' to 'ready' (recordExportArtifactReady runs before
 * the lakebed deploy step). A no-op only when the row is gone entirely.
 */
export async function updateExportArtifactBuildProgress(
  ctx: MutationCtx,
  args: {
    sessionId: Id<'sessions'>
    target: ExportTarget
    previewVersion: number
    locale?: string
    stageKey: string
    willDeploy: boolean
  },
) {
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )
  const existing = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    args.previewVersion,
    locale,
  )
  if (existing === null) return
  if (existing.status !== 'building' && existing.status !== 'ready') return

  const { stage, percent } = progressForStage(args.stageKey, {
    willDeploy: args.willDeploy,
  })
  if (
    existing.progressPercent !== undefined &&
    percent < existing.progressPercent
  ) {
    return
  }
  const now = Date.now()
  const previousPercent = existing.progressPercent
  const percentAdvanced =
    previousPercent === undefined || percent > previousPercent
  const progressSampleCount =
    (existing.progressSampleCount ??
      (existing.progressPercent === undefined ? 0 : 1)) +
    (percentAdvanced ? 1 : 0)
  await ctx.db.patch(existing._id, {
    progressStage: stage,
    progressPercent: percent,
    progressUpdatedAt: now,
    progressSampleCount,
    updatedAt: now,
  })
}

export async function queueSessionExportArtifactBuilds(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  args: {
    sessionId: Id<'sessions'>
    previewVersion: number
    isPrivate: boolean
    now: number
    buildExportArtifact: ExportArtifactBuildReference
    autoDeployPublic?: boolean
    delayMs?: number
    locale?: string
  },
) {
  const delayMs = args.delayMs ?? 0
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )

  await Promise.all(
    exportTargets.map((target) =>
      queueSessionExportArtifactBuild(ctx, {
        sessionId: args.sessionId,
        target,
        previewVersion: args.previewVersion,
        isPrivate: args.isPrivate,
        now: args.now,
        buildExportArtifact: args.buildExportArtifact,
        autoDeployPublic: args.autoDeployPublic,
        delayMs,
        locale,
        force: true,
      }),
    ),
  )
}

export async function queueSessionExportArtifactBuild(
  ctx: Pick<MutationCtx, 'db' | 'scheduler'>,
  args: {
    sessionId: Id<'sessions'>
    target: ExportTarget
    previewVersion: number
    isPrivate: boolean
    now: number
    buildExportArtifact: ExportArtifactBuildReference
    autoDeployPublic?: boolean
    delayMs?: number
    force?: boolean
    generatorRevision?: string
    locale?: string
  },
) {
  const generatorRevision = args.generatorRevision?.trim() || undefined
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )
  const existing = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    args.previewVersion,
    locale,
  )

  if (
    existing?.status === 'ready' &&
    args.force !== true &&
    (generatorRevision === undefined ||
      existing.generatorRevision === generatorRevision)
  ) {
    return toArtifactPayload(existing)
  }

  existing === null
    ? await ctx.db.insert('exportArtifacts', {
        sessionId: args.sessionId,
        target: args.target,
        previewVersion: args.previewVersion,
        locale,
        status: 'queued',
        ...(generatorRevision === undefined ? {} : { generatorRevision }),
        progressStage: 'Queued',
        progressPercent: 0,
        progressStartedAt: args.now,
        progressUpdatedAt: args.now,
        progressSampleCount: 0,
        createdAt: args.now,
        updatedAt: args.now,
      })
    : await ctx.db.patch(existing._id, {
        status: 'queued',
        ...(generatorRevision === undefined ? {} : { generatorRevision }),
        errorMessage: undefined,
        progressStage: 'Queued',
        progressPercent: 0,
        progressStartedAt: args.now,
        progressUpdatedAt: args.now,
        progressSampleCount: 0,
        updatedAt: args.now,
      })

  const autoDeployPublic =
    args.autoDeployPublic === true &&
    args.target === 'lakebed' &&
    args.isPrivate === false
  await ctx.scheduler.runAfter(args.delayMs ?? 0, args.buildExportArtifact, {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: args.previewVersion,
    autoDeployPublic,
    ...(generatorRevision === undefined ? {} : { generatorRevision }),
  })

  return {
    target: args.target,
    status: 'queued',
    previewVersion: args.previewVersion,
    ...(generatorRevision === undefined ? {} : { generatorRevision }),
    updatedAt: args.now,
  }
}

export async function markExportArtifactBuilding(
  ctx: MutationCtx,
  args: ExportArtifactBuildInput & {
    stallExportArtifactBuild?: ExportArtifactStalledReference
  },
) {
  const now = Date.now()
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )
  const existing = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    args.previewVersion,
    locale,
  )

  // Do NOT short-circuit when the existing artifact is 'ready'. The
  // skip-if-ready logic lives in queueSessionExportArtifactBuild (which
  // respects the `force` flag). When a force rebuild is queued (e.g. theme
  // change, brand logo change, language change), the build action arrives
  // here with an existing 'ready' artifact. Returning early would leave the
  // status stuck at 'ready' throughout the rebuild — the dashboard would
  // show no 'building' indicator and the user would think nothing happened.
  // Only skip if another build for this exact artifact is already in flight.
  if (existing?.status === 'building') return toArtifactPayload(existing)

  const status = 'building'
  const startProgress = progressForStage('starting', {
    willDeploy: args.autoDeployPublic === true,
  })
  const patch = {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: args.previewVersion,
    locale,
    status,
    ...(args.generatorRevision === undefined
      ? {}
      : { generatorRevision: args.generatorRevision }),
    errorMessage: undefined,
    progressStage: startProgress.stage,
    progressPercent: startProgress.percent,
    progressStartedAt: now,
    progressUpdatedAt: now,
    progressSampleCount: 1,
    updatedAt: now,
  } satisfies Omit<
    Doc<'exportArtifacts'>,
    '_id' | '_creationTime' | 'createdAt'
  >

  const artifactId =
    existing === null
      ? await ctx.db.insert('exportArtifacts', {
          ...patch,
          createdAt: now,
        })
      : (await ctx.db.patch(existing._id, patch), existing._id)

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'export_artifact_building',
    message: `Preparing ${args.target} export`,
    previewVersion: args.previewVersion,
    createdAt: now,
  })

  if (args.stallExportArtifactBuild !== undefined) {
    await ctx.scheduler.runAfter(
      exportArtifactBuildStallMs,
      args.stallExportArtifactBuild,
      {
        sessionId: args.sessionId,
        target: args.target,
        previewVersion: args.previewVersion,
        buildStartedAt: now,
      },
    )
  }

  return {
    artifactId,
    target: args.target,
    status,
    previewVersion: args.previewVersion,
    updatedAt: now,
  }
}

export async function recordExportArtifactStalled(
  ctx: MutationCtx,
  args: ExportArtifactStalledInput,
) {
  const locale =
    args.locale === undefined ? undefined : normalizeExportLocale(args.locale)
  const artifactAttempts =
    locale === undefined
      ? await ctx.db
          .query('exportArtifacts')
          .withIndex('by_sessionId_target_previewVersion', (index) =>
            index
              .eq('sessionId', args.sessionId)
              .eq('target', args.target)
              .eq('previewVersion', args.previewVersion),
          )
          .take(20)
      : []
  const existing =
    locale === undefined
      ? (artifactAttempts.find(
          (artifact) => artifact.updatedAt === args.buildStartedAt,
        ) ??
        artifactAttempts[0] ??
        null)
      : await loadLocaleScopedExportArtifactRecord(
          ctx,
          args.sessionId,
          args.target,
          args.previewVersion,
          locale,
        )

  if (
    existing === null ||
    existing.status !== 'building' ||
    existing.updatedAt !== args.buildStartedAt
  ) {
    return toArtifactPayload(existing)
  }

  return await recordExportArtifactFailure(ctx, {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: args.previewVersion,
    ...(locale === undefined ? {} : { locale }),
    errorMessage: stalledExportArtifactMessage,
  })
}

export async function recordExportArtifactReady(
  ctx: MutationCtx,
  args: ExportArtifactReadyInput,
) {
  const now = Date.now()
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )
  const existing = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    args.previewVersion,
    locale,
  )
  const status = 'ready'
  const patch = {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: args.previewVersion,
    locale,
    status,
    storageId: args.storageId,
    filesStorageId: args.filesStorageId,
    filename: args.filename,
    contentType: args.contentType,
    fileCount: args.fileCount,
    byteLength: args.byteLength,
    hash: args.hash,
    ...(args.generatorRevision === undefined
      ? {}
      : { generatorRevision: args.generatorRevision }),
    errorMessage: undefined,
    updatedAt: now,
  } satisfies Omit<
    Doc<'exportArtifacts'>,
    '_id' | '_creationTime' | 'createdAt'
  >

  const artifactId =
    existing === null
      ? await ctx.db.insert('exportArtifacts', {
          ...patch,
          createdAt: now,
        })
      : (await ctx.db.patch(existing._id, patch), existing._id)

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'export_artifact_ready',
    message: `${args.target} export prepared`,
    previewVersion: args.previewVersion,
    createdAt: now,
  })

  return { artifactId, target: args.target, status }
}

export async function recordExportArtifactFailure(
  ctx: MutationCtx,
  args: ExportArtifactFailureInput,
) {
  const now = Date.now()
  const locale = await resolveExportArtifactLocale(
    ctx,
    args.sessionId,
    args.locale,
  )
  const existing = await loadLocaleScopedExportArtifactRecord(
    ctx,
    args.sessionId,
    args.target,
    args.previewVersion,
    locale,
  )
  const status = 'failed'
  const patch = {
    sessionId: args.sessionId,
    target: args.target,
    previewVersion: args.previewVersion,
    locale,
    status,
    ...(args.generatorRevision === undefined
      ? {}
      : { generatorRevision: args.generatorRevision }),
    errorMessage: args.errorMessage,
    updatedAt: now,
  } satisfies Omit<
    Doc<'exportArtifacts'>,
    '_id' | '_creationTime' | 'createdAt'
  >

  existing === null
    ? await ctx.db.insert('exportArtifacts', {
        ...patch,
        createdAt: now,
      })
    : await ctx.db.patch(existing._id, patch)

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'export_artifact_failed',
    message: `${args.target} export failed: ${args.errorMessage}`,
    previewVersion: args.previewVersion,
    createdAt: now,
  })

  await refundExportCreditForFailedBuild(ctx, args.sessionId, now)

  return { target: args.target, status }
}

/**
 * Return the export credit when the artifact build fails.
 *
 * The credit is debited up front (in `getExportEntitlement`) so a build cannot
 * start without payment. Without this refund, every failed build silently
 * charged the user for an artifact they never received.
 *
 * Idempotent: a session is refunded at most once per debit, so repeated
 * failures across targets/locales cannot mint credits.
 */
async function refundExportCreditForFailedBuild(
  ctx: MutationCtx,
  sessionId: Id<'sessions'>,
  now: number,
): Promise<void> {
  const session = await ctx.db.get(sessionId)
  const userId = session?.userId
  if (!userId) return

  const ledger = await ctx.db
    .query('creditLedger')
    .withIndex('by_userId_createdAt', (index) => index.eq('userId', userId))
    .order('desc')
    .take(100)
  const sessionEntries = ledger.filter((entry) => entry.sessionId === sessionId)
  const debits = sessionEntries.filter(
    (entry) => entry.reason === 'export',
  ).length
  const refunds = sessionEntries.filter(
    (entry) => entry.reason === 'export_refund',
  ).length
  if (debits <= refunds) return

  const credits = await ctx.db
    .query('customerCredits')
    .withIndex('by_userId', (index) => index.eq('userId', userId))
    .first()
  if (credits === null) return

  const balanceAfter = credits.remaining + 1
  await ctx.db.patch(credits._id, { remaining: balanceAfter, updatedAt: now })
  await ctx.db.insert('creditLedger', {
    userId,
    sessionId,
    amount: 1,
    balanceAfter,
    reason: 'export_refund',
    createdAt: now,
  })
}
