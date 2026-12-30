import {
  mutation,
  query,
  internalQuery,
  internalMutation,
  type MutationCtx,
} from './_generated/server'
import type { Id } from './_generated/dataModel'
import { v } from 'convex/values'
import {
  SERVER_MUTATION_SECRET_ENV,
  verifyServerSecret,
  matchesServerSecret,
} from './lib/server_secret'
import {
  FLAG_KEYS,
  getBooleanFlag,
  getPositiveIntFlag,
} from './lib/feature_flags'
import {
  type FlywheelCandidate,
  isFlywheelCandidateSession,
  isKimiVisionJudge,
} from './lib/flywheel_helpers'

// ─── Thresholds ───────────────────────────────────────────
// A session is "validated as good" when it has enough samples
// AND the median dwell time exceeds the dwell threshold
// AND the median active-engagement ratio exceeds the engagement threshold.
// Dwell is the primary signal (consent — the visitor stayed). The
// active-engagement ratio (activeEngagementMs / dwellMs) filters idle-tab
// noise: a tab left open for 5 minutes with no interaction has a near-zero
// ratio and won't validate, even though dwell is high.
const MIN_SAMPLES = 3
const MIN_MEDIAN_DWELL_MS = 30_000 // 30 seconds
const MIN_MEDIAN_ACTIVE_ENGAGEMENT_RATIO = 0.3 // 30% of dwell was active

// ─── Record a dwell event ─────────────────────────────────

export const recordDwell = mutation({
  args: {
    sessionId: v.string(),
    dwellMs: v.number(),
    activeEngagementMs: v.optional(v.number()),
    visitorHash: v.optional(v.string()),
    isOwner: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const now = Date.now()

    // Insert the raw event
    await ctx.db.insert('dwellEvents', {
      sessionId: args.sessionId,
      dwellMs: args.dwellMs,
      activeEngagementMs: args.activeEngagementMs,
      visitorHash: args.visitorHash,
      isOwner: args.isOwner,
      createdAt: now,
    })

    // Fetch all dwell events for this session to recompute aggregates
    const events = await ctx.db
      .query('dwellEvents')
      .withIndex('by_sessionId_createdAt', (q) =>
        q.eq('sessionId', args.sessionId),
      )
      .collect()

    // Only count non-owner events for the quality signal
    const qualityEvents = events.filter((e) => !e.isOwner)
    const dwellValues = qualityEvents
      .map((e) => e.dwellMs)
      .sort((a, b) => a - b)
    const sampleCount = dwellValues.length
    const totalDwellMs = dwellValues.reduce((sum, v) => sum + v, 0)
    const medianDwellMs =
      sampleCount === 0
        ? 0
        : sampleCount % 2 === 0
          ? (dwellValues[sampleCount / 2 - 1]! +
              dwellValues[sampleCount / 2]!) /
            2
          : dwellValues[Math.floor(sampleCount / 2)]!
    const p75DwellMs =
      sampleCount === 0
        ? 0
        : dwellValues[
            Math.min(Math.floor(sampleCount * 0.75), sampleCount - 1)
          ]!

    // Active-engagement ratio per event: activeEngagementMs / dwellMs.
    // Only from events that have both values. Filters idle-tab dwell.
    const engagementRatios = qualityEvents
      .map((e) =>
        e.activeEngagementMs != null && e.dwellMs > 0
          ? e.activeEngagementMs / e.dwellMs
          : null,
      )
      .filter((r): r is number => r !== null)
      .sort((a, b) => a - b)
    const medianActiveEngagementRatio =
      engagementRatios.length === 0
        ? 0
        : engagementRatios.length % 2 === 0
          ? (engagementRatios[engagementRatios.length / 2 - 1]! +
              engagementRatios[engagementRatios.length / 2]!) /
            2
          : engagementRatios[Math.floor(engagementRatios.length / 2)]!
    const p75ActiveEngagementRatio =
      engagementRatios.length === 0
        ? 0
        : engagementRatios[
            Math.min(
              Math.floor(engagementRatios.length * 0.75),
              engagementRatios.length - 1,
            )
          ]!

    // Validation: dwell is primary; active-engagement ratio filters idle tabs
    const validated =
      sampleCount >= MIN_SAMPLES &&
      medianDwellMs >= MIN_MEDIAN_DWELL_MS &&
      medianActiveEngagementRatio >= MIN_MEDIAN_ACTIVE_ENGAGEMENT_RATIO

    const firstEventAt = events.length > 0 ? events[0]!.createdAt : now

    // Update or create the aggregate
    const existing = await ctx.db
      .query('dwellAggregates')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', args.sessionId))
      .first()

    if (existing) {
      await ctx.db.patch(existing._id, {
        sampleCount,
        totalDwellMs,
        medianDwellMs,
        p75DwellMs,
        medianActiveEngagementRatio,
        p75ActiveEngagementRatio,
        validated,
        firstEventAt,
        lastEventAt: now,
        updatedAt: now,
      })
    } else {
      await ctx.db.insert('dwellAggregates', {
        sessionId: args.sessionId,
        sampleCount,
        totalDwellMs,
        medianDwellMs,
        p75DwellMs,
        medianActiveEngagementRatio,
        p75ActiveEngagementRatio,
        validated,
        firstEventAt,
        lastEventAt: now,
        updatedAt: now,
      })
    }

    return {
      validated,
      sampleCount,
      medianDwellMs,
      medianActiveEngagementRatio,
    }
  },
})

// ─── Query validated sessions (for video pipeline) ────────

export const getValidatedSessions = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 20
    const aggregates = await ctx.db
      .query('dwellAggregates')
      .withIndex('by_validated_updatedAt', (q) => q.eq('validated', true))
      .order('desc')
      .take(limit)

    // Enrich with session data
    const enriched = await Promise.all(
      aggregates.map(async (agg) => {
        const session = await ctx.db
          .query('sessions')
          .filter((q) => q.eq(q.field('_id'), agg.sessionId as never))
          .first()
        return {
          sessionId: agg.sessionId,
          prompt: session?.prompt ?? '',
          deploymentUrl: session?.deploymentUrl ?? '',
          isPrivate: session?.isPrivate ?? true,
          brandName: session?.selectedBrandLogo?.name ?? '',
          sampleCount: agg.sampleCount,
          medianDwellMs: agg.medianDwellMs,
          p75DwellMs: agg.p75DwellMs,
          medianActiveEngagementRatio: agg.medianActiveEngagementRatio ?? 0,
          p75ActiveEngagementRatio: agg.p75ActiveEngagementRatio ?? 0,
        }
      }),
    )

    // Filter out private sessions — only auto-promote public ones
    return enriched.filter((s) => !s.isPrivate && s.prompt.length > 0)
  },
})

// ─── Get the best unposted validated session ──────────────

export const getBestUnpostedSession = internalQuery({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    sessionId: string
    prompt: string
    deploymentUrl: string
    deploymentSlug: string
    brandName: string
    preferredLanguage: string
    medianDwellMs: number
    sampleCount: number
    medianActiveEngagementRatio: number
    generationDurationMs: number | undefined
  } | null> => {
    const aggregates = await ctx.db
      .query('dwellAggregates')
      .withIndex('by_validated_updatedAt', (q) => q.eq('validated', true))
      .order('desc')
      .take(50)

    for (const agg of aggregates) {
      // Check if a video job already exists for this session
      const existingJob = await ctx.db
        .query('videoJobs')
        .withIndex('by_sessionId', (q) => q.eq('sessionId', agg.sessionId))
        .first()

      if (existingJob) continue // Already has a video job

      const session = await ctx.db
        .query('sessions')
        .filter((q) => q.eq(q.field('_id'), agg.sessionId as never))
        .first()

      if (!session || session.isPrivate || session.showcaseExcluded) continue

      return {
        sessionId: agg.sessionId,
        prompt: session.prompt,
        deploymentUrl: session.deploymentUrl ?? '',
        deploymentSlug: session.deploymentSlug ?? '',
        brandName: session.selectedBrandLogo?.name ?? '',
        preferredLanguage: session.preferredLanguage ?? 'en',
        medianDwellMs: agg.medianDwellMs,
        sampleCount: agg.sampleCount,
        generationDurationMs: session.generationDurationMs,
        medianActiveEngagementRatio: agg.medianActiveEngagementRatio ?? 0,
      }
    }

    return null
  },
})

// ─── Create a video job ───────────────────────────────────

export const createVideoJob = mutation({
  args: {
    sessionId: v.string(),
    inputPropsJson: v.string(),
    caption: v.string(),
    dryRun: v.boolean(),
    format: v.optional(v.string()),
    isFlywheelWinner: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Id<'videoJobs'>> => {
    const now = Date.now()
    const format = args.format ?? 'landscape'
    // Check if a job already exists for this session + format
    const existing = await ctx.db
      .query('videoJobs')
      .withIndex('by_sessionId_format', (q) =>
        q.eq('sessionId', args.sessionId).eq('format', format),
      )
      .first()

    if (existing) {
      // Update the existing job
      await ctx.db.patch(existing._id, {
        inputPropsJson: args.inputPropsJson,
        caption: args.caption,
        dryRun: args.dryRun,
        format,
        status: 'queued',
        isFlywheelWinner: args.isFlywheelWinner ?? false,
        updatedAt: now,
        errorMessage: undefined,
      })
      return existing._id
    }

    return await ctx.db.insert('videoJobs', {
      sessionId: args.sessionId,
      status: 'queued',
      inputPropsJson: args.inputPropsJson,
      caption: args.caption,
      dryRun: args.dryRun,
      format,
      isFlywheelWinner: args.isFlywheelWinner ?? false,
      createdAt: now,
      updatedAt: now,
    })
  },
})

// ─── Update video job status ──────────────────────────────
//
// Public + server-secret-gated: this is written by the VPS render worker,
// which is an external process calling through a plain (unauthenticated)
// ConvexHttpClient. Convex's `internal.*` functions can only be invoked from
// other Convex functions (ctx.runQuery/ctx.runMutation) — never from an
// external HTTP client — so this can't stay an internalMutation. Gated with
// verifyServerSecret exactly like getLakebedDeploymentTarget /
// recordLakebedDeploySuccess in sessions.ts: this endpoint is server-only,
// never called from the browser, so a missing/invalid secret is a hard
// rejection rather than a redacted response.
export const updateVideoJob = mutation({
  args: {
    jobId: v.id('videoJobs'),
    status: v.union(
      v.literal('queued'),
      v.literal('rendering'),
      v.literal('rendered'),
      v.literal('posted'),
      v.literal('failed'),
    ),
    videoUrl: v.optional(v.string()),
    linkedinPostUrn: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.secret,
      'Video job updates can only be recorded by the render worker.',
    )
    const now = Date.now()
    await ctx.db.patch(args.jobId, {
      status: args.status,
      videoUrl: args.videoUrl,
      linkedinPostUrn: args.linkedinPostUrn,
      errorMessage: args.errorMessage,
      updatedAt: now,
      postedAt: args.status === 'posted' ? now : undefined,
    })
  },
})

// ─── Get pending video jobs (for the render worker) ───────
//
// Public + server-secret-gated for the same reason as updateVideoJob above —
// the VPS render worker polls this via an unauthenticated ConvexHttpClient,
// which cannot call internalQuery functions.
export const getPendingVideoJobs = query({
  args: {
    limit: v.optional(v.number()),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.secret,
      'Pending video jobs can only be read by the render worker.',
    )
    const limit = args.limit ?? 5
    return await ctx.db
      .query('videoJobs')
      .withIndex('by_status_createdAt', (q) => q.eq('status', 'queued'))
      .order('asc')
      .take(limit)
  },
})

// Event-driven render trigger: fetch the queued video job for a specific
// session so the render server can process it on demand (no polling).
export const getQueuedVideoJobForSession = query({
  args: {
    sessionId: v.string(),
    secret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(
      SERVER_MUTATION_SECRET_ENV,
      args.secret,
      'Video jobs can only be read by the render server.',
    )
    return await ctx.db
      .query('videoJobs')
      .withIndex('by_session_status', (q) =>
        q
          .eq('sessionId', args.sessionId as Id<'sessions'>)
          .eq('status', 'queued'),
      )
      .first()
  },
})

// ─── Per-deploy video job creation ────────────────────────
//
// Called from recordLakebedSessionDeploymentSuccess when a site goes live.
// Creates a dry-run video job (renders but does NOT auto-post to LinkedIn)
// so every generated site gets a showcase video automatically — vertical
// (TikTok/Reels/Shorts) only. Desktop landscape was removed to save compute.
// The auto-promote flywheel (autoPromote.ts) separately handles the
// telemetry-driven selection + LinkedIn posting path.
export async function createVideoJobForDeployedSession(
  ctx: Pick<MutationCtx, 'db'>,
  sessionId: Id<'sessions'>,
): Promise<void> {
  // `videoFlywheel.enabled` is the master switch for ALL automatic video
  // generation — when off, no showcase job is created here or on the deploy
  // path, so the reconciler has nothing to drain and /api/video/trigger
  // refuses renders anyway.
  if (!(await getBooleanFlag(ctx, FLAG_KEYS.videoFlywheelEnabled, false)))
    return

  const session = await ctx.db.get(sessionId)
  if (!session) return
  // Private sessions can't be captured for video — the render worker fetches
  // the site via the public preview-raw endpoint with no owner/admin auth,
  // so it would only ever see a 404. More importantly, never leak a
  // not-yet-public site's content into a showcase video.
  if (session.isPrivate) return
  // Reel-capture service account sessions are never showcased.
  if (session.showcaseExcluded) return

  const siteUrl =
    session.deploymentUrl ||
    (session.deploymentSlug
      ? `${session.deploymentSlug}.ship-fast.ai`
      : 'ship-fast.ai')

  const caption = generateVideoCaption(
    session.prompt,
    siteUrl,
    session.selectedBrandLogo?.name,
  )

  const now = Date.now()

  // Vertical only (TikTok/Reels/Shorts). Desktop landscape removed — not
  // social-media postable, just wasted compute.
  const format = 'vertical' as const
  const inputProps = {
    promptText: session.prompt,
    siteUrl,
    // The app origin that serves /api/sessions/:id/preview-raw. Recorded here
    // because the render worker captures through the public internet and must
    // never be handed a loopback origin.
    appBaseUrl: process.env.APP_BASE_URL ?? '',
    brandName: session.selectedBrandLogo?.name ?? 'Ship Fast',
    logo: 'assets/logo.png',
    generationSeconds: session.generationDurationMs
      ? Math.round((session.generationDurationMs / 1000) * 10) / 10
      : 6.8,
    reactionLanguage: session.preferredLanguage ?? 'en',
    format,
  }

  const existing = await ctx.db
    .query('videoJobs')
    .withIndex('by_sessionId_format', (q) =>
      q.eq('sessionId', sessionId).eq('format', format),
    )
    .first()

  if (existing) {
    // This runs twice per generation (on generation complete and again on
    // deploy success). Resetting an in-flight or finished job back to
    // `queued` orphaned rows the render worker had already claimed, and with
    // a reconciler draining the queue it would double-render the same
    // session and publish it to social twice. Only retry what actually
    // failed; refresh the props of a job that is still waiting.
    if (
      existing.status === 'rendering' ||
      existing.status === 'rendered' ||
      existing.status === 'posted'
    ) {
      return
    }
    await ctx.db.patch(existing._id, {
      inputPropsJson: JSON.stringify(inputProps),
      caption,
      dryRun: true,
      format,
      status: 'queued',
      updatedAt: now,
      errorMessage: undefined,
    })
  } else {
    await ctx.db.insert('videoJobs', {
      sessionId,
      status: 'queued',
      inputPropsJson: JSON.stringify(inputProps),
      caption,
      dryRun: true,
      format,
      createdAt: now,
      updatedAt: now,
    })
  }
}

function generateVideoCaption(
  prompt: string,
  siteUrl: string,
  brandName?: string,
): string {
  const truncated = prompt.length <= 120 ? prompt : prompt.slice(0, 119) + '…'
  const lines = [
    'New site generated with Ship Fast!',
    '',
    brandName
      ? `"${brandName}" — built from a single prompt:`
      : 'Built from a single prompt:',
    `"${truncated}"`,
    '',
    `See it live → https://${siteUrl}`,
    '',
    'Generate your own in seconds at ship-fast.ai',
    '',
    '#ShipFast #NoCode #WebsiteBuilder #AIGeneration',
  ]
  return lines.join('\n')
}

// ─── Ranking candidate fetch (for AI-based best-of-window selection) ───

export const getRecentSessionsForRanking = query({
  args: {
    limit: v.optional(v.number()),
    secret: v.string(),
  },
  handler: async (ctx, args) => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) return []
    const limit = args.limit ?? 50

    const sessions = await ctx.db.query('sessions').order('desc').take(limit)

    const results = []
    for (const session of sessions) {
      if (!session.prompt || session.prompt.length === 0) continue
      const preview = await ctx.db
        .query('previews')
        .withIndex('by_sessionId_version', (q) =>
          q.eq('sessionId', session._id),
        )
        .order('desc')
        .first()

      const html = preview?.html ?? preview?.generatedSource ?? ''
      if (!html || html.trim().length === 0) continue

      results.push({
        sessionId: session._id,
        prompt: session.prompt,
        brandName: session.selectedBrandLogo?.name ?? 'Unknown',
        generationMs: session.generationDurationMs ?? 0,
        deploymentSlug: session.deploymentSlug ?? '',
        deploymentUrl: session.deploymentUrl ?? '',
        htmlLength: html.length,
        htmlSnippet: html.slice(0, 8000),
      })
    }
    return results
  },
})

// ─── Flywheel: fetch candidates for ranking (internal, called by cron) ───

export const getFlywheelCandidates = internalQuery({
  args: {
    windowStart: v.number(),
    minCandidates: v.number(),
  },
  handler: async (ctx, _args) => {
    // Get all sessions created since windowStart
    const sessions = await ctx.db.query('sessions').order('desc').take(500)

    // Get all already-posted winner session IDs
    const winners = await ctx.db.query('flywheelWinners').collect()
    const postedSessionIds = new Set(winners.map((w) => w.sessionId))

    // Filter: has prompt, has HTML, not already posted as a winner, and
    // renderable through the unauthenticated preview-raw route — private,
    // draft, and non-gallery-visible sessions 404 on capture.
    const candidates: FlywheelCandidate[] = []
    for (const session of sessions) {
      if (!isFlywheelCandidateSession(session, postedSessionIds)) continue

      const preview = await ctx.db
        .query('previews')
        .withIndex('by_sessionId_version', (q) =>
          q.eq('sessionId', session._id),
        )
        .order('desc')
        .first()

      const html = preview?.html ?? preview?.generatedSource ?? ''
      if (!html || html.trim().length === 0) continue

      const kimiJudge = await ctx.db
        .query('llmVisionJudges')
        .withIndex('by_sessionId', (q) => q.eq('sessionId', session._id))
        .filter((q) =>
          q.or(
            q.and(
              q.eq(q.field('provider'), 'moonshot'),
              q.or(
                q.eq(q.field('model'), 'k3'),
                q.eq(q.field('model'), 'k3-256k'),
                q.eq(q.field('model'), 'kimi-k3'),
                q.eq(q.field('model'), 'kimi-k2.7-code'),
                q.eq(q.field('model'), 'kimi-k2.7-code-highspeed'),
              ),
            ),
            q.and(
              q.eq(q.field('provider'), 'wafer'),
              q.eq(q.field('model'), 'Kimi-K3'),
            ),
          ),
        )
        .order('desc')
        .first()
      const kimiJudgeRating =
        kimiJudge &&
        isKimiVisionJudge(kimiJudge.provider, kimiJudge.model) &&
        Number.isFinite(kimiJudge.score) &&
        kimiJudge.score >= 0 &&
        kimiJudge.score <= 10 &&
        Array.isArray(kimiJudge.findings) &&
        kimiJudge.findings.every(
          (finding) =>
            typeof finding.directive === 'string' &&
            typeof finding.detail === 'string' &&
            ['pass', 'warn', 'fail'].includes(finding.verdict),
        )
          ? { score: kimiJudge.score, findings: kimiJudge.findings }
          : undefined

      candidates.push({
        sessionId: session._id,
        prompt: session.prompt,
        brandName: session.selectedBrandLogo?.name ?? 'Unknown',
        generationMs: session.generationDurationMs ?? 0,
        deploymentSlug: session.deploymentSlug ?? '',
        deploymentUrl: session.deploymentUrl ?? '',
        htmlLength: html.length,
        htmlSnippet: html.slice(0, 8000),
        createdAt: session._creationTime,
        preferredLanguage: session.preferredLanguage ?? 'en',
        ...(kimiJudgeRating ? { kimiJudge: kimiJudgeRating } : {}),
      })
    }

    // If we have enough from the window, return those. Otherwise return all
    // available (pulling from older unrated sessions as specified).
    return candidates
  },
})

// ─── Reset stranded video render jobs ───

/**
 * Hard-delete video render jobs that can never succeed as they stand.
 *
 * Jobs created before the render pipeline worked sit `queued` forever: nothing
 * claimed them, and the runtime image they would have rendered on shipped
 * without ffmpeg, so re-triggering only reproduces the same capture failure.
 */
export const deleteStrandedVideoJobs = internalMutation({
  args: { statusOnly: v.optional(v.boolean()) },
  handler: async (
    ctx,
    args,
  ): Promise<{ deleted: number; byStatus: Record<string, number> }> => {
    const jobs = await ctx.db.query('videoJobs').collect()
    const byStatus: Record<string, number> = {}
    let deleted = 0

    for (const job of jobs) {
      if (args.statusOnly !== false && job.status === 'posted') continue
      byStatus[job.status] = (byStatus[job.status] ?? 0) + 1
      await ctx.db.delete(job._id)
      deleted++
    }

    console.log(
      `[video-jobs] deleted ${deleted} stranded job(s): ${JSON.stringify(byStatus)}`,
    )
    return { deleted, byStatus }
  },
})

// ─── Flywheel: mark a session as a posted winner ───

export const markFlywheelWinner = internalMutation({
  args: {
    sessionId: v.string(),
    caption: v.string(),
    slackPermalink: v.optional(v.string()),
    windowStart: v.number(),
    windowEnd: v.number(),
    hookText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert('flywheelWinners', {
      sessionId: args.sessionId,
      caption: args.caption,
      slackPermalink: args.slackPermalink,
      postedAt: Date.now(),
      windowStart: args.windowStart,
      windowEnd: args.windowEnd,
      hookText: args.hookText,
    })
  },
})

// ─── Flywheel: clear all winners (for testing/reset) ───

export const clearFlywheelWinners = mutation({
  args: { secret: v.string() },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const winners = await ctx.db.query('flywheelWinners').collect()
    for (const w of winners) {
      await ctx.db.delete(w._id)
    }
    return { cleared: winners.length }
  },
})

// ─── Flywheel: create a video job for the winner (internal) ───

export const createFlywheelVideoJob = internalMutation({
  args: {
    sessionId: v.string(),
    inputPropsJson: v.string(),
    caption: v.string(),
  },
  handler: async (ctx, args): Promise<string> => {
    const now = Date.now()
    const format = 'vertical'
    const existing = await ctx.db
      .query('videoJobs')
      .withIndex('by_sessionId_format', (q) =>
        q.eq('sessionId', args.sessionId).eq('format', format),
      )
      .first()

    if (existing) {
      await ctx.db.patch(existing._id, {
        inputPropsJson: args.inputPropsJson,
        caption: args.caption,
        dryRun: true,
        format,
        status: 'queued',
        isFlywheelWinner: true,
        updatedAt: now,
        errorMessage: undefined,
      })
      return existing._id
    }

    return await ctx.db.insert('videoJobs', {
      sessionId: args.sessionId,
      status: 'queued',
      inputPropsJson: args.inputPropsJson,
      caption: args.caption,
      dryRun: true,
      format,
      isFlywheelWinner: true,
      createdAt: now,
      updatedAt: now,
    })
  },
})

// ─── Flywheel: get the last winner's postedAt (to determine next window) ───

export const getLastFlywheelPostTime = internalQuery({
  args: {},
  handler: async (ctx) => {
    const lastWinner = await ctx.db
      .query('flywheelWinners')
      .withIndex('by_postedAt')
      .order('desc')
      .first()
    return lastWinner?.postedAt ?? 0
  },
})

// ─── Flywheel: read feature flags for the cron ───

export const getFlywheelConfig = internalQuery({
  args: {},
  handler: async (ctx) => {
    const enabled = await getBooleanFlag(
      ctx,
      FLAG_KEYS.videoFlywheelEnabled,
      false,
    )
    const windowHours = await getPositiveIntFlag(
      ctx,
      FLAG_KEYS.videoFlywheelWindowHours,
      3,
    )
    const minCandidates = await getPositiveIntFlag(
      ctx,
      FLAG_KEYS.videoFlywheelMinCandidates,
      10,
    )
    const realtimeMaxSeconds = await getPositiveIntFlag(
      ctx,
      FLAG_KEYS.videoFlywheelRealtimeMaxSeconds,
      12,
    )
    return { enabled, windowHours, minCandidates, realtimeMaxSeconds }
  },
})
