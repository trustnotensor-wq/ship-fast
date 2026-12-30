import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx } from '../../_generated/server'
import { recordProofEvent } from '../../proofEvents'
import { emitFunnelEvent } from '../../conversionFunnel'
import {
  upsertHomeGeneratedModule,
  upsertSiteSpec,
} from './session_artifact_helpers'
import { queueSessionExportArtifactBuilds } from './session_export_helpers'
import { insertPreviewWithIndex } from './session_preview_index_helpers'
import { type EngineTaskInput, upsertTask } from './session_task_helpers'
import { autoDeployAnonymousSession } from './session_deployment_helpers'
import { createVideoJobForDeployedSession } from '../../telemetry'

type GenerationStateCtx = Pick<MutationCtx, 'db' | 'scheduler'>
type ScheduledFunctionReference = Parameters<
  MutationCtx['scheduler']['runAfter']
>[1]
type OperationalNotificationReference = ScheduledFunctionReference
type ExportArtifactBuildReference = ScheduledFunctionReference
type GenerationFailedNotificationReference = ScheduledFunctionReference
type ThumbnailGenerationReference = ScheduledFunctionReference

/**
 * Build public, private, and image URLs for a session notification.
 * Uses APP_BASE_URL env var (defaults to https://ship-fast.ai).
 * Mirrors `buildSlackSessionUrls` in src/features/notifications/slack-links.ts
 * but accessible from Convex mutations.
 */
function buildSessionNotificationUrls(
  sessionId: Id<'sessions'>,
  revision: number,
): {
  publicUrl: string
  privateUrl: string
  imageUrl: string
  correlationId: string
} {
  const baseUrl = (process.env.APP_BASE_URL ?? 'https://ship-fast.ai').replace(
    /\/+$/,
    '',
  )
  // Generate a correlation ID — random hex, prefixed with ntf_
  const bytes = new Uint8Array(12)
  // crypto.getRandomValues is available in Convex actions/mutations
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const correlationId = `ntf_${hex}`
  const cid = `&cid=${correlationId}`
  return {
    publicUrl: `${baseUrl}/preview/${sessionId}?src=slack${cid}`,
    privateUrl: `${baseUrl}/generate/${sessionId}/?src=slack${cid}`,
    imageUrl: `${baseUrl}/api/images/${sessionId}?v=${revision}`,
    correlationId,
  }
}

function assertSessionExists(session: Doc<'sessions'> | null): Doc<'sessions'> {
  session !== null ||
    (() => {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    })()

  return session
}

export async function completeGeneratedSession(
  ctx: GenerationStateCtx,
  args: {
    sessionId: Id<'sessions'>
    siteSpecJson?: string
    generatedSource?: string
    html?: string
    compositionSpecJson?: string
    pendingSiteRoutes?: string[]
    tasks: EngineTaskInput[]
    elapsed?: number
    cost?: number
    provider?: string
    usage?: {
      model: string
      inputTokens: number
      outputTokens: number
      totalTokens: number
      cachedInputTokens?: number
      reasoningTokens?: number
      providerCost?: number
      estimatedCost?: number
    }
    now: number
    triggerThumbnailGeneration: ThumbnailGenerationReference
    buildExportArtifact: ExportArtifactBuildReference
  },
) {
  const session = assertSessionExists(await ctx.db.get(args.sessionId))
  const cost =
    args.cost ?? args.usage?.providerCost ?? args.usage?.estimatedCost ?? 0
  const provider = args.provider ?? 'ship-fast-engine'

  await Promise.all(
    args.tasks.map((task, index) =>
      upsertTask(ctx, args.sessionId, task, index, args.now),
    ),
  )
  await upsertSiteSpec(ctx, args.sessionId, args.siteSpecJson, args.now)
  await upsertHomeGeneratedModule(
    ctx,
    args.sessionId,
    args.generatedSource,
    args.now,
  )
  // Edits made before the subpages settle keep links to these pages.
  if (args.pendingSiteRoutes !== undefined)
    await ctx.db.patch(args.sessionId, {
      pendingSiteRoutes: args.pendingSiteRoutes,
      pendingSiteRoutesAt: args.now,
    })

  const previewVersion = (session.previewVersion ?? 0) + 1

  await insertPreviewWithIndex(ctx, {
    sessionId: args.sessionId,
    version: previewVersion,
    generatedSource: args.generatedSource,
    html: args.html,
    compositionSpecJson: args.compositionSpecJson,
    siteSpecJson: args.siteSpecJson,
    source: 'generation',
    createdAt: args.now,
  })

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'preview_ready',
    message: 'Generated preview ready',
    previewVersion,
    createdAt: args.now,
  })

  // Record a proof event for the Value-First Conversion Journey.
  // Every successful generation is a proof event: the first generation is
  // Proof 1, the second generation is Proof 2. After two successful
  // generations the proof allowance is exhausted and the admission gate
  // blocks further free generation. Proof 2 is also recorded by the first
  // refinement (applySessionEdit) — whichever happens first consumes the
  // second proof slot. The actionId is per-session so each generation is a
  // distinct, idempotent proof event.
  if (previewVersion >= 1) {
    const actionId = `${args.sessionId}:proof:${previewVersion}`
    try {
      await recordProofEvent(ctx, {
        actionId,
        actionClass: previewVersion === 1 ? 'proof-1' : 'proof-2',
        sessionId: args.sessionId,
        succeeded: true,
        owner: {
          userId: session.userId,
          anonymousClientIdHash: session.anonymousClientIdHash,
          clientIpHash: session.clientIpHash,
        },
      })

      // Emit the corresponding funnel event.
      await emitFunnelEvent(ctx, {
        eventStage:
          previewVersion === 1 ? 'proof_1_complete' : 'proof_2_complete',
        userId: session.userId,
        anonymousClientIdHash: session.anonymousClientIdHash,
        clientIpHash: session.clientIpHash,
        sessionId: args.sessionId,
        evidenceClass: 'server',
      })
    } catch (error) {
      // Proof/funnel event recording must not crash generation completion.
      // The generation itself succeeded; analytics are best-effort — but a
      // silent failure here hides funnel/proof data loss, so log it.
      console.error(
        '[generation] proof/funnel event recording failed (non-fatal)',
        error,
      )
    }
  }

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'run_completed',
    message: 'Generation completed',
    previewVersion,
    createdAt: args.now,
    elapsedMs: args.elapsed,
    cost,
    provider,
    cacheHit: false,
  })

  // No operational Slack notification here — the VPS generation handler is the
  // single generation-done sender (see
  // specs/architecture/slack-notification-architecture.md). This path only
  // records telemetry.
  await ctx.db.insert('usageMetrics', {
    sessionId: args.sessionId,
    eventType: 'run_completed',
    timestamp: args.now,
    elapsedMs: args.elapsed ?? 0,
    cost,
    provider,
    userId: session.userId,
    anonymousClientIdHash: session.anonymousClientIdHash,
    model: args.usage?.model,
    inputTokens: args.usage?.inputTokens,
    outputTokens: args.usage?.outputTokens,
    totalTokens: args.usage?.totalTokens,
    cachedInputTokens: args.usage?.cachedInputTokens,
    reasoningTokens: args.usage?.reasoningTokens,
    usageSource:
      args.usage?.providerCost !== undefined ? 'provider' : 'estimated',
  })

  // Patch the session to preview_ready BEFORE scheduling side effects
  // (thumbnail, export artifacts). If a side-effect scheduling call
  // throws, the session is still marked ready — a missing thumbnail is
  // recoverable, a stuck-streaming session is not.
  await ctx.db.patch(args.sessionId, {
    status: 'preview_ready',
    errorCode: undefined,
    errorMessage: undefined,
    ready:
      typeof args.generatedSource === 'string' &&
      args.generatedSource.trim().length > 0,
    previewVersion,
    elapsed: args.elapsed,
    cost,
    updatedAt: args.now,
  })

  // Trigger thumbnail generation BEFORE the Slack notification so the image
  // is ready (or being generated) when Slack unfurls the imageUrl. The
  // triggerThumbnailGeneration action fetches the GET endpoint, which
  // captures a screenshot via Browserless and stores it in Convex. Even if
  // the capture isn't complete by the time Slack fetches the URL, the GET
  // handler's generate-on-miss will serve it.
  await ctx.scheduler.runAfter(0, args.triggerThumbnailGeneration, {
    sessionId: args.sessionId,
    cacheVersion: String(args.now),
  })

  await queueSessionExportArtifactBuilds(ctx, {
    sessionId: args.sessionId,
    previewVersion,
    isPrivate: session.isPrivate,
    now: args.now,
    buildExportArtifact: args.buildExportArtifact,
    autoDeployPublic: false,
  })

  // Auto-deploy anonymous sessions to the Ship Fast subdomain so the
  // share link points to a live site. Non-fatal: a deployment failure
  // does not block generation completion.
  try {
    await autoDeployAnonymousSession(ctx, args.sessionId)
  } catch {
    // Deployment failure is non-critical — the preview is still
    // accessible via /preview/<slug> and /generate/<sessionId>.
  }

  // Create video jobs (vertical + landscape) for every generated site that's
  // public, not just deployed ones — createVideoJobForDeployedSession itself
  // skips private sessions (no video capture of not-yet-public sites). The
  // render worker captures the preview URL if no deployment URL exists.
  // Non-fatal: a video job failure does not block generation completion.
  try {
    await createVideoJobForDeployedSession(ctx, args.sessionId)
  } catch {
    // Video job creation is non-critical — the generation is still complete.
  }

  return { sessionId: args.sessionId, previewVersion }
}

export async function failGeneratedSession(
  ctx: GenerationStateCtx,
  args: {
    sessionId: Id<'sessions'>
    message: string
    elapsed?: number
    now: number
    /**
     * Distinguishes the cause of the failure on the session document.
     * Defaults to the engine-reported `GENERATION_FAILED`; the stall reaper
     * passes `GENERATION_STALLED`.
     */
    errorCode?: string
    sendOperationalNotification: OperationalNotificationReference
    sendGenerationFailedNotification: GenerationFailedNotificationReference
  },
) {
  const session = assertSessionExists(await ctx.db.get(args.sessionId))

  if ((session.previewVersion ?? 0) > 0) {
    return {
      sessionId: args.sessionId,
      skipped: true,
      reason: 'preview_already_exists',
    }
  }

  const homepageTask = await ctx.db
    .query('tasks')
    .withIndex('by_sessionId_taskKey', (index) =>
      index.eq('sessionId', args.sessionId).eq('taskKey', 'homepage'),
    )
    .first()

  homepageTask !== null &&
    (await ctx.db.patch(homepageTask._id, {
      status: 'failed',
      errorMessage: args.message,
      updatedAt: args.now,
    }))

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'failed',
    message: args.message,
    createdAt: args.now,
  })

  await ctx.db.insert('generationEvents', {
    sessionId: args.sessionId,
    eventType: 'generation_failed',
    message: args.message,
    createdAt: args.now,
    elapsedMs: args.elapsed,
    error: args.message,
  })

  // Patch the session to failed BEFORE scheduling the notification.
  // If the notification scheduling throws, the session is still marked
  // failed — a missing Slack alert is recoverable, a stuck-streaming
  // session that the stall reaper keeps retrying is not.
  await ctx.db.patch(args.sessionId, {
    status: 'failed',
    errorCode: args.errorCode ?? 'GENERATION_FAILED',
    errorMessage: args.message,
    elapsed: args.elapsed,
    updatedAt: args.now,
  })

  // Unified generation-failed notification — same format as VPS-side.
  // Replaces the old operationalEvent ("Generation Failed") notification.
  const failUrls = buildSessionNotificationUrls(args.sessionId, args.now)
  await ctx.scheduler.runAfter(0, args.sendGenerationFailedNotification, {
    sessionId: args.sessionId,
    userId: session.userId,
    userName: session.ownerName,
    userEmail: session.ownerEmail,
    ipHash: session.anonymousClientIdHash,
    error: args.message,
    elapsedMs: args.elapsed,
    prompt: session.prompt,
    publicUrl: failUrls.publicUrl,
    privateUrl: failUrls.privateUrl,
  })

  return { sessionId: args.sessionId }
}
