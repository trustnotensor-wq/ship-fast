import { Debouncer } from '@ikhrustalev/convex-debouncer'
import { ConvexError, v } from 'convex/values'
import { components, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import {
  SERVER_MUTATION_SECRET_ENV,
  matchesServerSecret,
  verifyServerSecret,
} from './lib/server_secret'
import {
  canReadPrivateSession,
  claimAnonymousSession,
  claimAnonymousSessionsByClientId,
  claimAnonymousSessionsByIp,
  deleteOwnedSessions,
  getUserId,
  isSessionOwner,
  isUserAdmin,
  setSessionBrandLogo,
  setSessionPreferredLanguage,
  setSessionThemeOverride,
  setSessionVisibility as setSessionVisibilityHelper,
  setSessionArchived as setSessionArchivedHelper,
} from './lib/session/session_access_helpers'
import { loadSessionApiResponse } from './lib/session/session_api_response_helpers'
import { priceModelCall } from './model_pricing'
import {
  authorizeDeploymentCommerceTenantProvision,
  authorizeSessionCommerceProvision as authorizeSessionCommerceProvisionHelper,
  loadDeploymentCommerceTenantBySlugForWebhook,
  loadDeploymentCommerceTenantBySlug,
  loadOwnedDeploymentCommerceTenantBySlug,
  loadSessionCommerceConfig,
  recordDeploymentCommerceTenantPull,
  provisionSessionMedusaTenant,
  resolveDeploymentCommerceGatewayConfig,
  resolveSessionCommerceGatewayConfig,
  syncSessionMedusaProducts,
  upsertDeploymentCommerceTenant,
  upsertSessionCommerceConfig,
} from './lib/session/session_commerce_helpers'
import {
  listSessionAiModules,
  upsertSessionAiModule,
} from './lib/session/session_ai_module_helpers'
import { applySectionEditToArtifacts } from './lib/session/session_section_edit_helpers'
import { applyInlineEditBatchToArtifacts } from './lib/session/session_inline_edit_batch_helpers'
import {
  applySitePageEditsToArtifacts,
  listSessionPageModules,
} from './lib/session/session_site_page_edit_helpers'
import { deleteSessionGraph } from './lib/session/session_delete_helpers'
import { STUCK_SESSION_TIMEOUT_MS } from './lib/session/session_ttl_constants'
import {
  applyCloneBriefAndGenerate as applyCloneBriefAndGenerateHelper,
  finalizeSessionClonePreview,
  generateCloneUploadUrl as generateCloneUploadUrlHelper,
  listSessionClonePages,
  loadClonePagePreview,
  writeSessionClonePage,
} from './lib/session/session_clone_helpers'
import {
  createGenerationSession,
  type CreateGenerationSessionResult,
} from './lib/session/session_creation_helpers'
import {
  generateUserImageUploadUrl,
  listUserImages as listUserImagesHelper,
  saveUserImage as saveUserImageHelper,
} from './lib/session/session_user_image_helpers'
import { createSessionEdit } from './lib/session/session_edit_mutation_helpers'
import { settleSiteNavigation } from './lib/session/site_navigation_helpers'
import { forkSessionForOwner } from './lib/session/session_fork_helpers'
import {
  recordOperationalGenerationEvent,
  sendOperationalNotificationAdapters,
  sendSlackOperationalMessage,
} from './lib/session/session_operational_notifications'
import {
  sendSharedNotification,
  generationFailedEvent,
  updateSentNotificationCost,
} from './lib/slack_notifications_shared'
import {
  assertLakebedDeploymentEntitlement,
  loadDeploymentBySlug,
  loadDeploymentHtmlArtifactBySlug,
  loadDeploymentStatus,
  loadLakebedDeploymentEntitlement,
  loadLakebedDeploymentUpdateTarget,
  loadOwnedLakebedDeploymentArtifact,
  prepareLakebedSessionDeployment,
  publishSessionPreview,
  recordLakebedSessionDeploymentFailure,
  recordLakebedSessionDeploymentSuccess,
} from './lib/session/session_deployment_helpers'
import { resolveDeploymentBadgeEntitlement } from './lib/deployment_badge_helpers'
import { PUBLIC_LAUNCH_KEY } from './launchControl'
import {
  areExportPaywallsDisabled,
  createSessionExport,
  ensureExportArtifactBuild,
  exportGeneratorRevision,
  loadOwnedExportArtifactDownload,
  loadOwnedExportBuildInput,
  loadOwnedExportForGitHubPush,
  loadExportRecord,
  loadSessionExportTargets,
  markExportArtifactBuilding,
  prepareExportArtifactBuild,
  queueSessionExportArtifactBuilds,
  recordExportArtifactFailure,
  recordExportArtifactReady,
  recordExportArtifactStalled,
  recordGitHubExportRepository,
  updateExportArtifactBuildProgress,
} from './lib/session/session_export_helpers'
import { loadCachedTranslationsForSource } from './lib/session/session_translation_cache_helpers'
import {
  checkEditingEntitlement,
  checkTranslationEntitlement,
} from './lib/translation_entitlement_helpers'
import {
  checkAiRefinementEntitlement,
  describeRefinementAllowance,
} from './lib/ai_refinement_entitlement'
import { loadSessionEventStream } from './lib/session/session_event_stream_helpers'
import {
  listOwnedGallerySessions,
  listPublicGallerySessions,
  loadPublicGallerySession,
} from './lib/session/session_gallery_helpers'
import {
  completeGeneratedSession,
  failGeneratedSession,
} from './lib/session/session_generation_state_helpers'
import { type CompleteGenerationActionResult } from './lib/session/session_generation_action_helpers'
import {
  GENERATION_STALLED_ERROR_CODE,
  GENERATION_STALLED_MESSAGE,
  type MarkSessionGenerationStartedResult,
  addGenerationProgressEvent,
  markSessionGenerationStarted,
  upsertGeneratedModuleRecord,
} from './lib/session/session_generation_progress_helpers'
import {
  loadGenerationArtifacts,
  loadSiteDocumentSource,
  loadSessionPagePhase,
  loadGenerationProgress,
  loadGenerationView,
  resolveGenerationViewSessionId,
} from './lib/session/session_generation_view_helpers'
import { loadPublicPreview } from './lib/session/session_public_preview_helpers'
import { sessionInternalReferences } from './lib/session/session_internal_references'
import {
  listSessionPreviewHistory,
  listSessionEdits,
  restoreOwnedPreviewVersion,
} from './lib/session/session_preview_history_helpers'
import { loadSessionReadiness } from './lib/session/session_readiness_helpers'
import { upsertTask } from './lib/session/session_task_helpers'
import {
  loadSessionUsageMetrics,
  loadUserUsageMetrics,
  recordSessionUsageMetric,
} from './lib/session/session_usage_metrics_helpers'
import {
  applyCloneBriefArgs,
  addGenerationEventArgs,
  claimAnonymousArgs,
  claimAnonymousByClientIdArgs,
  claimAnonymousByIpArgs,
  completeGenerationArgs,
  commerceTenantDeploymentSlugArgs,
  createGenerationSessionArgs,
  createEditArgs,
  deleteMineArgs,
  deploymentSlugArgs,
  editedSessionExportRebuildArgs,
  eventStreamArgs,
  exportRecordArgs,
  exportArtifactBuildArgs,
  exportArtifactFailureArgs,
  exportArtifactProgressArgs,
  exportArtifactReadyArgs,
  exportArtifactStalledArgs,
  failGenerationArgs,
  forkSessionArgs,
  generationViewArgs,
  generationRetryEventArgs,
  githubExportRepositoryLookupArgs,
  lakebedDeploymentFailureArgs,
  lakebedDeploymentSuccessArgs,
  clonePageLookupArgs,
  lookupArgs,
  operationalNotificationArgs,
  recordInlineEditOperationalEventArgs,
  recentPromptEditsArgs,
  reserveInlineEditBudgetArgs,
  settleInlineEditBudgetArgs,
  ownedExportArgs,
  ownedCommerceTenantDeploymentSlugArgs,
  ownedGallerySessionsArgs,
  ownedExportLookupArgs,
  ownedSessionArgs,
  persistSubpageArgs,
  getSubpageArgs,
  provisionMedusaTenantArgs,
  publicGallerySessionArgs,
  publicGallerySessionsArgs,
  publishPreviewArgs,
  publishPreviewLookupArgs,
  recordCommerceTenantPullArgs,
  recordOperationalEventArgs,
  recordUsageMetricArgs,
  restorePreviewVersionArgs,
  sessionIdArgs,
  sessionReadinessArgs,
  setPreferredLanguageArgs,
  setSarvamConsumptionArgs,
  setBrandLogoArgs,
  setSessionVisibilityArgs,
  setSessionArchivedArgs,
  setThemeOverrideArgs,
  slackNotificationArgs,
  generationFailedNotificationArgs,
  thumbnailGenerationArgs,
  syncMedusaProductsArgs,
  upsertAiModuleArgs,
  applySectionEditArgs,
  inlineEditBatchArgs,
  sitePageEditArgs,
  upsertCommerceTenantArgs,
  upsertGeneratedModuleArgs,
  upsertGenerationTaskArgs,
  upsertCommerceConfigArgs,
  userUsageMetricsArgs,
  webhookCommerceTenantDeploymentSlugArgs,
  writeClonePageArgs,
  taskStatus,
} from './lib/session/session_validators'
import { loadSessionWorkspace } from './lib/session/session_workspace_helpers'
import { scheduleSiteCssCompile } from './lib/site_css_schedule'

const editedSessionExportDebouncer = new Debouncer(components.debouncer, {
  delay: 10_000,
  mode: 'sliding',
})

type CanReadSessionById = (
  ctx: Pick<QueryCtx, 'auth' | 'db'>,
  sessionId: Id<'sessions'>,
) => Promise<boolean>

const canReadSessionById: CanReadSessionById = async (ctx, sessionId) => {
  const session = await ctx.db.get(sessionId)
  return (
    session !== null &&
    session.deletedAt === undefined &&
    (await canReadPrivateSession(ctx, session))
  )
}

async function redactForeignSessionOwnerId<T extends object>(
  ctx: Pick<QueryCtx, 'auth'>,
  session: T,
) {
  if (!('userId' in session) || typeof session.userId !== 'string') {
    return session
  }

  const callerUserId = await getUserId(ctx)
  return session.userId === callerUserId
    ? session
    : { ...session, userId: undefined }
}

function emptyUsageMetrics() {
  return {
    totalCost: 0,
    totalElapsedMs: 0,
    count: 0,
    byProvider: {} as Record<string, number>,
    byEventType: {} as Record<string, number>,
  }
}

function isStableAuthUserId(userId: string): boolean {
  return userId.includes('|')
}

type ScheduleEditedSessionExportAutomation = (
  ctx: MutationCtx,
  args: {
    sessionId: Id<'sessions'>
    previewVersion: number
  },
) => Promise<void>

const scheduleEditedSessionExportAutomation: ScheduleEditedSessionExportAutomation =
  async (ctx, args) => {
    const rebuildArgs = {
      sessionId: args.sessionId,
      previewVersion: args.previewVersion,
    }

    await editedSessionExportDebouncer.schedule(
      ctx,
      'edited-session-export-rebuild',
      rebuildArgs.sessionId,
      internal.sessions.rebuildEditedSessionExports,
      rebuildArgs,
    )
  }

/**
 * Schedule server-side thumbnail regeneration after an edit. The HTML
 * capture pipeline (HTML rendering + Browserless) runs in the Node/Bun
 * server, not in Convex — the triggerThumbnailGeneration action fetches the
 * GET /api/images endpoint, which generates-on-miss.
 *
 * This ensures the thumbnail updates even if the dashboard is closed (the
 * client-side useGalleryThumbnailRegeneration hook only fires when the
 * dashboard is open).
 */
const scheduleThumbnailRegeneration = async (
  ctx: MutationCtx,
  args: { sessionId: Id<'sessions'>; updatedAt: number },
): Promise<void> => {
  await ctx.scheduler.runAfter(
    0,
    sessionInternalReferences.triggerThumbnailGeneration,
    {
      sessionId: args.sessionId,
      cacheVersion: String(args.updatedAt),
    },
  )
}

// Gallery Easter egg: delete the hovered generation, scoped by authenticated
// userId or stable anonymousClientId.
export const deleteMine = mutation({
  args: deleteMineArgs,
  handler: (ctx, args) => deleteOwnedSessions(ctx, args),
})

export const create = mutation({
  args: createGenerationSessionArgs,
  handler: async (ctx, args) => {
    // Require serverSecret: only the API route (which has the secret in its
    // env) should create sessions. Direct Convex API calls without the secret
    // are rejected — this prevents bypassing the API route's rate limiting,
    // content moderation, and IP hash validation.
    //
    // Uses the shared helper rather than an inline `!==`: the comparison must
    // be constant-time, and both sides must be non-empty (an empty configured
    // secret would otherwise compare equal to an empty argument).
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.serverSecret,
      'Session creation is only available via the API route.',
    )
    const launchSetting = await ctx.db
      .query('appSettings')
      .withIndex('by_key', (index) => index.eq('key', PUBLIC_LAUNCH_KEY))
      .unique()
    if (launchSetting?.enabled === true) {
      throw new ConvexError({
        code: 'PUBLIC_LAUNCH_PAUSED',
        message:
          "Nice — you guessed the prod URL from staging. We're not quite ready yet, though. Check back soon.",
      })
    }
    const result: CreateGenerationSessionResult = await createGenerationSession(
      ctx,
      args,
      {
        sendOperationalNotification:
          sessionInternalReferences.sendOperationalNotification,
        deleteDraftSessionIfStillDraft:
          internal.sessions.deleteDraftSessionIfStillDraft,
      },
    )
    return result
  },
})

export const regenerateSessionArgs = {
  sessionId: v.id('sessions'),
}

export const regenerateSession = mutation({
  args: regenerateSessionArgs,
  handler: async (ctx, args) => {
    // Admin-only — require admin role.
    if (!(await isUserAdmin(ctx))) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Only admins can regenerate sessions.',
      })
    }

    const session = await ctx.db.get(args.sessionId)
    if (session === null || session.deletedAt !== undefined) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
    }

    // Reuse the same creation logic as /api/sessions/create, but force a
    // fresh session (skip idempotency + prompt-cache reuse) so regeneration
    // always produces a new session with the same prompt.
    //
    // This mutation is admin-only (gated above), so it is a trusted server
    // path. createGenerationSession's verifyServerSecret guard expects the
    // caller to be our own server — pass the env secret directly, mirroring
    // how the HTTP API route forwards it. Without this, the guard rejects
    // the call with FORBIDDEN ("Sessions must be created through the API
    // route.") even though an admin legitimately initiated regeneration.
    const result = await createGenerationSession(
      ctx,
      {
        prompt: session.prompt,
        preferredLanguage: session.preferredLanguage,
        preferredExportTarget: session.preferredExportTarget,
        workspace: '', // fresh workspace — no idempotency collision
        designReferenceUrls: session.designReferenceUrls,
        designReferenceNotes: session.designReferenceNotes,
        cloneUrl: session.cloneUrl,
        engineVersion: session.engineVersion,
        forceFresh: true,
        serverSecret: process.env[SERVER_MUTATION_SECRET_ENV],
      },
      {
        sendOperationalNotification:
          sessionInternalReferences.sendOperationalNotification,
        deleteDraftSessionIfStillDraft:
          internal.sessions.deleteDraftSessionIfStillDraft,
      },
    )

    return result
  },
})

export const getGenerationSession = internalQuery({
  args: sessionIdArgs,
  handler: async (ctx, args) => await ctx.db.get(args.sessionId),
})

export const markGenerationStarted = internalMutation({
  args: sessionIdArgs,
  handler: async (ctx, args) => {
    const result: MarkSessionGenerationStartedResult =
      await markSessionGenerationStarted(ctx, args.sessionId, Date.now(), {
        failIfStillStreaming: internal.sessions.failIfStillStreaming,
      })
    return result
  },
})

// Scheduled GENERATION_STALL_TTL_MS after a session enters `streaming`. The
// engine only writes a terminal status from inside the Node process running
// the generation, so a container redeploy (or a hard crash) leaves the session
// streaming forever, burning the user's quota with no error and no way to
// retry. This reaper closes that hole.
//
// `startedAt` is the lease token: it must still match the session's current
// generationStartedAt, otherwise a newer, legitimately-running generation
// would be clobbered by an older scheduled job.
export const failIfStillStreaming = internalMutation({
  args: {
    sessionId: v.id('sessions'),
    startedAt: v.number(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return
    if (session.deletedAt !== undefined) return
    // Completed, already-failed, or otherwise terminal runs are left alone.
    if (session.status !== 'streaming') return
    if ((session.previewVersion ?? 0) > 0) return
    // A newer run owns the session now — its own reaper will handle it.
    if (session.generationStartedAt !== args.startedAt) return

    await failGeneratedSession(ctx, {
      sessionId: args.sessionId,
      message: GENERATION_STALLED_MESSAGE,
      errorCode: GENERATION_STALLED_ERROR_CODE,
      elapsed: Date.now() - args.startedAt,
      now: Date.now(),
      sendOperationalNotification:
        sessionInternalReferences.sendOperationalNotification,
      sendGenerationFailedNotification:
        sessionInternalReferences.sendGenerationFailedNotification,
    })
  },
})

// Scheduled DRAFT_SESSION_TTL_MS after a draft session is created. If the
// session is still a draft (never promoted to a real submission), hard-delete
// it and its entire graph. If it was promoted (isDraft flipped to false) or
// already removed, do nothing.
export const deleteDraftSessionIfStillDraft = internalMutation({
  args: sessionIdArgs,
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return
    if (session.deletedAt !== undefined) return
    if (session.isDraft !== true) return
    await deleteSessionGraph(ctx, args.sessionId, { hardDeleteSession: true })
  },
})

/**
 * Periodic cleanup: mark sessions stuck in `queued` or `running` status for
 * longer than STUCK_SESSION_TIMEOUT_MS as `failed`. The VPS generation
 * handler normally completes within minutes; anything older has likely
 * crashed or lost its worker. Intended to be called from a cron job.
 */
export const cleanupStuckSessions = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - STUCK_SESSION_TIMEOUT_MS
    // These are the in-flight statuses in the schema's generationStatus union.
    // 'running' is not one of them, so the previous list silently matched only
    // 'queued' and never cleaned up a session stuck mid-generation.
    const stuckStatuses = ['queued', 'validating', 'streaming'] as const
    let cleaned = 0

    for (const status of stuckStatuses) {
      const stuck = await ctx.db
        .query('sessions')
        .withIndex('by_status_updatedAt', (index) =>
          index.eq('status', status).lt('updatedAt', cutoff),
        )
        .take(100)

      for (const session of stuck) {
        if (session.deletedAt !== undefined) continue
        await ctx.db.patch(session._id, {
          status: 'failed',
          updatedAt: Date.now(),
        })
        await ctx.db.insert('generationEvents', {
          sessionId: session._id,
          eventType: 'error',
          message: 'Generation timed out (stuck session cleanup)',
          createdAt: Date.now(),
        })
        cleaned++
      }
    }

    return { cleaned }
  },
})

export const IP_HASH_TTL_MS = 90 * 24 * 60 * 60 * 1000
const IP_HASH_RETENTION_BATCH_SIZE = 100

/**
 * Clears session IP hashes after their 90-day retention period. Pagination is
 * scheduled as a chain so each transaction stays within Convex limits even
 * when many historical sessions are eligible for redaction.
 */
export const clearExpiredClientIpHashes = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const cutoff = Date.now() - IP_HASH_TTL_MS
    const page = await ctx.db
      .query('sessions')
      .withIndex('by_createdAt', (index) => index.lt('createdAt', cutoff))
      .paginate({
        cursor: args.cursor ?? null,
        numItems: IP_HASH_RETENTION_BATCH_SIZE,
      })

    let cleared = 0
    for (const session of page.page) {
      if (session.clientIpHash === undefined) continue
      await ctx.db.patch(session._id, { clientIpHash: undefined })
      cleared++
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.sessions.clearExpiredClientIpHashes,
        { cursor: page.continueCursor },
      )
    }

    return { cleared, hasMore: !page.isDone }
  },
})

export const upsertGenerationTask = internalMutation({
  args: upsertGenerationTaskArgs,
  handler: async (ctx, args) => {
    await upsertTask(ctx, args.sessionId, args.task, args.order, Date.now())
  },
})

export const upsertGeneratedModule = internalMutation({
  args: upsertGeneratedModuleArgs,
  handler: async (ctx, args) => {
    await upsertGeneratedModuleRecord(ctx, {
      sessionId: args.sessionId,
      moduleKey: args.moduleKey,
      source: args.source,
      status: args.status,
      now: Date.now(),
    })
  },
})

/**
 * Operator repair of one stored page, run with the deploy key after a
 * deterministic page repair ships (stuck preloader, unloaded Tailwind, dead or
 * blocked controls). Compare-and-swap: writes only while the stored page still
 * equals `expectedSource`, so an owner's edit made since the repair was
 * planned always wins. The homepage's current preview row mirrors its source
 * and is patched with it when it still mirrors `expectedSource`; the edited
 * session's exports are then rebuilt so published copies follow. Not a new
 * preview version: the site is the same site, repaired, not a user edit.
 */
export const repairPageSourceInternal = internalMutation({
  args: {
    sessionId: v.id('sessions'),
    moduleKey: v.string(),
    source: v.string(),
    expectedSource: v.string(),
  },
  returns: v.object({ patched: v.boolean(), previewPatched: v.boolean() }),
  handler: async (ctx, args) => {
    const module = await ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', args.sessionId).eq('moduleKey', args.moduleKey),
      )
      .first()
    if (module === null || module.source !== args.expectedSource)
      return { patched: false, previewPatched: false }
    const now = Date.now()
    await ctx.db.patch(module._id, { source: args.source, updatedAt: now })
    await scheduleSiteCssCompile(ctx, args.source)
    if (args.moduleKey !== 'home')
      return { patched: true, previewPatched: false }
    const session = await ctx.db.get(args.sessionId)
    const version = session?.previewVersion
    if (version === undefined || version < 1)
      return { patched: true, previewPatched: false }
    const preview = await ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', args.sessionId).eq('version', version),
      )
      .first()
    if (preview === null || preview.generatedSource !== args.expectedSource)
      return { patched: true, previewPatched: false }
    await ctx.db.patch(preview._id, { generatedSource: args.source })
    await scheduleEditedSessionExportAutomation(ctx, {
      sessionId: args.sessionId,
      previewVersion: version,
    })
    return { patched: true, previewPatched: true }
  },
})

export const addGenerationEvent = internalMutation({
  args: addGenerationEventArgs,
  handler: async (ctx, args) => {
    await addGenerationProgressEvent(ctx, {
      sessionId: args.sessionId,
      eventType: args.eventType,
      message: args.message,
      previewVersion: args.previewVersion,
      now: Date.now(),
    })
  },
})

export const setPreferredLanguageInternal = internalMutation({
  args: {
    sessionId: v.id('sessions'),
    preferredLanguage: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return
    if (
      typeof session.preferredLanguage === 'string' &&
      session.preferredLanguage === args.preferredLanguage
    ) {
      return
    }
    await ctx.db.patch(args.sessionId, {
      preferredLanguage: args.preferredLanguage,
      updatedAt: Date.now(),
    })
  },
})

export const setSarvamConsumptionInternal = internalMutation({
  args: {
    sessionId: v.id('sessions'),
    charsProcessed: v.number(),
    requestCount: v.number(),
    costInr: v.number(),
  },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return
    await ctx.db.patch(args.sessionId, {
      sarvamConsumption: {
        charsProcessed: args.charsProcessed,
        requestCount: args.requestCount,
        costInr: args.costInr,
      },
      updatedAt: Date.now(),
    })
  },
})

// ── VPS generation: public functions ─────────────────────────────────────
// The VPS runs the engine (warm Node process) and writes results back to
// Convex via these public functions. Each verifies session ownership via
// anonymousOwnerSecret or admin auth.

/**
 * Returns the raw session document to the generation worker.
 *
 * The document carries credentials and PII — `anonOwnerSecretHash` (the
 * anonymous owner's credential), `clientIpHash`, `anonymousClientIdHash`,
 * `ownerEmail` and `ownerName`. Only a caller holding the server secret gets
 * those; everyone else gets the same document with them stripped, so a browser
 * calling this query directly cannot harvest them.
 *
 * The public (non-server-secret) response additionally redacts the six fields
 * named by PRODUCT-SPEC.md §Security — Identity & Secrets ("Session field
 * redaction"): `cost`, `medusaConfig`, `workspace`, `isPrivate`,
 * `designReferenceNotes`, and `designReferenceFingerprint`. The generation
 * worker still receives them via the server-secret path because its engine
 * brief reads `designReferenceNotes` directly from this document.
 */
export const getGenerationSessionPublic = query({
  args: { ...sessionIdArgs, secret: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null || session.deletedAt !== undefined) return null
    const canRead = await canReadPrivateSession(ctx, session)
    if (!canRead) return null
    if (matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      return session
    }
    const {
      anonOwnerSecret: _anonOwnerSecret,
      anonOwnerSecretHash: _anonOwnerSecretHash,
      anonymousClientIdHash: _anonymousClientIdHash,
      clientIpHash: _clientIpHash,
      ownerEmail: _ownerEmail,
      ownerName: _ownerName,
      userId: _userId,
      cost: _cost,
      medusaConfig: _medusaConfig,
      workspace: _workspace,
      isPrivate: _isPrivate,
      designReferenceNotes: _designReferenceNotes,
      designReferenceFingerprint: _designReferenceFingerprint,
      generationAttemptCount: _generationAttemptCount,
      promptCacheKey: _promptCacheKey,
      generationStartedAt: _generationStartedAt,
      ...redacted
    } = session
    return redacted
  },
})

/**
 * Server-only: resolve a user's display name and email from their most recent
 * session. Used by webhook handlers (Stripe/Razorpay) that have a userId but
 * no Clerk auth context — the session record carries `ownerName` and
 * `ownerEmail` populated at creation time from the Clerk JWT.
 */
export const getUserInfoByUserIdPublic = query({
  args: { userId: v.string(), secret: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      return { userName: undefined, userEmail: undefined }
    }
    const session = await ctx.db
      .query('sessions')
      .withIndex('by_userId', (index) => index.eq('userId', args.userId))
      .order('desc')
      .first()
    if (session === null || session.deletedAt !== undefined) {
      return { userName: undefined, userEmail: undefined }
    }
    return {
      userName: session.ownerName,
      userEmail: session.ownerEmail,
    }
  },
})

async function assertGenerationOwnership(
  ctx: MutationCtx,
  sessionId: Id<'sessions'>,
  anonymousOwnerSecret?: string,
): Promise<void> {
  const session = await ctx.db.get(sessionId)
  if (session === null || session.deletedAt !== undefined) {
    throw new ConvexError({ code: 'NOT_FOUND', message: 'Session not found' })
  }
  const isOwner = await isSessionOwner(ctx, session, anonymousOwnerSecret)
  if (!isOwner) {
    const isAdmin = await isUserAdmin(ctx)
    if (!isAdmin) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Not authorized to modify this session',
      })
    }
  }
}

export const markGenerationStartedPublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const result: MarkSessionGenerationStartedResult =
      await markSessionGenerationStarted(ctx, args.sessionId, Date.now(), {
        failIfStillStreaming: internal.sessions.failIfStillStreaming,
      })
    return result
  },
})

export const addGenerationEventPublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    eventType: v.string(),
    message: v.optional(v.string()),
    previewVersion: v.optional(v.number()),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    await addGenerationProgressEvent(ctx, {
      sessionId: args.sessionId,
      eventType: args.eventType,
      message: args.message,
      previewVersion: args.previewVersion,
      now: Date.now(),
    })
  },
})

/**
 * The generation server publishes the retrieved stock-photo URLs as soon as
 * media lookup resolves — long before the homepage HTML exists — so the intro
 * loader can fade the real planned images into its mock frame and chips.
 */
export const setGenerationIntroImagesPublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    imageUrls: v.array(v.string()),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const urls = args.imageUrls
      .filter(
        (url): url is string =>
          typeof url === 'string' &&
          url.length <= 2000 &&
          /^https:\/\/[^\s"'<>\\]+$/.test(url),
      )
      .slice(0, 12)
    await ctx.db.patch(args.sessionId, { introImageUrls: urls })
    return { ok: true }
  },
})

export const recordGenerationRetryEventPublic = mutation({
  args: generationRetryEventArgs,
  handler: async (ctx, args) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.serverSecret,
      'Generation retry events can only be recorded by the generation server.',
    )
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    return await recordOperationalGenerationEvent(
      ctx,
      {
        sessionId: args.sessionId,
        eventType: 'generation_retrying',
        message: 'Generation retrying after an operational error',
        eventId: args.eventId,
        attempt: args.attempt,
        attemptLimit: args.attemptLimit,
        remainingAttempts: args.remainingAttempts,
        classification: args.classification,
        error: args.error,
        model: args.modelId,
        provider: args.provider,
        retryDelayMs: args.retryDelayMs,
        phase: args.phase,
        subject: args.subject,
      },
      sessionInternalReferences.sendOperationalNotification,
    )
  },
})

export const upsertGeneratedModulePublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    moduleKey: v.string(),
    source: v.string(),
    status: v.optional(taskStatus),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    await upsertGeneratedModuleRecord(ctx, {
      sessionId: args.sessionId,
      moduleKey: args.moduleKey,
      source: args.source,
      status: args.status,
      now: Date.now(),
    })
  },
})

export const completeGenerationPublic = mutation({
  args: completeGenerationArgs,
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    return completeGeneratedSession(ctx, {
      sessionId: args.sessionId,
      siteSpecJson: args.siteSpecJson,
      generatedSource: args.generatedSource,
      compositionSpecJson: args.compositionSpecJson,
      pendingSiteRoutes: args.pendingSiteRoutes,
      tasks: args.tasks,
      elapsed: args.elapsed,
      cost: args.cost,
      provider: args.provider,
      usage: args.usage,
      now: Date.now(),
      triggerThumbnailGeneration:
        sessionInternalReferences.triggerThumbnailGeneration,
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
    })
  },
})

/**
 * Generation's last step once its subpages settle: every page's CURRENT
 * source is recompiled against the pages that actually persisted (so the
 * homepage loses links to a subpage that failed, even if the user edited it
 * meanwhile), the planned routes stop counting as pages, and exports are
 * rebuilt so they ship the subpages too.
 */
export const settleSiteNavigationPublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const settled = await settleSiteNavigation(ctx, args.sessionId, Date.now())
    const session = await ctx.db.get(args.sessionId)
    if (session?.previewVersion !== undefined && session.previewVersion > 0)
      await scheduleEditedSessionExportAutomation(ctx, {
        sessionId: args.sessionId,
        previewVersion: session.previewVersion,
      })
    return settled
  },
})

export const failGenerationPublic = mutation({
  args: failGenerationArgs,
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    return failGeneratedSession(ctx, {
      sessionId: args.sessionId,
      message: args.message,
      elapsed: args.elapsed,
      now: Date.now(),
      sendOperationalNotification:
        sessionInternalReferences.sendOperationalNotification,
      sendGenerationFailedNotification:
        sessionInternalReferences.sendGenerationFailedNotification,
    })
  },
})

export const getGenerationView = query({
  args: generationViewArgs,
  handler: async (ctx, args) => {
    const view = await loadGenerationView(ctx, args)
    return view === null
      ? null
      : {
          ...view,
          session: await redactForeignSessionOwnerId(ctx, view.session),
        }
  },
})

/**
 * Slim half of getGenerationView for live subscriptions: session + tasks +
 * events + model. These are the fields that tick during an active generation.
 * Subscribing here re-runs on progress writes WITHOUT re-reading the fat
 * preview/module/spec docs — the split that removes most of this endpoint's
 * Database I/O. Fat fields live in getGenerationArtifacts; the full view
 * stays for server-side callers that need everything in one shot.
 */
export const getGenerationProgress = query({
  args: generationViewArgs,
  handler: async (ctx, args) => {
    const view = await loadGenerationProgress(ctx, args)
    return view === null
      ? null
      : {
          ...view,
          session: await redactForeignSessionOwnerId(ctx, view.session),
        }
  },
})

/**
 * Fat half of getGenerationView: preview/module/spec/aiModule docs (~100s of
 * KB each). Re-runs only when those artifact docs change — i.e. when a new
 * preview version lands — not on every progress event.
 */
export const getGenerationArtifacts = query({
  args: generationViewArgs,
  handler: async (ctx, args) => loadGenerationArtifacts(ctx, args),
})

/**
 * Recent prompt-driven edit history for a session (instructions only, no
 * edited source) so consecutive AI edits can iterate coherently instead of
 * re-deriving intent from a single prompt against an already-edited artifact.
 * Gated by private-session ownership exactly like getGenerationView.
 */
export const getRecentPromptEdits = query({
  args: recentPromptEditsArgs,
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (
      session === null ||
      session.deletedAt !== undefined ||
      !(await canReadPrivateSession(ctx, session))
    ) {
      return []
    }
    const edits = await ctx.db
      .query('edits')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('desc')
      .take(Math.min(Math.max(args.limit ?? 6, 1), 20))
    // Newest-first, but only surface instructions that carry a real editing
    // intent (the AI inline-edit batch sets instruction on every command).
    return edits
      .filter((edit) => edit.instruction && edit.instruction.trim().length > 0)
      .slice(0, Math.min(Math.max(args.limit ?? 6, 1), 20))
      .map((edit) => ({
        instruction: edit.instruction as string,
        previewVersion: edit.previewVersion,
        editType: edit.editType,
        createdAt: edit.createdAt,
      }))
  },
})

export const persistSubpagePublic = mutation({
  args: persistSubpageArgs,
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    await upsertGeneratedModuleRecord(ctx, {
      sessionId: args.sessionId,
      moduleKey: args.moduleKey,
      source: args.source,
      now: Date.now(),
    })
    return { ok: true }
  },
})

/**
 * Public entry for the cost reconciliation. Guarded by the same anonymous
 * owner secret as persistSubpagePublic, and it may only ever RAISE a stored
 * cost that is still the homepage-stage figure — a client cannot invent a
 * cheaper number for its own generation.
 */
export const finalizeGenerationCostPublic = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
    settledCost: v.number(),
    model: v.optional(v.string()),
    provider: v.optional(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    cachedInputTokens: v.optional(v.number()),
    reasoningTokens: v.optional(v.number()),
    usageSource: v.optional(
      v.union(v.literal('provider'), v.literal('estimated')),
    ),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const session = await ctx.db.get(args.sessionId)
    const stored = session?.cost ?? 0
    // reconciliation only ever adds the subpage/heal tail that was missing;
    // a lower or equal figure means nothing settled and is ignored
    if (!isFinite(args.settledCost) || args.settledCost <= stored) {
      return { ok: false as const, reason: 'not_an_increase', stored }
    }
    await ctx.db.patch(args.sessionId, { cost: args.settledCost })
    const rows = await ctx.db
      .query('usageMetrics')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', args.sessionId))
      .collect()
    for (const row of rows) {
      if (row.eventType === 'generation_settled') continue
      await ctx.db.patch(row._id, {
        eventType: 'generation_settled',
        cost: args.settledCost,
        model: args.model ?? row.model,
        provider: args.provider ?? row.provider,
        inputTokens: args.inputTokens ?? row.inputTokens,
        outputTokens: args.outputTokens ?? row.outputTokens,
        cachedInputTokens: args.cachedInputTokens ?? row.cachedInputTokens,
        reasoningTokens: args.reasoningTokens ?? row.reasoningTokens,
        usageSource: args.usageSource ?? row.usageSource,
      })
    }
    // Correct the already-sent Slack notification in place. It edits only the
    // Cost value inside the blocks that were sent; if anything is missing or
    // unexpected it is skipped rather than degrading the message.
    const costStr = `$${args.settledCost.toFixed(4)}`
    const note = session?.slackNotification
    if (note?.ts) {
      try {
        const result = await updateSentNotificationCost(
          note.ts,
          note.blocks,
          args.settledCost,
        )
        if (!result.sent) {
          console.warn('slack_cost_correction_skipped', result.reason)
        }
      } catch (e) {
        console.warn('slack_cost_correction_failed', String(e))
      }
    }
    return { ok: true as const, cost: args.settledCost, costStr }
  },
})

/**
 * Persist the exact Slack payload that announced this generation so the cost
 * line can later be corrected in place. Stores what was actually sent — it
 * never constructs or edits notification content here.
 */
export const storeGenerationSlackNotification = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
    ts: v.string(),
    blocks: v.any(),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    await ctx.db.patch(args.sessionId, {
      slackNotification: { ts: args.ts, blocks: args.blocks },
    })
    return { ok: true }
  },
})

/**
 * Persist the LLM vision judge's verdict on a generated preview screenshot.
 * Priced at store time from the `modelPricing` catalog — the winning rates
 * are snapshotted onto the row so later catalog edits never rewrite history.
 * Returns the computed cost so the caller can report it in Slack without a
 * second read.
 */
export const storeLlmVisionJudge = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
    provider: v.string(),
    model: v.string(),
    score: v.number(),
    findings: v.array(
      v.object({
        directive: v.string(),
        verdict: v.union(
          v.literal('pass'),
          v.literal('warn'),
          v.literal('fail'),
        ),
        detail: v.string(),
      }),
    ),
    suggestion: v.string(),
    promptTokens: v.number(),
    completionTokens: v.number(),
  },
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const price = await priceModelCall(ctx, {
      model: args.model,
      promptTokens: args.promptTokens,
      completionTokens: args.completionTokens,
    })
    await ctx.db.insert('llmVisionJudges', {
      sessionId: args.sessionId,
      provider: args.provider,
      model: args.model,
      score: Math.max(0, Math.min(10, args.score)),
      findings: args.findings,
      suggestion: args.suggestion,
      promptTokens: args.promptTokens,
      completionTokens: args.completionTokens,
      costUsd: price?.costUsd,
      inputPer1M: price?.inputPer1M,
      outputPer1M: price?.outputPer1M,
      createdAt: Date.now(),
    })
    return { ok: true, costUsd: price?.costUsd ?? null }
  },
})

export const getSubpage = query({
  args: getSubpageArgs,
  handler: async (ctx, args) => {
    const sessionId = await resolveGenerationViewSessionId(ctx, args)
    if (sessionId === null) return null

    // Its siblings `getGenerationView` and `getEventStream` both run the
    // private-session gate; this one skipped it, so a private generation's
    // subpage source could be read by anyone who knew the id or the
    // deployment slug (`resolveGenerationViewSessionId` accepts both).
    const session = await ctx.db.get(sessionId)
    if (session === null) return null
    if (!(await canReadPrivateSession(ctx, session))) return null

    const module = await ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', sessionId).eq('moduleKey', args.moduleKey),
      )
      .first()
    if (!module) return null
    return { moduleKey: module.moduleKey, source: module.source }
  },
})

/**
 * One page of a finished site, as `/api/site-doc` builds its document from it.
 * Same private-session gate as `getSubpage`.
 */
export const getSiteDocumentSource = query({
  args: getSubpageArgs,
  handler: async (ctx, args) => loadSiteDocumentSource(ctx, args),
})

/**
 * Whether a session's homepage is renderable yet (see `loadSessionPagePhase`).
 * Server-only: the `/generate/<id>` server function subscribes to it (one
 * shared websocket on the app host) to hold the page's Suspense boundary
 * until the page exists. It is read without the visitor's identity, so it is
 * gated by the shared server secret rather than the private-session check;
 * the secret never leaves the app server.
 */
export const getSessionPagePhase = query({
  args: { lookup: v.string(), serverSecret: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.serverSecret)
    return loadSessionPagePhase(ctx, { lookup: args.lookup })
  },
})

/**
 * Every page module of a site (home + subpages) for the site editor. Same
 * private-session gate as `getSubpage`, which already serves each page.
 */
export const getSitePages = query({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return null
    if (!(await canReadPrivateSession(ctx, session))) return null
    return listSessionPageModules(ctx, args.sessionId)
  },
})

export const getEventStream = query({
  args: eventStreamArgs,
  handler: async (ctx, args) => {
    const stream = await loadSessionEventStream(ctx, args)
    return stream === null
      ? null
      : {
          ...stream,
          session: await redactForeignSessionOwnerId(ctx, stream.session),
        }
  },
})

export const getSessionApiResponse = query({
  args: lookupArgs,
  handler: async (ctx, args) => loadSessionApiResponse(ctx, args.lookup),
})

export const getWorkspace = query({
  args: sessionIdArgs,
  handler: async (ctx, args) => {
    const workspace = await loadSessionWorkspace(ctx, args.sessionId)
    return workspace === null
      ? null
      : {
          ...workspace,
          session: await redactForeignSessionOwnerId(ctx, workspace.session),
        }
  },
})

export const getSessionReadiness = query({
  args: sessionReadinessArgs,
  handler: async (ctx, args) => {
    const lookup = args.lookup ?? args.sessionId
    if (lookup === undefined) return null
    const readiness = await loadSessionReadiness(ctx, lookup)
    return readiness === null
      ? null
      : {
          ...readiness,
          session: await redactForeignSessionOwnerId(ctx, readiness.session),
        }
  },
})

export const getPublicPreview = query({
  args: lookupArgs,
  handler: async (ctx, args) => loadPublicPreview(ctx, args.lookup),
})

export const publishPreview = mutation({
  args: publishPreviewArgs,
  handler: (ctx, args) =>
    publishSessionPreview(ctx, {
      ...args,
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
    }),
})

export const prepareLakebedDeploymentForPublish = query({
  args: publishPreviewArgs,
  handler: (ctx, args) => prepareLakebedSessionDeployment(ctx, args),
})

export const recordLakebedDeploymentSuccess = internalMutation({
  args: lakebedDeploymentSuccessArgs,
  handler: (ctx, args) => recordLakebedSessionDeploymentSuccess(ctx, args),
})

export const recordLakebedDeploymentFailure = internalMutation({
  args: lakebedDeploymentFailureArgs,
  handler: (ctx, args) => recordLakebedSessionDeploymentFailure(ctx, args),
})

export const getLakebedDeploymentUpdateTarget = internalQuery({
  args: sessionIdArgs,
  handler: (ctx, args) =>
    loadLakebedDeploymentUpdateTarget(ctx, args.sessionId),
})

// Public wrappers for Ship Fast server-side deploy (esbuild can't run on Convex).
//
// SECURITY: "public wrapper" means "open internet endpoint" — `VITE_CONVEX_URL`
// is in the browser bundle. This one returns `lakebedClaimUrl`, which is a
// bearer token that lets its holder overwrite an already-published deploy, and
// it used to return it for ANY session with no auth at all. The claim URL is
// genuinely required by the deploy route (it is how an existing deploy is
// updated in place), so it cannot simply be dropped from the payload — instead
// the whole function is now server-only via the shared server secret, so no
// browser can reach it. The internal twin above is for in-Convex callers.
export const getLakebedDeploymentTarget = query({
  args: { ...lookupArgs, secret: v.optional(v.string()) },
  handler: (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) return null
    return loadLakebedDeploymentUpdateTarget(ctx, sessionId)
  },
})

// SECURITY: this writes the deployment row (url, deployId, claimUrl) for a
// caller-supplied session and previously only checked that the session
// existed, so anyone could repoint another user's published deployment at
// their own Lakebed deploy. Server-only.
export const recordLakebedDeploySuccess = mutation({
  args: {
    ...lakebedDeploymentSuccessArgs,
    sessionId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const sessionId = ctx.db.normalizeId('sessions', args.sessionId)
    if (sessionId === null) throw new Error('Session not found')
    return recordLakebedSessionDeploymentSuccess(ctx, { ...args, sessionId })
  },
})

export const completeGeneration = internalAction({
  args: completeGenerationArgs,
  handler: async (ctx, args) => {
    const result: CompleteGenerationActionResult = await ctx.runAction(
      sessionInternalReferences.completeGenerationNode,
      args,
    )
    return result
  },
})

export const completeGenerationInternal = internalMutation({
  args: completeGenerationArgs,
  handler: async (ctx, args) => {
    const now = Date.now()

    return completeGeneratedSession(ctx, {
      sessionId: args.sessionId,
      siteSpecJson: args.siteSpecJson,
      generatedSource: args.generatedSource,
      compositionSpecJson: args.compositionSpecJson,
      pendingSiteRoutes: args.pendingSiteRoutes,
      tasks: args.tasks,
      elapsed: args.elapsed,
      cost: args.cost,
      provider: args.provider,
      usage: args.usage,
      now,
      triggerThumbnailGeneration:
        sessionInternalReferences.triggerThumbnailGeneration,
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
    })
  },
})

export const failGeneration = internalMutation({
  args: failGenerationArgs,
  handler: async (ctx, args) => {
    return failGeneratedSession(ctx, {
      sessionId: args.sessionId,
      message: args.message,
      elapsed: args.elapsed,
      now: Date.now(),
      sendOperationalNotification:
        sessionInternalReferences.sendOperationalNotification,
      sendGenerationFailedNotification:
        sessionInternalReferences.sendGenerationFailedNotification,
    })
  },
})

export const claimAnonymous = mutation({
  args: claimAnonymousArgs,
  handler: (ctx, args) => claimAnonymousSession(ctx, args),
})

// Link all of a caller's anonymous sessions (by anonymousClientIdHash) to their
// signed-in userId. Called once on sign-in so /mine and ownership follow the
// user across the anon→authenticated transition. Idempotent.
export const claimAnonymousSessionsByClientIdMutation = mutation({
  args: claimAnonymousByClientIdArgs,
  handler: (ctx, args) => claimAnonymousSessionsByClientId(ctx, args),
})

// Link the caller's own guest sessions (same server-derived clientIpHash AND
// same browser anonymousClientId) to their signed-in userId. The clientIpHash
// is derived by the /api/claim-anon-sessions HTTP route (unforgeable). Used for
// /mine ownership across the anon→authenticated transition. Idempotent.
export const claimAnonymousSessionsByIpMutation = mutation({
  args: claimAnonymousByIpArgs,
  handler: (ctx, args) => claimAnonymousSessionsByIp(ctx, args),
})

export const createExport = mutation({
  args: ownedExportArgs,
  handler: (ctx, args) => createSessionExport(ctx, args),
})

export const createExportByLookup = mutation({
  args: ownedExportLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return createSessionExport(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
  },
})

export const ensureExportArtifactByLookup = mutation({
  args: ownedExportLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return ensureExportArtifactBuild(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
      generatorRevision: exportGeneratorRevision(args.target),
    })
  },
})

export const recordGitHubExportRepositoryByLookup = mutation({
  args: githubExportRepositoryLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return recordGitHubExportRepository(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      repoUrl: args.repoUrl,
    })
  },
})

export const getExport = query({
  args: exportRecordArgs,
  handler: async (ctx, args) =>
    (await canReadSessionById(ctx, args.sessionId))
      ? loadExportRecord(
          ctx,
          args.sessionId,
          args.target,
          await isUserAdmin(ctx),
        )
      : null,
})

export const getExportTargets = query({
  args: lookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    return sessionId === null || !(await canReadSessionById(ctx, sessionId))
      ? {
          sessionId: args.lookup,
          previewReady: false,
          isPrivate: null,
          targets: [],
        }
      : loadSessionExportTargets(ctx, sessionId)
  },
})

// Pro + ownership gate for the /api/translate HTTP endpoint. The HTTP handler
// calls this with the caller's Clerk token (setAuth) + anonymousOwnerSecret to
// verify the caller owns the session AND has an active Pro subscription (or
// admin / paywall-disabled bypass) before spending LLM money on translation.
export const checkTranslationEntitlementQuery = query({
  args: ownedSessionArgs,
  handler: async (ctx, args) =>
    checkTranslationEntitlement(ctx, {
      sessionId: args.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    }),
})

// Ownership + entitlement gate for the /api/sessions/$sessionId/section-edit
// HTTP endpoint (AI refinements). The HTTP handler calls this with the
// caller's Clerk token (setAuth, when signed in) + anonymousOwnerSecret
// before spending LLM money. Pro (or admin / paywall-disabled bypass) is
// unlimited; any other owner, anonymous or signed in, has one refinement per
// generated site (`checkAiRefinementEntitlement`). The authoritative, atomic
// check is `reserveInlineEditBudget`.
export const checkInlineEditEntitlementQuery = query({
  args: ownedSessionArgs,
  handler: async (ctx, args) => {
    const { allowed, code, message } = await checkAiRefinementEntitlement(ctx, {
      sessionId: args.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
    return { allowed, code, ...(message === undefined ? {} : { message }) }
  },
})

type SessionOwnershipResult = {
  allowed: boolean
  code: 'ok' | 'not_found' | 'auth_required' | 'forbidden'
}

/**
 * Ownership-only verdict for operational controls. Unlike editing/export
 * entitlements, this never depends on subscription state.
 */
export const getSessionOwnership = query({
  args: ownedSessionArgs,
  returns: v.object({
    allowed: v.boolean(),
    code: v.union(
      v.literal('ok'),
      v.literal('not_found'),
      v.literal('auth_required'),
      v.literal('forbidden'),
    ),
  }),
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)
    if (session === null || session.deletedAt !== undefined) {
      return {
        allowed: false,
        code: 'not_found',
      } satisfies SessionOwnershipResult
    }
    if (
      areExportPaywallsDisabled() ||
      (await isUserAdmin(ctx)) ||
      (await isSessionOwner(ctx, session, args.anonymousOwnerSecret))
    ) {
      return { allowed: true, code: 'ok' } satisfies SessionOwnershipResult
    }
    const identity = await ctx.auth.getUserIdentity()
    return {
      allowed: false,
      code: identity === null ? 'auth_required' : 'forbidden',
    } satisfies SessionOwnershipResult
  },
})

/**
 * The same verdict, for the UI. Editing surfaces need the grace countdown to
 * warn *before* the window closes; without it the first signal a lapsed
 * customer gets is an edit that silently stops working.
 */
/**
 * The generated site's AI refinement allowance for its owner's UI: unlimited
 * for Pro, otherwise one per site and how much of it is left. `null` for a
 * caller who may not refine the site.
 */
export const getRefinementAllowance = query({
  args: ownedSessionArgs,
  handler: async (ctx, args) =>
    describeRefinementAllowance(ctx, {
      sessionId: args.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    }),
})

export const getEditingEntitlement = query({
  args: ownedSessionArgs,
  handler: async (ctx, args) =>
    checkEditingEntitlement(ctx, {
      sessionId: args.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    }),
})

/**
 * Read-only badge entitlement for the dashboard / gallery live preview.
 * Returns `{ includeBadge: true }` when the session owner has no active
 * subscription and the paywall is not disabled — the same check the
 * deployment path uses (`resolveDeploymentBadgeEntitlement`). The badge
 * is a branding decision, not sensitive data (it's already visible on
 * deployed sites), so no ownership gate is required.
 */
export const getSessionBadgeEntitlement = query({
  args: {
    // A session id or any other lookup the preview routes use (deployment
    // slug, export / preview id): a published subdomain's frame mounts with
    // its slug before the generation view resolves the session id.
    sessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const sessionId = await resolveGenerationViewSessionId(ctx, {
      lookup: args.sessionId,
    })
    const session = sessionId === null ? null : await ctx.db.get(sessionId)
    if (session === null) return { includeBadge: false }
    const includeBadge = await resolveDeploymentBadgeEntitlement(
      ctx,
      session.userId ?? undefined,
    )
    const latestCompletion = await ctx.db
      .query('generationEvents')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', session._id),
      )
      .filter((query) => query.eq(query.field('eventType'), 'run_completed'))
      .order('desc')
      .first()

    return {
      includeBadge,
      buildDurationMs: latestCompletion?.elapsedMs,
    }
  },
})

export const getDeploymentStatusByLookup = query({
  args: lookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    return sessionId === null || !(await canReadSessionById(ctx, sessionId))
      ? null
      : loadDeploymentStatus(ctx, sessionId)
  },
})

export const publishPreviewByLookup = mutation({
  args: publishPreviewLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return publishSessionPreview(ctx, {
      sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      requestedSlug: args.requestedSlug,
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
    })
  },
})

export const getOwnedExportArtifactDownload = query({
  args: ownedExportArgs,
  handler: (ctx, args) => loadOwnedExportArtifactDownload(ctx, args),
})

export const getOwnedExportArtifactDownloadByLookup = query({
  args: ownedExportLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new ConvexError({
        code: 'NOT_FOUND',
        message: 'Session not found',
      })
    }
    return loadOwnedExportArtifactDownload(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
  },
})

export const getOwnedExportBuildInputByLookup = query({
  args: ownedExportLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return loadOwnedExportBuildInput(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
  },
})

export const getOwnedExportForGitHubPush = query({
  args: ownedExportArgs,
  handler: (ctx, args) => loadOwnedExportForGitHubPush(ctx, args),
})

export const getOwnedExportForGitHubPushByLookup = query({
  args: ownedExportLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return loadOwnedExportForGitHubPush(ctx, {
      sessionId,
      target: args.target,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
  },
})

export const prepareExportArtifactBuildInput = internalQuery({
  args: exportArtifactBuildArgs,
  handler: (ctx, args) => prepareExportArtifactBuild(ctx, args),
})

export const getHtmlSourceForGallery = query({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, args) => {
    const preview = await ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .order('desc')
      .first()
    if (!preview) return null

    const session = await ctx.db.get(args.sessionId)
    if (!session) return null

    // The gallery only ever renders publicly-visible generations. Without
    // these two checks this query handed out the full HTML source of private
    // and soft-deleted sessions to any unauthenticated caller.
    // `canReadPrivateSession` covers both (`deletedAt` and `isPrivate`) and
    // still lets an owner/admin through.
    if (!(await canReadPrivateSession(ctx, session))) return null

    // Load edits + cached translations so the server-side preparation
    // function (prepareSessionRender) can bake them into the source.
    const edits = await ctx.db
      .query('edits')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', args.sessionId),
      )
      .collect()

    const rawHtmlSource =
      preview.generatedSource?.trim() || preview.html?.trim() || ''
    const translations = await loadCachedTranslationsForSource(
      ctx,
      session.preferredLanguage,
      rawHtmlSource,
      args.sessionId,
    )

    return {
      htmlSource: rawHtmlSource,
      siteSpecJson: preview.siteSpecJson ?? null,
      compositionSpecJson: preview.compositionSpecJson ?? null,
      prompt: session.prompt ?? '',
      themeOverride: session.themeOverride ?? null,
      themeMode: session.themeMode ?? null,
      selectedBrandLogo: session.selectedBrandLogo ?? null,
      edits,
      translations,
    }
  },
})

export const markExportArtifactBuildStarted = internalMutation({
  args: exportArtifactBuildArgs,
  handler: (ctx, args) =>
    markExportArtifactBuilding(ctx, {
      ...args,
      stallExportArtifactBuild:
        sessionInternalReferences.stallExportArtifactBuild,
    }),
})

export const recordExportArtifactBuildReady = internalMutation({
  args: exportArtifactReadyArgs,
  handler: (ctx, args) => recordExportArtifactReady(ctx, args),
})

export const updateExportArtifactProgress = internalMutation({
  args: exportArtifactProgressArgs,
  handler: (ctx, args) => updateExportArtifactBuildProgress(ctx, args),
})

export const recordExportArtifactBuildFailure = internalMutation({
  args: exportArtifactFailureArgs,
  handler: (ctx, args) => recordExportArtifactFailure(ctx, args),
})

export const markExportArtifactBuildStalled = internalMutation({
  args: exportArtifactStalledArgs,
  handler: (ctx, args) => recordExportArtifactStalled(ctx, args),
})

export const rebuildEditedSessionExports = internalMutation({
  args: editedSessionExportRebuildArgs,
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId)

    if (session === null || session.previewVersion !== args.previewVersion) {
      return { status: 'stale' }
    }

    await queueSessionExportArtifactBuilds(ctx, {
      sessionId: args.sessionId,
      previewVersion: args.previewVersion,
      isPrivate: session.isPrivate,
      now: Date.now(),
      buildExportArtifact: sessionInternalReferences.buildExportArtifact,
      autoDeployPublic: false,
    })

    return { status: 'queued' }
  },
})

export const createEdit = mutation({
  args: createEditArgs,
  handler: async (ctx, args) => {
    const result = await createSessionEdit(ctx, args)
    if (result.saved) {
      await scheduleEditedSessionExportAutomation(ctx, {
        sessionId: result.sessionId,
        previewVersion: result.previewVersion,
      })
      const session = await ctx.db.get(result.sessionId)
      if (session?.updatedAt !== undefined) {
        await scheduleThumbnailRegeneration(ctx, {
          sessionId: result.sessionId,
          updatedAt: session.updatedAt,
        })
      }
    }
    return result
  },
})

// Fork a session the caller does not own into a fresh copy they DO own, then
// optionally re-apply the edit that triggered the fork. Used by the inline
// editor: when createEdit throws FORBIDDEN, the client forks here and lands the
// user on their own editable copy with the change already applied.
export const forkSession = mutation({
  args: forkSessionArgs,
  handler: async (ctx, args) => {
    const result = await forkSessionForOwner(
      ctx,
      args,
      sessionInternalReferences.sendOperationalNotification,
    )
    if (result.editPreviewVersion !== undefined) {
      await scheduleEditedSessionExportAutomation(ctx, {
        sessionId: result.sessionId,
        previewVersion: result.editPreviewVersion,
      })
    }
    return result
  },
})

export const listEdits = query({
  args: lookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) return []

    const session = await ctx.db.get(sessionId)
    if (session === null || !(await canReadPrivateSession(ctx, session))) {
      return []
    }

    const edits = await listSessionEdits(ctx, sessionId)
    if (await isSessionOwner(ctx, session)) return edits
    return edits.map((edit) => ({ ...edit, userId: undefined }))
  },
})

export const listPreviewHistory = query({
  args: lookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    return sessionId !== null && (await canReadSessionById(ctx, sessionId))
      ? listSessionPreviewHistory(ctx, sessionId)
      : []
  },
})

export const restorePreviewVersion = mutation({
  args: restorePreviewVersionArgs,
  handler: (ctx, args) => restoreOwnedPreviewVersion(ctx, args),
})

export const writeClonePageDoc = mutation({
  args: writeClonePageArgs,
  handler: (ctx, args) => writeSessionClonePage(ctx, args),
})

// Large verbatim clone docs exceed Convex's 1 MiB per-document limit, so the
// clone job uploads them to file storage. This hands the job a signed upload url
// after the same owned-session check writeClonePageDoc enforces.
export const generateCloneUploadUrl = mutation({
  args: ownedSessionArgs,
  handler: (ctx, args) => generateCloneUploadUrlHelper(ctx, args),
})

// ── User image uploads (inline image swap picker) ─────────────────────────
// Same ownership check as clone uploads. The client POSTs the file to the
// signed URL, gets a storageId back, then calls saveUserImage to record
// metadata. listUserImages resolves storage URLs for display in the picker.
export const generateImageUploadUrl = mutation({
  args: ownedSessionArgs,
  handler: (ctx, args) => generateUserImageUploadUrl(ctx, args),
})

export const saveUserImage = mutation({
  args: {
    sessionId: v.id('sessions'),
    anonymousOwnerSecret: v.optional(v.string()),
    storageId: v.id('_storage'),
    filename: v.optional(v.string()),
    contentType: v.string(),
    size: v.number(),
  },
  handler: (ctx, args) => saveUserImageHelper(ctx, args),
})

export const listUserImages = query({
  args: { sessionId: v.id('sessions') },
  handler: (ctx, args) => listUserImagesHelper(ctx, args),
})

// Renderable home clone content: `url` (file-storage iframe src) when the doc is
// large, else `html` (inline iframe srcDoc). The client chooses url-over-html.
export const getCloneHomePreview = query({
  args: clonePageLookupArgs,
  handler: (ctx, args) => loadClonePagePreview(ctx, args.lookup, args.pathname),
})

export const applyCloneBriefAndGenerate = mutation({
  args: applyCloneBriefArgs,
  handler: (ctx, args) => applyCloneBriefAndGenerateHelper(ctx, args),
})

export const finalizeClonePreview = mutation({
  args: ownedSessionArgs,
  handler: (ctx, args) =>
    finalizeSessionClonePreview(ctx, {
      ...args,
      sendOperationalNotification:
        sessionInternalReferences.sendOperationalNotification,
    }),
})

export const listClonePages = query({
  args: lookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    return sessionId === null ? [] : listSessionClonePages(ctx, sessionId)
  },
})

export const setThemeOverride = mutation({
  args: setThemeOverrideArgs,
  handler: async (ctx, args) => {
    await setSessionThemeOverride(ctx, args)
  },
})

export const setPreferredLanguage = mutation({
  args: setPreferredLanguageArgs,
  handler: async (ctx, args) => {
    await setSessionPreferredLanguage(ctx, args)
  },
})

/**
 * Server-only. Records how much Sarvam translation quota a session burned.
 *
 * This is a cost/usage ledger field, so a caller who can write it freely can
 * falsify billing/consumption data on any session. It used to be a fully
 * public mutation whose validator carried no credential at all, while a
 * correct `setSarvamConsumptionInternal` twin already existed. The one live
 * caller is our own translate route (`ConvexHttpClient`, which cannot reach
 * `internal*`), so it is gated on the shared server secret.
 */
export const setSarvamConsumption = mutation({
  args: { ...setSarvamConsumptionArgs, secret: v.optional(v.string()) },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const session = await ctx.db.get(args.sessionId)
    if (session === null) return
    await ctx.db.patch(args.sessionId, {
      sarvamConsumption: {
        charsProcessed: args.charsProcessed,
        requestCount: args.requestCount,
        costInr: args.costInr,
      },
      updatedAt: Date.now(),
    })
  },
})

export const setBrandLogo = mutation({
  args: setBrandLogoArgs,
  handler: async (ctx, args) => {
    await setSessionBrandLogo(ctx, args)
  },
})

export const setSessionVisibility = mutation({
  args: setSessionVisibilityArgs,
  handler: async (ctx, args) => {
    await setSessionVisibilityHelper(ctx, args)
  },
})

export const setSessionArchived = mutation({
  args: setSessionArchivedArgs,
  handler: async (ctx, args) => {
    await setSessionArchivedHelper(ctx, args)
  },
})

export const upsertCommerceConfig = mutation({
  args: upsertCommerceConfigArgs,
  handler: (ctx, args) => upsertSessionCommerceConfig(ctx, args),
})

export const authorizeSessionCommerceProvision = query({
  args: ownedSessionArgs,
  handler: (ctx, args) => authorizeSessionCommerceProvisionHelper(ctx, args),
})

export const getCommerceConfig = query({
  args: sessionIdArgs,
  handler: (ctx, args) => loadSessionCommerceConfig(ctx, args.sessionId),
})

export const resolveCommerceSessionGateway = query({
  args: ownedSessionArgs,
  handler: (ctx, args) => resolveSessionCommerceGatewayConfig(ctx, args),
})

export const upsertCommerceTenant = mutation({
  args: upsertCommerceTenantArgs,
  handler: (ctx, args) => upsertDeploymentCommerceTenant(ctx, args),
})

export const getCommerceTenantByDeploymentSlug = query({
  args: commerceTenantDeploymentSlugArgs,
  handler: (ctx, args) =>
    loadDeploymentCommerceTenantBySlug(ctx, args.deploymentSlug),
})

export const resolveCommerceDeploymentGateway = query({
  args: commerceTenantDeploymentSlugArgs,
  handler: (ctx, args) =>
    resolveDeploymentCommerceGatewayConfig(ctx, args.deploymentSlug),
})

export const authorizeCommerceTenantProvision = query({
  args: ownedCommerceTenantDeploymentSlugArgs,
  handler: (ctx, args) => authorizeDeploymentCommerceTenantProvision(ctx, args),
})

export const getOwnedCommerceTenantByDeploymentSlug = query({
  args: ownedCommerceTenantDeploymentSlugArgs,
  handler: (ctx, args) => loadOwnedDeploymentCommerceTenantBySlug(ctx, args),
})

export const getCommerceTenantByDeploymentSlugForWebhook = query({
  args: webhookCommerceTenantDeploymentSlugArgs,
  handler: (ctx, args) =>
    loadDeploymentCommerceTenantBySlugForWebhook(ctx, args),
})

export const recordCommerceTenantPull = mutation({
  args: recordCommerceTenantPullArgs,
  handler: (ctx, args) => recordDeploymentCommerceTenantPull(ctx, args),
})

export const listPublicSessions = query({
  args: publicGallerySessionsArgs,
  handler: (ctx, args) => listPublicGallerySessions(ctx, args),
})

// "My generations" — sessions owned by the caller (signed-in userId via Convex
// auth, or anonymousClientId), including PRIVATE sessions the caller owns.
export const listOwnedSessions = query({
  args: ownedGallerySessionsArgs,
  handler: (ctx, args) => listOwnedGallerySessions(ctx, args),
})

export const getPublicGallerySession = query({
  args: publicGallerySessionArgs,
  handler: (ctx, args) => loadPublicGallerySession(ctx, args.sessionId),
})

export const getDeploymentBySlug = query({
  args: deploymentSlugArgs,
  handler: async (ctx, args) => loadDeploymentBySlug(ctx, args.slug),
})

export const getDeploymentHtmlArtifactBySlug = query({
  args: deploymentSlugArgs,
  handler: async (ctx, args) =>
    loadDeploymentHtmlArtifactBySlug(ctx, args.slug),
})

export const getDeploymentStatus = query({
  args: sessionIdArgs,
  handler: async (ctx, args) =>
    (await canReadSessionById(ctx, args.sessionId))
      ? loadDeploymentStatus(ctx, args.sessionId)
      : null,
})

/**
 * Returns the minimal data the home page share panel needs: the deployed
 * subdomain URL, the generation elapsed time, and the prompt. Used after
 * an anonymous generation completes so the share message links to the
 * actual generated site with its generation time.
 */
export const getShareSessionInfo = query({
  args: lookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) return null
    if (!(await canReadSessionById(ctx, sessionId))) return null
    const session = await ctx.db.get(sessionId)
    if (session === null || session.deletedAt !== undefined) return null
    const deployment = await loadDeploymentStatus(ctx, sessionId)
    return {
      url: deployment?.shipfastUrl ?? null,
      slug: deployment?.slug ?? null,
      elapsed: session.elapsed ?? null,
      prompt: session.prompt,
    }
  },
})

export const getOwnedLakebedDeploymentArtifact = query({
  args: publishPreviewArgs,
  handler: async (ctx, args) => loadOwnedLakebedDeploymentArtifact(ctx, args),
})

export const getOwnedLakebedDeploymentArtifactByLookup = query({
  args: publishPreviewLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return loadOwnedLakebedDeploymentArtifact(ctx, {
      sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      requestedSlug: args.requestedSlug,
    })
  },
})

export const getLakebedDeploymentEntitlementByLookup = query({
  args: publishPreviewLookupArgs,
  handler: (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    return loadLakebedDeploymentEntitlement(ctx, {
      sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      requestedSlug: args.requestedSlug,
    })
  },
})

export const assertLakebedDeploymentEntitlementByLookup = mutation({
  args: publishPreviewLookupArgs,
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId('sessions', args.lookup)
    if (sessionId === null) {
      throw new Error('Session not found')
    }
    const session = await ctx.db.get(sessionId)
    if (session === null) {
      throw new Error('Session not found')
    }
    await assertLakebedDeploymentEntitlement(
      ctx,
      session,
      args.anonymousOwnerSecret,
    )
    return { entitled: true }
  },
})

export const provisionMedusaTenant = internalMutation({
  args: provisionMedusaTenantArgs,
  handler: (ctx, args) => provisionSessionMedusaTenant(ctx, args),
})

export const syncMedusaProducts = internalMutation({
  args: syncMedusaProductsArgs,
  handler: (ctx, args) => syncSessionMedusaProducts(ctx, args),
})

export const recordUsageMetric = internalMutation({
  args: recordUsageMetricArgs,
  handler: (ctx, args) => recordSessionUsageMetric(ctx, args),
})

export const recordOperationalEvent = internalMutation({
  args: recordOperationalEventArgs,
  handler: async (ctx, args) => {
    return await recordOperationalGenerationEvent(
      ctx,
      args,
      sessionInternalReferences.sendOperationalNotification,
    )
  },
})

export const recordInlineEditOperationalEvent = mutation({
  args: recordInlineEditOperationalEventArgs,
  handler: async (ctx, args) => {
    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const { anonymousOwnerSecret: _anonymousOwnerSecret, ...event } = args
    return await recordOperationalGenerationEvent(
      ctx,
      event,
      sessionInternalReferences.sendOperationalNotification,
    )
  },
})

const AI_EDIT_DAILY_BUDGET_USD = 25
const AI_EDIT_MAX_CONCURRENCY = 3
const AI_EDIT_RESERVATION_USD = 0.01

/**
 * Hard per-reservation ceiling on the caller-supplied cost figures.
 *
 * `aiEditBudgets` is a single GLOBAL daily ledger shared by every user, and
 * both sides of it were previously driven by unbounded client numbers: one
 * caller could reserve (or settle) the entire $25 day in a single request and
 * deny AI inline edits to everyone on the platform for the rest of the day.
 * A real inline edit is cents; anything above this ceiling is not a legitimate
 * estimate. Applied with `Math.min` on reserve, and again on settle where the
 * settled amount is additionally clamped to what was actually reserved so a
 * caller can never spend more than they held.
 */
const AI_EDIT_MAX_RESERVATION_USD = 0.5

const aiEditPeriod = (now: number): string =>
  new Date(now).toISOString().slice(0, 10)

export const reserveInlineEditBudget = mutation({
  args: reserveInlineEditBudgetArgs,
  handler: async (ctx, args) => {
    // Authoritative refinement admission: a free site's one refinement is
    // read and the reservation that spends it is written in this one
    // transaction.
    const entitlement = await checkAiRefinementEntitlement(ctx, {
      sessionId: args.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
    })
    if (entitlement.code === 'refinement_allowance_exhausted') {
      return {
        allowed: false as const,
        reason: 'refinement_allowance_exhausted' as const,
      }
    }
    if (!entitlement.allowed) {
      throw new ConvexError({
        code: entitlement.code,
        message: entitlement.message ?? 'AI inline edit not allowed',
      })
    }

    await assertGenerationOwnership(
      ctx,
      args.sessionId,
      args.anonymousOwnerSecret,
    )
    const session = await ctx.db.get(args.sessionId)
    if (session === null) throw new ConvexError('Session not found')

    const now = Date.now()
    const period = aiEditPeriod(now)
    const principal =
      session.userId ?? session.anonymousClientIdHash ?? session._id
    const activeReservations = await ctx.db
      .query('aiEditReservations')
      .withIndex('by_period_principal_status', (index) =>
        index
          .eq('period', period)
          .eq('principal', principal)
          .eq('status', 'active'),
      )
      .collect()
    if (activeReservations.length >= AI_EDIT_MAX_CONCURRENCY) {
      return { allowed: false as const, reason: 'concurrency' as const }
    }

    const estimate = Number.isFinite(args.estimatedCostUsd)
      ? Math.min(
          Math.max(args.estimatedCostUsd, AI_EDIT_RESERVATION_USD),
          AI_EDIT_MAX_RESERVATION_USD,
        )
      : AI_EDIT_RESERVATION_USD
    const budget = await ctx.db
      .query('aiEditBudgets')
      .withIndex('by_period', (index) => index.eq('period', period))
      .first()
    const spentUsd = budget?.spentUsd ?? 0
    const reservedUsd = budget?.reservedUsd ?? 0
    if (spentUsd + reservedUsd + estimate > AI_EDIT_DAILY_BUDGET_USD) {
      return { allowed: false as const, reason: 'daily_budget' as const }
    }

    const budgetId =
      budget?._id ??
      (await ctx.db.insert('aiEditBudgets', {
        period,
        spentUsd: 0,
        reservedUsd: 0,
        updatedAt: now,
      }))
    await ctx.db.patch(budgetId, {
      reservedUsd: reservedUsd + estimate,
      updatedAt: now,
    })
    const reservationId = await ctx.db.insert('aiEditReservations', {
      sessionId: args.sessionId,
      principal,
      period,
      amountUsd: estimate,
      status: 'active',
      createdAt: now,
    })
    return { allowed: true as const, reservationId }
  },
})

export const settleInlineEditBudget = mutation({
  args: settleInlineEditBudgetArgs,
  handler: async (ctx, args) => {
    const reservation = await ctx.db.get(args.reservationId)
    if (reservation === null || reservation.status === 'settled') {
      return { settled: false }
    }
    await assertGenerationOwnership(
      ctx,
      reservation.sessionId,
      args.anonymousOwnerSecret,
    )
    const budget = await ctx.db
      .query('aiEditBudgets')
      .withIndex('by_period', (index) => index.eq('period', reservation.period))
      .first()
    if (budget === null) throw new ConvexError('AI edit budget not found')

    const now = Date.now()
    // Clamp to what this reservation actually held (itself already capped by
    // AI_EDIT_MAX_RESERVATION_USD). Previously any owner of any session could
    // settle with an arbitrary number and push the global daily ledger past
    // its limit for everyone.
    const settlementCeiling = Math.min(
      reservation.amountUsd,
      AI_EDIT_MAX_RESERVATION_USD,
    )
    const actualCostUsd = Number.isFinite(args.actualCostUsd)
      ? Math.min(Math.max(args.actualCostUsd, 0), settlementCeiling)
      : 0
    await ctx.db.patch(args.reservationId, {
      status: 'settled',
      actualCostUsd,
      settledAt: now,
      ...(args.succeeded === undefined ? {} : { succeeded: args.succeeded }),
    })
    await ctx.db.patch(budget._id, {
      reservedUsd: Math.max(0, budget.reservedUsd - reservation.amountUsd),
      spentUsd: budget.spentUsd + actualCostUsd,
      updatedAt: now,
    })
    return { settled: true }
  },
})

export const getUsageMetrics = query({
  args: sessionIdArgs,
  handler: async (ctx, args) => {
    const metrics = await loadSessionUsageMetrics(ctx, args.sessionId)
    if (Array.isArray(metrics) || metrics.count === 0) return metrics
    return (await canReadSessionById(ctx, args.sessionId))
      ? metrics
      : emptyUsageMetrics()
  },
})

export const getUserUsageMetrics = query({
  args: userUsageMetricsArgs,
  handler: async (ctx, args) => {
    if (isStableAuthUserId(args.userId)) {
      const callerUserId = await getUserId(ctx)
      if (callerUserId !== args.userId) {
        throw new ConvexError({
          code: callerUserId === undefined ? 'AUTH_REQUIRED' : 'FORBIDDEN',
          message: 'Usage metrics are only available to their owner',
        })
      }
    }
    return loadUserUsageMetrics(ctx, args)
  },
})

export const sendOperationalNotification = internalAction({
  args: operationalNotificationArgs,
  handler: async (_ctx, args) => {
    return sendOperationalNotificationAdapters(args)
  },
})

export const sendSlackNotification = internalAction({
  args: slackNotificationArgs,
  handler: async (_ctx, args) => {
    return sendSlackOperationalMessage(args)
  },
})

export const sendGenerationFailedNotification = internalAction({
  args: generationFailedNotificationArgs,
  handler: async (_ctx, args) => {
    return sendSharedNotification(generationFailedEvent(args))
  },
})

/**
 * Trigger server-side thumbnail regeneration by fetching the GET endpoint.
 *
 * The capture pipeline (HTML rendering + Browserless) runs in the Node/Bun
 * server, not in Convex. This action makes an HTTP GET to the server's
 * /api/images/$sessionId?v=$cacheVersion endpoint, which triggers
 * generate-on-miss: if no cached image exists for this version, the server
 * captures a fresh screenshot and stores it in Convex.
 *
 * Scheduled after generation completion (before the Slack notification, so
 * the image is ready when Slack unfurls it) and after every edit (so the
 * thumbnail updates even if the dashboard is closed).
 */
export const triggerThumbnailGeneration = internalAction({
  args: thumbnailGenerationArgs,
  handler: async (_ctx, args) => {
    const baseUrl = (
      process.env.APP_BASE_URL ?? 'https://ship-fast.ai'
    ).replace(/\/+$/, '')
    const url = `${baseUrl}/api/images/${args.sessionId}?v=${encodeURIComponent(args.cacheVersion)}`

    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(45_000),
        headers: { 'User-Agent': 'ship-fast-thumbnail-trigger/1.0' },
      })
      // Any 2xx or 3xx is fine — the GET handler either returned a cached
      // image, redirected to Convex storage, or generated one on the fly.
      if (!response.ok && response.status !== 503) {
        // 503 = "not ready yet" — acceptable, the next visitor will retry
        return { triggered: false, status: response.status }
      }
      return { triggered: true, status: response.status }
    } catch {
      // Thumbnail generation is best-effort derived cache work. A transient
      // failure must never make a completed generation or saved edit fail.
      return { triggered: false, status: 0 }
    }
  },
})

export const listAiModules = query({
  args: sessionIdArgs,
  handler: async (ctx, args) =>
    (await canReadSessionById(ctx, args.sessionId))
      ? listSessionAiModules(ctx, args.sessionId)
      : [],
})

export const upsertAiModule = internalMutation({
  args: upsertAiModuleArgs,
  handler: (ctx, args) => upsertSessionAiModule(ctx, args),
})

export const applySectionEdit = mutation({
  args: applySectionEditArgs,
  handler: async (ctx, args) => {
    const result = await applySectionEditToArtifacts(ctx, args)
    const session = await ctx.db.get(result.sessionId)
    if (session?.updatedAt !== undefined) {
      await scheduleThumbnailRegeneration(ctx, {
        sessionId: result.sessionId,
        updatedAt: session.updatedAt,
      })
    }
    return result
  },
})

/**
 * Persist a validated multi-page site edit atomically (one preview version).
 * Only the API server publishes these: the edit engine verified every
 * changed byte against the scoped units before calling this.
 */
export const applySitePageEdits = mutation({
  args: sitePageEditArgs,
  handler: async (ctx, { serverSecret, ...args }) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      serverSecret,
      'Validated site edits can only be published by the API server.',
    )
    const result = await applySitePageEditsToArtifacts(ctx, args)
    await scheduleEditedSessionExportAutomation(ctx, {
      sessionId: result.sessionId,
      previewVersion: result.previewVersion,
    })
    const session = await ctx.db.get(result.sessionId)
    if (session?.updatedAt !== undefined) {
      await scheduleThumbnailRegeneration(ctx, {
        sessionId: result.sessionId,
        updatedAt: session.updatedAt,
      })
    }
    return result
  },
})

export const applyInlineEditBatch = mutation({
  args: inlineEditBatchArgs,
  handler: async (ctx, args) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.serverSecret,
      'Validated inline edit batches can only be published by the API server.',
    )
    const result = await applyInlineEditBatchToArtifacts(ctx, args)
    await scheduleEditedSessionExportAutomation(ctx, {
      sessionId: result.sessionId,
      previewVersion: result.previewVersion,
    })
    const session = await ctx.db.get(result.sessionId)
    if (session?.updatedAt !== undefined) {
      await scheduleThumbnailRegeneration(ctx, {
        sessionId: result.sessionId,
        updatedAt: session.updatedAt,
      })
    }
    return result
  },
})

/**
 * DEV/STAGING ONLY — list every session id (ignores soft-delete tombstones).
 * Internal query, callable only with the deploy key, never exposed to clients.
 * Used by `scripts/wipe-dev-generations.mjs` to empty generation data.
 */
export const listAllSessionsInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query('sessions').collect()
    return rows.map((r) => r._id)
  },
})

/**
 * DEV/STAGING ONLY — hard-delete every session plus its full generation graph
 * (tasks, modules, previews, exports, deployments, thumbnails, storage blobs,
 * etc. via `deleteSessionGraph`). Returns the count deleted. Internal mutation,
 * callable only with the deploy key.
 */
export const wipeAllSessionsInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const ids = await ctx.db.query('sessions').collect()
    let deleted = 0
    for (const row of ids) {
      await deleteSessionGraph(ctx, row._id, { hardDeleteSession: true })
      deleted += 1
    }
    return { deleted }
  },
})
