import { internalMutation } from './_generated/server'
import { v } from 'convex/values'
import { deleteSessionGraph } from './lib/session/session_delete_helpers'
import type { TableNames } from './_generated/dataModel'

/**
 * Generated/ephemeral tables wiped wholesale by wipeEnvironmentBatch.
 * `sessions` is intentionally absent — sessions go through deleteSessionGraph
 * so their dependency graph and file-storage blobs are removed too. The
 * session-graph tables below stay listed anyway so rows orphaned by earlier
 * partial wipes are still swept.
 *
 * Deliberately a fixed list, not a caller-supplied table name: user, billing,
 * and config tables can never be reached through this mutation.
 */
const WIPE_TABLES = [
  // session graph / generated artifacts
  'sessionData',
  'tasks',
  'generationEvents',
  'previews',
  'previewIndex',
  'previewHistory',
  'clonePages',
  'clonePageHtml',
  'generatedModules',
  'generatedModuleRevisions',
  'genuiModules',
  'aiModules',
  'siteSpecs',
  'edits',
  'exports',
  'exportArtifacts',
  'exportRenderCache',
  'deployments',
  'galleryPreviewImages',
  'userImages',
  'sessionTranslationOverrides',
  'usageMetrics',
  'generatedAppData',
  // commerce rows scoped to sessions/deployments (commerceInstances and
  // commerceInstanceOperations are owner-keyed and stay)
  'commerceTenants',
  'commerceStores',
  'commerceConfigs',
  'commerceOperations',
  // telemetry / analytics debris
  'dwellEvents',
  'dwellAggregates',
  'conversionFunnelEvents',
  'proofEvents',
  'linkfortyClickEvents',
  'videoJobs',
  'flywheelWinners',
  // caches — rebuilt on demand
  'translationCache',
  'translationCacheClaims',
  'sectionContentCache',
  'pollinationsImageCache',
  'galleryStats',
  // in-flight OAuth state only; linked accounts live in githubConnections
  'githubOAuthStates',
] as const satisfies readonly TableNames[]

// Tables whose docs routinely carry ~100s of KB–900KB payloads. They get a
// much smaller per-call budget: bytes read, not row count, is the binding
// constraint there (16MB transaction limit).
const FAT_TABLES = new Set<string>([
  'previews',
  'clonePageHtml',
  'generatedModules',
  'generatedModuleRevisions',
  'siteSpecs',
  'sessionData',
  'generatedAppData',
  'exports',
])

// deleteSessionGraph cascades many docs per session — keep batches small.
// All caps are args so the wipe loop can shrink them without a redeploy if
// a fat table pushes a call over the read/byte transaction limits.
const DEFAULT_SESSION_BATCH = 2
const DEFAULT_ROW_BUDGET = 1000
const DEFAULT_FAT_BUDGET = 6

/**
 * One bounded batch of the environment wipe: up to `sessionBatch` sessions
 * with their full graph + storage blobs, then up to `rowBudget`/`fatBudget`
 * rows spread across the standalone generated/ephemeral tables.
 *
 * Internal mutation — callable only with the deploy key. Requires
 * `confirm: "WIPE"` so an accidental invocation fails closed. Repeat until
 * `sessionsDeleted` is 0 and every entry in `tables` is 0.
 *
 * Preserved (user/billing/config): creditLedger, customerCredits,
 * subscriptions, webhookEvents, acquisitionAttributions, referrals,
 * referralCodes, referralRewards, shareBonuses, aiEditBudgets,
 * aiEditReservations, githubConnections, commerceInstances,
 * commerceInstanceOperations, contentModerationFlags, fraudReviews,
 * dismissedBanners, userRegistrationNotifications, adminAuditEvents,
 * accountDeletionOutbox, dubEventOutbox, appSettings, featureFlags,
 * featureFlagHistory, launchChecklist, blockedIps, deadLetterQueue,
 * customLanguages.
 */
export const wipeEnvironmentBatch = internalMutation({
  args: {
    confirm: v.string(),
    sessionBatch: v.optional(v.number()),
    rowBudget: v.optional(v.number()),
    fatBudget: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (args.confirm !== 'WIPE') {
      throw new Error('Refusing to wipe: pass { confirm: "WIPE" }')
    }

    const sessionBatch = args.sessionBatch ?? DEFAULT_SESSION_BATCH
    const sessions = await ctx.db.query('sessions').take(sessionBatch)
    for (const session of sessions) {
      await deleteSessionGraph(ctx, session._id, { hardDeleteSession: true })
    }

    const tables: Record<string, number> = {}
    let thinBudget = args.rowBudget ?? DEFAULT_ROW_BUDGET
    let fatBudget = args.fatBudget ?? DEFAULT_FAT_BUDGET
    for (const table of WIPE_TABLES) {
      const isFat = FAT_TABLES.has(table)
      const budget = isFat ? fatBudget : thinBudget
      if (budget <= 0) {
        tables[table] = -1 // not reached this call — caller re-runs
        continue
      }
      const rows = await ctx.db.query(table).take(budget)
      for (const row of rows) {
        await ctx.db.delete(row._id)
      }
      tables[table] = rows.length
      if (isFat) fatBudget -= rows.length
      else thinBudget -= rows.length
    }

    return { sessionsDeleted: sessions.length, tables }
  },
})
