import { defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  exportArtifactStatus,
  exportTarget,
  generationStatus,
  taskStatus,
} from './unions.ts'

const moodboard = v.object({
  tone: v.optional(
    v.union(
      v.literal('calm-minimal'),
      v.literal('editorial'),
      v.literal('playful'),
      v.literal('bold'),
      v.literal('premium'),
    ),
  ),
  colorTreatment: v.optional(
    v.union(
      v.literal('neutral'),
      v.literal('warm'),
      v.literal('cool'),
      v.literal('muted'),
      v.literal('high-contrast'),
    ),
  ),
  typography: v.optional(
    v.union(
      v.literal('clean-sans'),
      v.literal('editorial-serif'),
      v.literal('expressive-display'),
      v.literal('technical-mono'),
      v.literal('mixed'),
    ),
  ),
  density: v.optional(
    v.union(v.literal('compact'), v.literal('balanced'), v.literal('airy')),
  ),
  imagery: v.optional(
    v.union(
      v.literal('photographic'),
      v.literal('illustrated'),
      v.literal('abstract-textural'),
      v.literal('product-interface'),
      v.literal('none'),
    ),
  ),
  direction: v.optional(v.string()),
})

export const generationTables = {
  sessions: defineTable({
    userId: v.optional(v.string()),
    ownerEmail: v.optional(v.string()),
    legacySessionId: v.optional(v.string()),
    anonOwnerSecret: v.optional(v.string()),
    anonOwnerSecretHash: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    workspace: v.optional(v.string()),
    prompt: v.string(),
    ownerName: v.optional(v.string()),
    status: v.optional(generationStatus),
    genuiStatus: v.optional(v.string()),
    homepageReady: v.optional(v.boolean()),
    // Subpage routes the homepage links while its subpages are still being
    // generated: edits treat them as pages that exist until generation
    // settles (convex/lib/session/site_navigation_helpers.ts).
    pendingSiteRoutes: v.optional(v.array(v.string())),
    pendingSiteRoutesAt: v.optional(v.number()),
    siteSpecReady: v.optional(v.boolean()),
    ready: v.optional(v.boolean()),
    elapsed: v.optional(v.number()),
    cost: v.optional(v.number()),
    // The exact Slack payload that announced this generation. Kept so the cost
    // line can be corrected IN PLACE once subpages and heal settle — the
    // notification template is never rebuilt or redesigned, only this one
    // value is edited in the blocks already sent.
    slackNotification: v.optional(
      v.object({ ts: v.string(), blocks: v.any() }),
    ),
    medusaConfig: v.optional(v.any()),
    alternativeDesign: v.optional(v.any()),
    themeOverride: v.optional(v.any()),
    themeMode: v.optional(v.union(v.literal('light'), v.literal('dark'))),
    selectedBrandLogo: v.optional(
      v.object({
        name: v.string(),
        domain: v.union(v.string(), v.null()),
        brandId: v.union(v.string(), v.null()),
        icon: v.union(v.string(), v.null()),
        logo: v.union(v.string(), v.null()),
      }),
    ),
    deploymentSlug: v.optional(v.string()),
    deploymentUrl: v.optional(v.string()),
    deployedAt: v.optional(v.number()),
    programOverride: v.optional(v.string()),
    genuiProgramOverride: v.optional(v.string()),
    genuiSkeleton: v.optional(v.string()),
    genuiError: v.optional(v.string()),
    preferredLanguage: v.string(),
    preferredExportTarget: v.string(),
    // Wall-clock generation duration in ms — read by flywheel/autoPromote
    // overlays; optional until the completion path starts writing it.
    generationDurationMs: v.optional(v.number()),
    // Resolved generation prompt-style snapshot (the prompt-freedom WIP persists
    // the effective style and optional custom system prompt onto the session).
    promptStyle: v.optional(
      v.union(
        v.literal('simple'),
        v.literal('art-director'),
        v.literal('custom'),
      ),
    ),
    customSystemPrompt: v.optional(v.string()),
    designReferenceUrls: v.optional(v.array(v.string())),
    designReferenceNotes: v.optional(v.string()),
    // The singular Moodboard website is captured by the server. Its profile is
    // derived from bounded DOM/CSS metrics, never client supplied.
    designReferenceUrl: v.optional(v.string()),
    moodboardExtractionStatus: v.optional(
      v.union(v.literal('ready'), v.literal('unavailable')),
    ),
    moodboard: v.optional(moodboard),
    cloneUrl: v.optional(v.string()),
    cloneBrief: v.optional(v.string()),
    designReferenceFingerprint: v.optional(v.string()),
    creativeVariantOrdinal: v.optional(v.number()),
    creativeVariantSeriesKey: v.optional(v.string()),
    promptCacheKey: v.optional(v.string()),
    engineVersion: v.optional(v.string()),
    acquisitionUtm: v.optional(
      v.object({
        source: v.string(),
        medium: v.optional(v.string()),
        campaign: v.optional(v.string()),
      }),
    ),
    isPrivate: v.boolean(),
    // Created by the reel-capture service account (Clerk system_role
    // 'reel_capture'): kept out of the public gallery listing and the video
    // flywheel candidate pool. Still served by preview-raw, which the
    // real-time reel's tap-through capture needs.
    showcaseExcluded: v.optional(v.boolean()),
    isDraft: v.optional(v.boolean()),
    isArchived: v.optional(v.boolean()),
    previewVersion: v.optional(v.number()),
    cloneMode: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
    // A retry resumes this same session, so it remains one billable generation
    // while retaining an audit trail for operational diagnostics.
    generationAttemptCount: v.optional(v.number()),
    // Timestamp of the most recent transition into `streaming`. Used as the
    // lease token for the stall reaper: a scheduled `failIfStillStreaming`
    // only fires for the run it was scheduled for, so a newer generation is
    // never clobbered by an older reaper.
    generationStartedAt: v.optional(v.number()),
    sarvamConsumption: v.optional(
      v.object({
        charsProcessed: v.number(),
        requestCount: v.number(),
        costInr: v.number(),
      }),
    ),
    errorCode: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    agentationEnabled: v.optional(v.boolean()),
    agentationEnabledAt: v.optional(v.number()),
    agentationSessionId: v.optional(v.string()),
    // Stock photo URLs retrieved before the homepage LLM call — published
    // early so the intro loader can populate its mock frame/chips with the
    // real planned imagery instead of waiting for the HTML.
    introImageUrls: v.optional(v.array(v.string())),
    deletedAt: v.optional(v.number()),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_createdAt', ['userId', 'createdAt'])
    .index('by_anonymousClientIdHash', ['anonymousClientIdHash'])
    .index('by_anonymousClientIdHash_createdAt', [
      'anonymousClientIdHash',
      'createdAt',
    ])
    .index('by_clientIpHash', ['clientIpHash'])
    .index('by_clientIpHash_createdAt', ['clientIpHash', 'createdAt'])
    .index('by_createdAt', ['createdAt'])
    .index('by_workspace', ['workspace'])
    .index('by_promptCacheKey', ['promptCacheKey'])
    .index('by_public_createdAt', ['isPrivate', 'createdAt'])
    .index('by_isDraft_createdAt', ['isDraft', 'createdAt'])
    .index('by_deploymentSlug', ['deploymentSlug'])
    .index('by_status_updatedAt', ['status', 'updatedAt']),

  tasks: defineTable({
    sessionId: v.id('sessions'),
    taskKey: v.optional(v.string()),
    taskId: v.optional(v.string()),
    title: v.string(),
    status: v.string(),
    order: v.optional(v.number()),
    filename: v.optional(v.string()),
    description: v.optional(v.string()),
    dependsOn: v.optional(v.array(v.string())),
    files: v.optional(v.array(v.string())),
    actions: v.optional(v.array(v.string())),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_taskKey', ['sessionId', 'taskKey']),

  generationEvents: defineTable({
    sessionId: v.id('sessions'),
    eventType: v.string(),
    message: v.optional(v.string()),
    previewVersion: v.optional(v.number()),
    createdAt: v.number(),
    elapsedMs: v.optional(v.number()),
    cost: v.optional(v.number()),
    provider: v.optional(v.string()),
    model: v.optional(v.string()),
    error: v.optional(v.string()),
    eventId: v.optional(v.string()),
    correlationId: v.optional(v.string()),
    attempt: v.optional(v.number()),
    attemptLimit: v.optional(v.number()),
    remainingAttempts: v.optional(v.number()),
    classification: v.optional(v.string()),
    phase: v.optional(v.string()),
    subject: v.optional(v.string()),
    retryDelayMs: v.optional(v.number()),
    quotaHit: v.optional(v.boolean()),
    cacheHit: v.optional(v.boolean()),
  })
    .index('by_sessionId_createdAt', ['sessionId', 'createdAt'])
    .index('by_sessionId_eventId', ['sessionId', 'eventId']),

  usageMetrics: defineTable({
    sessionId: v.id('sessions'),
    eventType: v.string(),
    timestamp: v.number(),
    elapsedMs: v.number(),
    cost: v.number(),
    provider: v.string(),
    userId: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    model: v.optional(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    totalTokens: v.optional(v.number()),
    cachedInputTokens: v.optional(v.number()),
    reasoningTokens: v.optional(v.number()),
    usageSource: v.optional(
      v.union(v.literal('provider'), v.literal('estimated')),
    ),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_eventType_timestamp', [
      'sessionId',
      'eventType',
      'timestamp',
    ])
    .index('by_timestamp', ['timestamp'])
    .index('by_userId', ['userId']),

  generatedModules: defineTable({
    sessionId: v.id('sessions'),
    moduleKey: v.string(),
    source: v.string(),
    status: taskStatus,
    createdAt: v.number(),
    updatedAt: v.number(),
    errorMessage: v.optional(v.string()),
  }).index('by_sessionId_moduleKey', ['sessionId', 'moduleKey']),

  // Tailwind CSS compiled in the Convex Node runtime (`siteCssCompiler`) from
  // one generated page source (see `convex/lib/site_css.ts`). A deterministic
  // build artifact keyed by the source's hash, shared by every visitor and
  // every page with the same source. `css: null` records that the page cannot
  // be precompiled (it keeps the browser-compiled Tailwind path) so it is not
  // compiled again.
  compiledSiteCss: defineTable({
    sourceHash: v.string(),
    css: v.union(v.string(), v.null()),
    createdAt: v.number(),
  }).index('by_sourceHash', ['sourceHash']),

  // A compile scheduled for a source key and not stored yet: dedupes the
  // schedule when several writes store the same source. Deleted when the
  // stylesheet is stored; one older than `SITE_CSS_COMPILE_RETRY_MS` is
  // presumed lost and rescheduled by the next write.
  siteCssCompileJobs: defineTable({
    sourceHash: v.string(),
    scheduledAt: v.number(),
  }).index('by_sourceHash', ['sourceHash']),

  // Edit history for page modules other than `home` (home is snapshotted on
  // every `previews` row). A site edit writes the source of each page it
  // changed at the new preview version, plus a one-time baseline of the
  // page's pre-edit source at the base version, so undo/restore can put every
  // page back to its state at any preview version.
  generatedModuleRevisions: defineTable({
    sessionId: v.id('sessions'),
    moduleKey: v.string(),
    previewVersion: v.number(),
    source: v.string(),
    createdAt: v.number(),
  })
    .index('by_sessionId_moduleKey_previewVersion', [
      'sessionId',
      'moduleKey',
      'previewVersion',
    ])
    .index('by_sessionId_previewVersion', ['sessionId', 'previewVersion']),

  clonePages: defineTable({
    sessionId: v.id('sessions'),
    pathname: v.string(),
    title: v.optional(v.string()),
    // Small docs (≤ ~900KB) keep the inline html string + iframe srcDoc path.
    // Large verbatim clones exceed Convex's 1 MiB per-document limit, so they go
    // to file storage instead and the row carries a storageId (html stays unset).
    html: v.optional(v.string()),
    storageId: v.optional(v.id('_storage')),
    isHome: v.boolean(),
    failed: v.boolean(),
    order: v.number(),
    byteLength: v.number(),
    truncated: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_pathname', ['sessionId', 'pathname'])
    // Point lookups so preview/list paths never collect() the whole session's
    // pages (each doc can carry ~900KB of inline html — full-range reads were
    // one of the largest Database I/O consumers).
    .index('by_sessionId_isHome', ['sessionId', 'isHome'])
    .index('by_sessionId_order', ['sessionId', 'order']),

  // Clone page markup lives here, not on clonePages docs, so page-list and
  // page-lookup reads stay small. New writes never set clonePages.html; the
  // field stays in the schema for rows written before this table existed.
  clonePageHtml: defineTable({
    pageId: v.id('clonePages'),
    sessionId: v.id('sessions'),
    pathname: v.string(),
    html: v.string(),
    updatedAt: v.number(),
  })
    .index('by_pageId', ['pageId'])
    .index('by_sessionId_pathname', ['sessionId', 'pathname']),

  siteSpecs: defineTable({
    sessionId: v.id('sessions'),
    specJson: v.optional(v.string()),
    spec: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  }).index('by_sessionId', ['sessionId']),

  previews: defineTable({
    sessionId: v.id('sessions'),
    version: v.number(),
    html: v.optional(v.string()),
    // Legacy generated previews stored rendered HTML in Convex file storage.
    // Keep accepting those rows while source-backed previews remain canonical.
    renderedHtmlStorageId: v.optional(v.id('_storage')),
    generatedSource: v.optional(v.string()),
    compositionSpecJson: v.optional(v.string()),
    siteSpecJson: v.optional(v.string()),
    createdAt: v.number(),
    source: v.union(
      v.literal('generation'),
      v.literal('edit'),
      v.literal('rewrite'),
      v.literal('history_restore'),
      v.literal('cms'),
    ),
  }).index('by_sessionId_version', ['sessionId', 'version']),

  // Slim copy of preview metadata (sessionId/version/source/createdAt only).
  // History lists read this table — previews docs carry full html/source/spec
  // payloads (~100s of KB), so reading 80 of them per list call dominated
  // Database I/O. Written alongside every previews insert.
  previewIndex: defineTable({
    previewId: v.id('previews'),
    sessionId: v.id('sessions'),
    version: v.number(),
    source: v.union(
      v.literal('generation'),
      v.literal('edit'),
      v.literal('rewrite'),
      v.literal('history_restore'),
      v.literal('cms'),
    ),
    createdAt: v.number(),
  }).index('by_sessionId_version', ['sessionId', 'version']),

  // Materialized public-gallery totals/categories, refreshed by cron.
  // listPublicSessions paginates the sessions index instead of collect()-ing
  // the whole table per call; the aggregate numbers the UI needs (total,
  // totalPages, availableCategories) come from this doc.
  galleryStats: defineTable({
    key: v.string(),
    publicTotal: v.number(),
    adminTotal: v.number(),
    publicCategories: v.array(
      v.object({ value: v.string(), label: v.string(), count: v.number() }),
    ),
    adminCategories: v.array(
      v.object({ value: v.string(), label: v.string(), count: v.number() }),
    ),
    updatedAt: v.number(),
  }).index('by_key', ['key']),

  edits: defineTable({
    sessionId: v.id('sessions'),
    previewVersion: v.number(),
    editType: v.union(
      v.literal('text'),
      v.literal('ai_rewrite'),
      v.literal('style'),
      v.literal('image'),
      v.literal('delete'),
      // Legacy value from the pre-rewrite app; prod docs still carry it and
      // Convex schema validation rejects deploys without it.
      v.literal('chat'),
    ),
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
    userId: v.optional(v.string()),
  })
    .index('by_sessionId_createdAt', ['sessionId', 'createdAt'])
    .index('by_sessionId_locale_canonicalSourceText', [
      'sessionId',
      'locale',
      'canonicalSourceText',
    ]),

  exports: defineTable({
    sessionId: v.id('sessions'),
    target: exportTarget,
    status: v.string(),
    artifactPath: v.optional(v.string()),
    previewVersion: v.optional(v.number()),
    url: v.optional(v.string()),
    downloadUrl: v.optional(v.string()),
    githubUrl: v.optional(v.string()),
    deployedUrl: v.optional(v.string()),
    fileCount: v.optional(v.number()),
    requiresPayment: v.optional(v.boolean()),
    error: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_sessionId_target', ['sessionId', 'target']),

  exportArtifacts: defineTable({
    sessionId: v.id('sessions'),
    target: exportTarget,
    previewVersion: v.number(),
    locale: v.optional(v.string()),
    status: exportArtifactStatus,
    storageId: v.optional(v.id('_storage')),
    filesStorageId: v.optional(v.id('_storage')),
    filename: v.optional(v.string()),
    contentType: v.optional(v.string()),
    fileCount: v.optional(v.number()),
    byteLength: v.optional(v.number()),
    hash: v.optional(v.string()),
    generatorRevision: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    // Real, event-driven build (and, for lakebed, deploy) progress. Written
    // as each actual pipeline stage completes — never a simulated/timed
    // value. progressStartedAt anchors elapsed-time/ETA display on the
    // client and is set once when the build begins.
    progressStage: v.optional(v.string()),
    progressPercent: v.optional(v.number()),
    progressStartedAt: v.optional(v.number()),
    progressUpdatedAt: v.optional(v.number()),
    progressSampleCount: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId_target', ['sessionId', 'target'])
    .index('by_sessionId_target_previewVersion', [
      'sessionId',
      'target',
      'previewVersion',
    ])
    .index('by_sessionId_target_previewVersion_locale', [
      'sessionId',
      'target',
      'previewVersion',
      'locale',
    ]),

  // Cache of the AI-authored composition content (family + per-page section
  // props) keyed by the normalized prompt. Sessions reuse this content and a
  // per-session seed re-randomizes the COMPOSITION (which sections/order/theme/
  // pages), so the same prompt yields a different layout every time at zero
  // extra model cost. Replaces cloning a finished session verbatim.
  sectionContentCache: defineTable({
    promptCacheKey: v.string(),
    contentJson: v.string(),
    createdAt: v.number(),
  })
    .index('by_promptCacheKey', ['promptCacheKey'])
    // Range-scan support for the TTL cleanup cron. Without it, expiring rows
    // means reading the whole table on every sweep.
    .index('by_createdAt', ['createdAt']),

  // Content-addressed cache of formatter output for export files. Keyed by
  // hash(parser + format options + raw file content) — formatting is a pure
  // deterministic transform, so identical raw content (e.g. unchanged
  // boilerplate/section-kit/theme files when only one thing — theme, logo,
  // language — changed elsewhere) skips reformatting, shared across builds and
  // sessions. An option or formatter change alters the hash input and naturally
  // busts stale entries; no manual invalidation needed.
  exportRenderCache: defineTable({
    hash: v.string(),
    content: v.string(),
    updatedAt: v.number(),
  }).index('by_hash', ['hash']),

  genuiModules: defineTable({
    sessionId: v.id('sessions'),
    moduleId: v.string(),
    text: v.string(),
    failed: v.boolean(),
    startedAt: v.number(),
    completedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_moduleId', ['sessionId', 'moduleId']),

  previewHistory: defineTable({
    sessionId: v.id('sessions'),
    html: v.string(),
    timestamp: v.number(),
  }).index('by_sessionId', ['sessionId']),

  sessionData: defineTable({
    sessionId: v.id('sessions'),
    module: v.string(),
    ownerKey: v.optional(v.string()),
    userId: v.optional(v.string()),
    anonymousOwnerSecretHash: v.optional(v.string()),
    data: v.record(v.string(), v.any()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_ownerKey', ['sessionId', 'ownerKey'])
    .index('by_sessionId_module', ['sessionId', 'module'])
    .index('by_sessionId_module_ownerKey', ['sessionId', 'module', 'ownerKey'])
    .index('by_userId', ['userId']),

  aiModules: defineTable({
    sessionId: v.id('sessions'),
    moduleName: v.string(),
    parentModule: v.string(),
    compiledJs: v.string(),
    description: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_moduleName', ['sessionId', 'moduleName']),

  // Vision-model judgement of a generated preview screenshot against the user
  // brief. One row per judgement — regenerations produce new rows. The pricing
  // rates are snapshotted onto the row so historical costs stay correct when
  // the catalog prices change.
  llmVisionJudges: defineTable({
    sessionId: v.id('sessions'),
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
    costUsd: v.optional(v.number()),
    inputPer1M: v.optional(v.number()),
    outputPer1M: v.optional(v.number()),
    createdAt: v.number(),
  }).index('by_sessionId', ['sessionId']),

  // LLM pricing catalog (per 1M tokens), used to cost each image critique at
  // store time. Seeded from the provider price sheet; the seed is insert-only
  // so dashboard edits are never overwritten by a re-run.
  modelPricing: defineTable({
    model: v.string(),
    inputPer1M: v.number(),
    outputPer1M: v.number(),
    cachePer1M: v.number(),
    contextTokens: v.number(),
    updatedAt: v.number(),
  }).index('by_model', ['model']),
}
