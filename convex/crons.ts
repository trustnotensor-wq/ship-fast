import { cronJobs } from 'convex/server'

import { internal } from './_generated/api'
import { KEEP_ALIVE_INTERVAL_HOURS } from './lib/metricool_auth_helpers'

/**
 * Periodic cleanup jobs for session lifecycle.
 *
 * - `cleanupStuckSessions`: marks sessions stuck mid-generation (`queued`,
 *   `validating` or `streaming`) for more than 1 hour as `failed`. Runs every
 *   15 minutes.
 */
const crons = cronJobs()

crons.interval(
  'cleanupStuckSessions',
  { minutes: 15 },
  internal.sessions.cleanupStuckSessions,
)

// Re-check only existing commerce instances hourly so suspension/deletion
// follows paid-through entitlement without scanning the entire table.
crons.interval(
  'commerce instance lifecycle sweep',
  { hours: 1 },
  internal.commerceInstances.runLifecycleSweep,
)

// Materializes public-gallery totals/categories so listPublicSessions can
// paginate instead of collect()-ing the sessions table on every call.
// 15min: the scan itself is a full sessions collect — the interval balances
// stats freshness against that scan becoming the dominant I/O as the table
// regrows (gallery items are always live; only totals/categories lag).
crons.interval(
  'refresh public gallery stats',
  { minutes: 15 },
  internal.gallery_stats.refreshGalleryStats,
)

// Cache TTLs are enforced on read, so this sweep is retention and storage
// hygiene rather than correctness. Hourly keeps expired rows from accumulating
// without competing with request traffic.
crons.interval(
  'purge expired cache entries',
  { hours: 1 },
  internal.cache_cleanup.purgeExpiredCacheEntries,
  {},
)

crons.cron(
  'clear expired session IP hashes',
  '0 3 * * *',
  internal.sessions.clearExpiredClientIpHashes,
  {},
)

crons.cron(
  'purge expired blocked prompt metadata',
  '0 4 * * *',
  internal.moderation_retention.purgeExpiredBlockedPromptMetadata,
  {},
)

// Hourly (on the clock) OpenRouter balance check. Posts to Slack only
// when below threshold (🚨 on entry, then daily; healthy is silent)
// (default $5, configurable via OPENROUTER_BALANCE_THRESHOLD env var).
// Requires OPENROUTER_API_KEY + SLACK_BOT_TOKEN on the Convex deployment.
crons.cron(
  'openrouter balance check',
  '0 * * * *',
  internal.openrouter_balance.checkBalance,
  {},
)

// Hourly (on the clock) Vercel AI Gateway balance check, same notification
// shape. Requires AI_GATEWAY_API_KEY + SLACK_BOT_TOKEN on the deployment.
crons.cron(
  'vercel gateway balance check',
  '0 * * * *',
  internal.gateway_balance.checkBalance,
  {},
)

// Daily retention sweep at 04:00 UTC. Emits 30-day and 60-day retention
// funnel events for active subscriptions that have crossed the threshold.
// Idempotent — events are deduplicated against existing funnel events.
crons.cron(
  'conversion retention sweep',
  '0 4 * * *',
  internal.conversionRetention.runRetentionSweep,
  {},
)

// Auto-promote flywheel: daily at 17:00 UTC (noon ET), find the best
// dwell-validated session, render a Remotion video, and post it to
// LinkedIn. Starts in dry-run mode (renders + logs but doesn't post).
// Flip DRY_RUN_DEFAULT in convex/autoPromote.ts to go live.
crons.cron(
  'auto-promote video to LinkedIn',
  '0 17 * * *',
  internal.autoPromote.runAutoPromote,
  { dryRun: true },
)

// Video flywheel: runs every hour. Checks feature flags and only fires
// when windowHours have passed since the last post AND enough candidates
// exist. Ranks candidates via AI (GLM Flash), picks the best, creates a
// video job, and marks the winner. The VPS worker handles rendering +
// Slack posting. Controlled by videoFlywheel.* feature flags.
crons.interval(
  'video flywheel best-of-window',
  { hours: 1 },
  internal.flywheel.runFlywheel,
  {},
)

// Viral brief: daily at 06:00 UTC, snapshot HackUGC's "what's going viral"
// intelligence into viralBriefSnapshots. The flywheel reads the latest
// snapshot to pick the reel's opening hook and steer the social caption.
// A failed/empty fetch stores nothing — the last good snapshot stays live.
crons.cron(
  'refresh viral format brief',
  '0 6 * * *',
  internal.viralBrief.refreshViralBrief,
  {},
)

// Render reconciliation. Video jobs are inserted `queued` from inside Convex
// mutations, which cannot spawn processes, so every job created on the deploy
// path was stranded. This claims one abandoned job per tick and drives
// /api/video/trigger for it. Deliberately slower than a render (~90s) because
// the app's render queue is one-at-a-time.
crons.interval(
  'video render reconciler',
  { minutes: 3 },
  internal.videoJobReconciler.reconcileVideoJobs,
  {},
)

// Issue #139: Key health monitoring. Probes every configured OpenRouter API
// key and logs status. Runs every 30 minutes so degraded keys are detected
// quickly rather than after they cause a user-visible failure.
crons.interval(
  'openrouter key health check',
  { minutes: 30 },
  internal.keyHealth.checkKeyHealth,
  { timeoutMs: 15000 },
)

// Metricool OAuth keep-alive. The refresh token rotates on every use; rotating
// it on a schedule keeps the chain from idling out and surfaces a dead chain
// (Slack "re-auth needed" alert) before a reel post needs it. Runs whether or
// not the flywheel is enabled; an unseeded deployment gets a daily
// "not connected" alert instead.
crons.interval(
  'metricool token keep-alive',
  { hours: KEEP_ALIVE_INTERVAL_HOURS },
  internal.metricoolAuth.keepAlive,
  {},
)

// Preview documents (`/api/preview-doc/<hash>`) are content-addressed and kept
// until unused for 30 days; this sweep deletes the expired rows and blobs.
crons.cron(
  'purge unused preview documents',
  '30 4 * * *',
  internal.preview_documents.purgeUnused,
  {},
)

export default crons
