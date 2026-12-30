import { defineTable } from 'convex/server'
import { v } from 'convex/values'

export const telemetryTables = {
  // One row per hourly balance cron ('openrouter' | 'gateway'). Lets the
  // check skip the Slack post when nothing changed, instead of paging the
  // channel every hour regardless of status (was ~50 msgs/day of noise).
  balanceAlertState: defineTable({
    checkKey: v.string(),
    isLow: v.boolean(),
    lastNotifiedAt: v.number(),
  }).index('by_checkKey', ['checkKey']),

  // Anonymous dwell-time events from visitors viewing generated sites.
  // No PII — just sessionId + dwell duration + timestamp. Used to identify
  // "validated as good" outputs for the auto-promote video flywheel.
  dwellEvents: defineTable({
    sessionId: v.string(),
    dwellMs: v.number(),
    // Time the visitor was actively interacting (scrolling, moving mouse,
    // touching) — filters idle-tab noise from dwell. Not a co-equal
    // threshold; used as a ratio against dwellMs to confirm the dwell
    // was real engagement, not a tab left open.
    activeEngagementMs: v.optional(v.number()),
    // Rough visitor session identifier (anonymous hash, not PII)
    visitorHash: v.optional(v.string()),
    // Whether the visitor was the owner (skip for quality signal)
    isOwner: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index('by_sessionId_createdAt', ['sessionId', 'createdAt'])
    .index('by_createdAt', ['createdAt']),

  // Aggregated dwell quality per session. Updated as dwell events arrive.
  // A session is "validated" when sampleCount >= threshold AND medianDwell >= threshold.
  dwellAggregates: defineTable({
    sessionId: v.string(),
    sampleCount: v.number(),
    totalDwellMs: v.number(),
    medianDwellMs: v.number(),
    p75DwellMs: v.number(),
    // Active-engagement ratio aggregates — median and p75 of
    // activeEngagementMs/dwellMs across non-owner samples. Filters
    // idle-tab dwell from real engagement.
    medianActiveEngagementRatio: v.optional(v.number()),
    p75ActiveEngagementRatio: v.optional(v.number()),
    validated: v.boolean(),
    firstEventAt: v.number(),
    lastEventAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_validated_updatedAt', ['validated', 'updatedAt']),

  // Video render jobs — one per validated session selected for auto-promote.
  // Per-deploy jobs create two rows (format: 'vertical' + 'landscape');
  // the cron creates one (format: 'landscape' for LinkedIn).
  videoJobs: defineTable({
    sessionId: v.string(),
    status: v.union(
      v.literal('queued'),
      v.literal('rendering'),
      v.literal('rendered'),
      v.literal('posted'),
      v.literal('failed'),
    ),
    // 'vertical' (1080x1920, TikTok/Reels/Shorts) or 'landscape' (1920x1080, LinkedIn/desktop).
    // Optional for backward compat — undefined defaults to 'landscape' (the prior behavior).
    format: v.optional(v.string()),
    // Path or URL to the rendered MP4
    videoUrl: v.optional(v.string()),
    // Input props passed to Remotion (prompt, sections, brand, etc.)
    inputPropsJson: v.optional(v.string()),
    // LinkedIn post URN after successful auto-post
    linkedinPostUrn: v.optional(v.string()),
    // Caption text used for the social post
    caption: v.optional(v.string()),
    // Dry-run mode: render + draft caption but don't actually post
    dryRun: v.boolean(),
    // When true, this job is a flywheel "best of window" winner — the render
    // script posts it as a separate best-of-window Slack message (not a
    // thread reply to the per-generation notification).
    isFlywheelWinner: v.optional(v.boolean()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    postedAt: v.optional(v.number()),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_sessionId_format', ['sessionId', 'format'])
    .index('by_session_status', ['sessionId', 'status'])
    .index('by_status_createdAt', ['status', 'createdAt'])
    .index('by_status_dryRun_createdAt', ['status', 'dryRun', 'createdAt']),

  // Throttle marker for the render reconciler: when it last claimed a job.
  // A single row — this exists to measure the flag-driven interval, not to
  // keep a history.
  reconcileClaims: defineTable({
    claimedAt: v.number(),
  }).index('by_claimedAt', ['claimedAt']),

  // Metricool OAuth token chain — the ONLY copy. Single row per deployment.
  // Metricool rotates the refresh_token on every use, so any second holder
  // of the chain kills the first; only convex/metricoolAuth.ts refreshes it,
  // serialized by the lease and committed with a CAS on `version`.
  metricoolAuth: defineTable({
    accessToken: v.string(),
    refreshToken: v.string(),
    clientId: v.string(),
    expiresAt: v.number(),
    updatedAt: v.number(),
    version: v.number(),
    leaseHolder: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    lastError: v.optional(v.string()),
    lastErrorAt: v.optional(v.number()),
    lastAlertAt: v.optional(v.number()),
    // Set when Metricool rejected the chain (invalid_grant/invalid_client).
    // While set, nothing calls Metricool; a `seedToken` replace clears it.
    deadAt: v.optional(v.number()),
    deadReason: v.optional(v.string()),
    // Refresh failures in a row on the current chain; reset on success.
    consecutiveFailures: v.optional(v.number()),
  }),

  // Last time a Metricool alert with no `metricoolAuth` row to throttle on
  // (kind `not_seeded`) was posted. One row per kind.
  metricoolAlerts: defineTable({
    kind: v.string(),
    lastAlertAt: v.number(),
  }).index('by_kind', ['kind']),

  // Tracks which sessions have been selected as "best of window" winners.
  // The cron checks this to exclude already-posted sessions from future pools.
  flywheelWinners: defineTable({
    sessionId: v.string(),
    // The social post caption generated for this winner
    caption: v.optional(v.string()),
    // When the winner was selected and posted
    postedAt: v.number(),
    // Slack permalink of the "best of window" post
    slackPermalink: v.optional(v.string()),
    // The window start/end that this winner was selected from
    windowStart: v.number(),
    windowEnd: v.number(),
    // On-screen opening hook used for this winner's reel (from the viral
    // brief). Read back newest-first so the next winner rotates to a
    // different hook.
    hookText: v.optional(v.string()),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_postedAt', ['postedAt']),

  // Daily HackUGC "what's going viral" snapshots for the video flywheel.
  // One row per distinct source `lastUpdated`; a re-fetch of unchanged
  // source data only bumps `checkedAt`. A failed or empty fetch writes
  // nothing, so the latest row is always the last good snapshot.
  viralBriefSnapshots: defineTable({
    source: v.literal('hackugc'),
    // HackUGC's own lastUpdated (ms) — staleness is judged from this.
    sourceUpdatedAt: v.number(),
    // When this snapshot was first fetched / last confirmed.
    fetchedAt: v.number(),
    checkedAt: v.number(),
    // Serialized ViralBrief (packages/ship-fast-video/src/viral-brief.ts).
    briefJson: v.string(),
  }).index('by_fetchedAt', ['fetchedAt']),
}
