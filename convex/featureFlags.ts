/**
 * Feature-flag CRUD API for the admin flags panel.
 *
 * Every export in this file is a PUBLIC internet endpoint unless it is
 * declared `internal*`, because `VITE_CONVEX_URL` ships in the browser bundle.
 * Flag rows are therefore treated as sensitive: they hold the proprietary
 * generation system prompt and admin emails in `updatedBy`. Reads and writes
 * are admin-only (Clerk JWT `system_role: admin` claim verified via
 * `ctx.auth`), except `getRegistry` and `getMaintenanceMessage`, which are
 * genuinely public product surface.
 */
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { internal } from './_generated/api'
import { isUserAdmin } from './lib/session/session_access_helpers'
import {
  SERVER_MUTATION_SECRET_ENV,
  matchesServerSecret,
  verifyServerSecret,
} from './lib/server_secret'
import { FLAG_REGISTRY } from './lib/flagRegistry'
import {
  FLAG_KEYS,
  getBooleanFlag,
  getLlmVisionJudgeConfig,
  getMercuryModel,
  getStringFlag,
  getVideoFlywheelPublicationDelayHours as readVideoFlywheelPublicationDelayHours,
  isPositiveIntegerHours,
  type LlmVisionJudgeConfig,
} from './lib/feature_flags'

type AdminCtx = Parameters<typeof isUserAdmin>[0]

const assertAdmin = async (ctx: AdminCtx, action: string): Promise<void> => {
  // `isUserAdmin` reads the Clerk-signed `system_role` JWT claim — nothing
  // client-supplied is trusted here.
  if (await isUserAdmin(ctx)) return
  throw new ConvexError({
    code: 'FORBIDDEN',
    message: `Admin access required to ${action}.`,
  })
}

const listFlagRows = async (ctx: Pick<QueryCtx, 'db'>): Promise<FlagRow[]> => {
  const rows = await ctx.db.query('featureFlags').collect()
  return rows.map((r) => ({
    key: r.key,
    value: r.value,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy,
    note: r.note,
  }))
}

const writeFlag = async (
  ctx: MutationCtx,
  args: { key: string; value: unknown; note?: string },
  updatedBy: string,
  skipUnchanged: boolean,
) => {
  if (
    args.key === FLAG_KEYS.videoFlywheelPublicationDelayHours &&
    !isPositiveIntegerHours(args.value)
  ) {
    throw new ConvexError({
      code: 'BAD_REQUEST',
      message: 'Publication delay must be a positive whole number of hours.',
    })
  }
  const existing = await ctx.db
    .query('featureFlags')
    .withIndex('by_key', (q) => q.eq('key', args.key))
    .unique()
  const registeredFlag = FLAG_REGISTRY.find((flag) => flag.key === args.key)
  const matchesDefault =
    !existing &&
    registeredFlag &&
    'defaultValue' in registeredFlag &&
    JSON.stringify(registeredFlag.defaultValue) === JSON.stringify(args.value)

  if (
    skipUnchanged &&
    ((existing &&
      JSON.stringify(existing.value) === JSON.stringify(args.value)) ||
      matchesDefault)
  ) {
    return {
      ok: true as const,
      key: args.key,
      value: args.value,
      updatedAt: existing?.updatedAt ?? 0,
      changed: false,
    }
  }

  const now = Date.now()
  if (existing) {
    await ctx.db.insert('featureFlagHistory', {
      key: existing.key,
      value: existing.value,
      updatedAt: existing.updatedAt,
      updatedBy: existing.updatedBy,
      note: existing.note,
    })
    await ctx.db.patch(existing._id, {
      value: args.value,
      updatedAt: now,
      updatedBy,
      note: args.note,
    })
  } else {
    await ctx.db.insert('featureFlags', {
      key: args.key,
      value: args.value,
      updatedAt: now,
      updatedBy,
      note: args.note,
    })
  }

  const truncate = (s: string, max: number) =>
    s.length > max ? `${s.slice(0, max)}… (${s.length} chars)` : s
  const prevSummary = existing
    ? truncate(JSON.stringify(existing.value), 300)
    : '(none — flag was not set)'
  const newSummary = truncate(JSON.stringify(args.value), 300)
  const message = `⚙️ Feature flag changed: ${args.key}\n• Changed by: ${updatedBy}\n• Previous: ${prevSummary}\n• New: ${newSummary}${args.note ? `\n• Note: ${args.note}` : ''}`
  await ctx.scheduler.runAfter(0, internal.sessions.sendSlackNotification, {
    message,
  })

  return {
    ok: true as const,
    key: args.key,
    value: args.value,
    updatedAt: now,
    changed: true,
  }
}

export { FLAG_REGISTRY } from './lib/flagRegistry'

export type FlagRow = {
  key: string
  value: unknown
  updatedAt: number
  updatedBy?: string
  note?: string
}

/**
 * Returns every row in the `featureFlags` table. Admin-only.
 *
 * This is NOT operational config that can be public: the rows include the
 * proprietary `generation.systemPrompt` (the whole art-director prompt) and
 * `updatedBy`, which is an admin's email address. `VITE_CONVEX_URL` ships in
 * the browser bundle, so an ungated query here is an open internet endpoint.
 * The admin panel authenticates each per-environment `ConvexReactClient` with
 * `setAuth` before subscribing, exactly as `setFlag` already requires.
 */
export const listAll = query({
  args: {},
  handler: async (ctx): Promise<FlagRow[]> => {
    await assertAdmin(ctx, 'read feature flags')
    return listFlagRows(ctx)
  },
})

/** Server-only bridge for an admin UI whose Clerk issuer differs from this deployment. */
export const listAllFromAdminServer = query({
  args: { secret: v.string() },
  handler: async (ctx, args): Promise<FlagRow[]> => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    return listFlagRows(ctx)
  },
})

export const getRegistry = query({
  args: {},
  handler: async () => FLAG_REGISTRY,
})

/**
 * Returns the production system prompt, or empty string if not set.
 *
 * The prompt IS the proprietary art-director prompt, so this is no longer a
 * public read. Two legitimate callers exist and both are covered:
 *
 * - our own server (`session-create-response.ts`) talks over
 *   `ConvexHttpClient`, which cannot call `internal*` functions, so it passes
 *   the shared server secret;
 * - an admin reading it in the flags panel is allowed via the Clerk JWT.
 *
 * Anything else is rejected.
 */
export const getGenerationSystemPrompt = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<string> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the generation system prompt')
    }
    return getStringFlag(ctx, FLAG_KEYS.generationSystemPrompt, '')
  },
})

/**
 * Internal twin of `getGenerationSystemPrompt` for in-Convex callers
 * (scheduler, actions, crons) that already run at full privilege and must not
 * have to carry the server secret.
 */
export const getGenerationSystemPromptInternal = internalQuery({
  args: {},
  handler: async (ctx): Promise<string> =>
    getStringFlag(ctx, FLAG_KEYS.generationSystemPrompt, ''),
})

/**
 * Whether the `generation.enabled` kill-switch currently allows new model
 * work. HTTP routes that spend model budget outside the `sessions.create`
 * mutation (translate, rewrite, section edit, clone, random prompt) cannot
 * run the in-mutation check, so they read the flag through this query. Same
 * access pattern as `getGenerationSystemPrompt`: our own server passes the
 * shared secret, an admin in the flags panel is allowed via the Clerk JWT.
 */
export const isGenerationEnabled = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<boolean> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the generation enabled flag')
    }
    return getBooleanFlag(ctx, FLAG_KEYS.generationEnabled, true)
  },
})

/**
 * Whether session creation takes the deterministic, token-free fixture path
 * instead of dispatching the LLM engine. The HTTP route reads this before
 * spend admission so a deterministic run never touches model budget.
 *
 * The value is not sensitive, but reads stay secret/admin-gated like the
 * other generation flags — a public boolean here would let anyone probe
 * which generation path a deployment is running.
 *
 * `default` is supplied by our own server: the session-create route passes
 * `true` for localhost origins so local development is token-free with no
 * flag row at all, while every other origin falls back to `false`.
 */
export const isDeterministicGeneration = query({
  args: {
    secret: v.optional(v.string()),
    default: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<boolean> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the deterministic generation flag')
    }
    return getBooleanFlag(
      ctx,
      FLAG_KEYS.generationDeterministic,
      args.default ?? false,
    )
  },
})

/**
 * Whether `videoFlywheel.enabled` currently allows automatic video work.
 * The master switch gates job creation on generation/deploy, the hourly
 * winner cron, the daily auto-promote cron, the render reconciler, and
 * `/api/video/trigger` — which reads it through this query since the route
 * runs in the app process. Same access pattern as `isDeterministicGeneration`:
 * our own server passes the shared secret, an admin uses the Clerk JWT.
 */
export const isVideoFlywheelEnabled = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<boolean> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the video flywheel flag')
    }
    return getBooleanFlag(ctx, FLAG_KEYS.videoFlywheelEnabled, false)
  },
})

/** Whether showcase videos should include the generated website link CTA. */
export const isVideoSiteLinkCtaEnabled = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<boolean> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the video website link CTA flag')
    }
    return getBooleanFlag(ctx, FLAG_KEYS.videoSiteLinkCtaEnabled, false)
  },
})

/** Current per-environment publication delay; callable by the trusted render worker. */
export const getVideoFlywheelPublicationDelayHours = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<number> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the video flywheel publication delay')
    }
    return readVideoFlywheelPublicationDelayHours(ctx)
  },
})

/**
 * Returns the image critic provider/model pair, validated against the model
 * catalog. Same access pattern as `getGenerationSystemPrompt`: our own server
 * passes the shared server secret, an admin reading it in the flags panel is
 * allowed via the Clerk JWT. Model ids are infra configuration, but they let
 * an attacker spend a provider's balance, so this is not a public read.
 */
export const getLlmVisionJudgeConfigQuery = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<LlmVisionJudgeConfig> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the vision judge config')
    }
    return getLlmVisionJudgeConfig(ctx)
  },
})

/**
 * Returns the Mercury writer model id (validated against the known set).
 * Same access pattern as the vision judge config: our own server passes the
 * shared server secret; an admin reading it in the flags panel is allowed via
 * the Clerk JWT.
 */
export const getMercuryModelQuery = query({
  args: { secret: v.optional(v.string()) },
  handler: async (ctx, args): Promise<string> => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      await assertAdmin(ctx, 'read the mercury model')
    }
    return getMercuryModel(ctx)
  },
})

/**
 * One-time seed: writes the provided prompt text into the
 * `generation.systemPrompt` flag if it is empty or missing. Idempotent —
 * a second call with a different value is a no-op once the flag is set.
 * Every write is versioned in `featureFlagHistory` via the same path as
 * `setFlag`.
 *
 * SECURITY: this used to be a public `mutation`. `VITE_CONVEX_URL` is in the
 * browser bundle, so that made "overwrite the production LLM system prompt
 * whenever the flag happens to be empty" an unauthenticated internet
 * endpoint. It is now `internalMutation`, callable only from inside Convex or
 * via a deploy-key `bunx convex run`.
 *
 * Usage:
 *   infisical run --env=dev -- bun scripts/seed-system-prompt.ts
 */
export const seedSystemPrompt = internalMutation({
  args: { value: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('featureFlags')
      .withIndex('by_key', (q) => q.eq('key', FLAG_KEYS.generationSystemPrompt))
      .unique()

    // Idempotent: if a non-empty value is already set, do nothing.
    if (
      existing &&
      typeof existing.value === 'string' &&
      existing.value.trim()
    ) {
      return { ok: true, seeded: false, reason: 'already set' }
    }

    const now = Date.now()
    const updatedBy = 'seed-script'

    if (existing) {
      // Record the previous (empty) value in history before patching.
      await ctx.db.insert('featureFlagHistory', {
        key: existing.key,
        value: existing.value,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: existing.note,
      })
      await ctx.db.patch(existing._id, {
        value: args.value,
        updatedAt: now,
        updatedBy,
        note: 'Seeded with current ART_DIRECTOR_PROMPT',
      })
    } else {
      await ctx.db.insert('featureFlags', {
        key: FLAG_KEYS.generationSystemPrompt,
        value: args.value,
        updatedAt: now,
        updatedBy,
        note: 'Seeded with current ART_DIRECTOR_PROMPT',
      })
    }

    return { ok: true, seeded: true }
  },
})

/**
 * Deletes a flag row by key, guarded by `SHARE_BONUS_MUTATION_SECRET` instead
 * of admin auth. Used by ops scripts to clean up stale/orphaned flag rows
 * that shouldn't appear in the admin panel's "unregistered flags" section.
 * Records the deleted value in `featureFlagHistory` before deleting.
 */
export const deleteFlagWithSecret = mutation({
  args: { key: v.string(), secret: v.string() },
  handler: async (ctx, args) => {
    // `verifyServerSecret` rather than `!==`: a deployment with the variable
    // unset made `undefined !== undefined` false and `'' !== ''` false, so the
    // guard passed for any caller sending the matching empty/undefined value.
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)

    const existing = await ctx.db
      .query('featureFlags')
      .withIndex('by_key', (q) => q.eq('key', args.key))
      .unique()

    if (!existing) return { ok: true, deleted: false, reason: 'not found' }

    await ctx.db.insert('featureFlagHistory', {
      key: existing.key,
      value: existing.value,
      updatedAt: existing.updatedAt,
      updatedBy: existing.updatedBy,
      note: `${existing.note ?? ''} (deleted via deleteFlagWithSecret)`.trim(),
    })
    await ctx.db.delete(existing._id)

    return { ok: true, deleted: true, key: args.key }
  },
})

/**
 * Returns the maintenance banner message, or empty string if not set.
 * Read by the client to show a live banner. Public read.
 */
export const getMaintenanceMessage = query({
  args: {},
  handler: async (ctx): Promise<string> =>
    getStringFlag(ctx, FLAG_KEYS.maintenanceMessage, ''),
})

/**
 * Returns the Product Hunt badge mode: 'off' | 'day' | 'week' | 'month'.
 * Read by the client badge component. Public read — the value is not
 * sensitive (it only controls which PH badge to show). Defaults to
 * 'off' so the badge stays hidden until an admin flips it after a win.
 */
export const getProductHuntBadgeMode = query({
  args: {},
  handler: async (ctx): Promise<'off' | 'day' | 'week' | 'month'> => {
    const raw = await getStringFlag(ctx, FLAG_KEYS.productHuntBadge, 'off')
    if (raw === 'day' || raw === 'week' || raw === 'month') return raw
    return 'off'
  },
})

/**
 * Returns whether the newsletter dialog is enabled. Read by the client
 * Dashboard component. Public read — the value is not sensitive (it only
 * controls whether to show a newsletter signup dialog). Defaults to
 * false so the dialog stays hidden until an admin flips it on.
 */
export const getNewsletterDialogEnabled = query({
  args: {},
  handler: async (ctx): Promise<boolean> =>
    getBooleanFlag(ctx, FLAG_KEYS.newsletterDialog, false),
})

/**
 * Upserts a flag row. Admin-only — rejects with 403 if the caller is not
 * an admin. The `value` is `v.any()` at the schema level; the caller is
 * responsible for sending the right type.
 */
export const setFlag = mutation({
  args: {
    key: v.string(),
    value: v.any(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await isUserAdmin(ctx)
    if (!admin) {
      throw new Error('Admin access required to modify feature flags.')
    }

    const identity = await ctx.auth.getUserIdentity()
    const updatedBy = identity?.email ?? identity?.subject ?? 'admin'
    const result = await writeFlag(ctx, args, updatedBy, false)
    return {
      ok: result.ok,
      key: result.key,
      value: result.value,
      updatedAt: result.updatedAt,
    }
  },
})

/** Verified app-server bridge for cross-issuer admin panels; the server owns the secret and actor. */
export const setFlagFromAdminServer = mutation({
  args: {
    key: v.string(),
    value: v.any(),
    note: v.optional(v.string()),
    updatedBy: v.string(),
    secret: v.string(),
  },
  handler: async (ctx, args) => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    if (!FLAG_REGISTRY.some((flag) => flag.key === args.key)) {
      throw new ConvexError({ code: 'BAD_REQUEST', message: 'Unknown flag.' })
    }
    const updatedBy = args.updatedBy.trim()
    if (!updatedBy || updatedBy.length > 254) {
      throw new ConvexError({
        code: 'BAD_REQUEST',
        message: 'Invalid admin actor.',
      })
    }
    return writeFlag(ctx, args, updatedBy, true)
  },
})

/**
 * Deletes a flag row, reverting to the hardcoded default. Admin-only.
 */
export const deleteFlag = mutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const admin = await isUserAdmin(ctx)
    if (!admin) {
      throw new Error('Admin access required to modify feature flags.')
    }

    const existing = await ctx.db
      .query('featureFlags')
      .withIndex('by_key', (q) => q.eq('key', args.key))
      .unique()

    if (existing) {
      // Record in history before deleting.
      await ctx.db.insert('featureFlagHistory', {
        key: existing.key,
        value: existing.value,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: existing.note,
      })
      await ctx.db.delete(existing._id)
    }

    // Slack notification — reuses sendSlackNotification from sessions.ts.
    const identity = await ctx.auth.getUserIdentity()
    const updatedBy = identity?.email ?? identity?.subject ?? 'admin'
    const truncate = (s: string, max: number) =>
      s.length > max ? `${s.slice(0, max)}… (${s.length} chars)` : s
    const prevSummary = existing
      ? truncate(JSON.stringify(existing.value), 300)
      : '(flag was not set)'
    const message = `🗑️ Feature flag reset to default: ${args.key}\n• Reset by: ${updatedBy}\n• Previous: ${prevSummary}`

    await ctx.scheduler.runAfter(0, internal.sessions.sendSlackNotification, {
      message,
    })

    return { ok: true, key: args.key }
  },
})

export type FlagHistoryRow = {
  _id: string
  key: string
  value: unknown
  updatedAt: number
  updatedBy?: string
  note?: string
}

/**
 * Returns version history for a flag, newest first. Admin-only — history rows
 * carry both past prompt values and the `updatedBy` admin email.
 */
export const getHistory = query({
  args: { key: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<FlagHistoryRow[]> => {
    await assertAdmin(ctx, 'read feature flag history')
    const limit = Math.min(args.limit ?? 50, 200)
    const rows = await ctx.db
      .query('featureFlagHistory')
      .withIndex('by_key_updatedAt', (q) => q.eq('key', args.key))
      .order('desc')
      .take(limit)
    return rows.map((r) => ({
      _id: r._id,
      key: r.key,
      value: r.value,
      updatedAt: r.updatedAt,
      updatedBy: r.updatedBy,
      note: r.note,
    }))
  },
})

/**
 * Reverts a flag to a prior version from history. Admin-only. Copies the
 * historical value back into the live flag row (recording the current value
 * in history first, same as setFlag).
 */
export const revertToVersion = mutation({
  args: { historyId: v.string() },
  handler: async (ctx, args) => {
    const admin = await isUserAdmin(ctx)
    if (!admin) {
      throw new Error('Admin access required to revert feature flags.')
    }

    const historyRow = await ctx.db.get(
      args.historyId as Id<'featureFlagHistory'>,
    )
    if (!historyRow) {
      throw new Error('History version not found.')
    }
    if (
      historyRow.key === FLAG_KEYS.videoFlywheelPublicationDelayHours &&
      !isPositiveIntegerHours(historyRow.value)
    ) {
      throw new ConvexError({
        code: 'BAD_REQUEST',
        message:
          'Historical publication delay is not a positive whole number of hours.',
      })
    }

    const existing = await ctx.db
      .query('featureFlags')
      .withIndex('by_key', (q) => q.eq('key', historyRow.key))
      .unique()

    const now = Date.now()
    const identity = await ctx.auth.getUserIdentity()
    const updatedBy = identity?.email ?? identity?.subject ?? 'admin'

    // Record the current value in history before reverting.
    if (existing) {
      await ctx.db.insert('featureFlagHistory', {
        key: existing.key,
        value: existing.value,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: existing.note,
      })
      await ctx.db.patch(existing._id, {
        value: historyRow.value,
        updatedAt: now,
        updatedBy,
        note: `Reverted to version from ${new Date(historyRow.updatedAt).toISOString()}`,
      })
    } else {
      await ctx.db.insert('featureFlags', {
        key: historyRow.key,
        value: historyRow.value,
        updatedAt: now,
        updatedBy,
        note: `Reverted to version from ${new Date(historyRow.updatedAt).toISOString()}`,
      })
    }

    // Slack notification — reuses sendSlackNotification from sessions.ts.
    const truncate = (s: string, max: number) =>
      s.length > max ? `${s.slice(0, max)}… (${s.length} chars)` : s
    const prevSummary = existing
      ? truncate(JSON.stringify(existing.value), 300)
      : '(none — flag was not set)'
    const revertedSummary = truncate(JSON.stringify(historyRow.value), 300)
    const message = `🔄 Feature flag reverted: ${historyRow.key}\n• Reverted by: ${updatedBy}\n• Previous: ${prevSummary}\n• Reverted to: ${revertedSummary}\n• Original version from: ${new Date(historyRow.updatedAt).toISOString()}`

    await ctx.scheduler.runAfter(0, internal.sessions.sendSlackNotification, {
      message,
    })

    return {
      ok: true,
      key: historyRow.key,
      value: historyRow.value,
      updatedAt: now,
    }
  },
})

/**
 * Internal flag setter — protected by server secret, not admin auth.
 * Used by scripts and the flywheel to seed flags without a logged-in admin.
 */
export const setFlagInternal = internalMutation({
  args: {
    key: v.string(),
    value: v.any(),
    secret: v.string(),
  },
  handler: async (ctx, args) => {
    if (!matchesServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Server secret required.',
      })
    }
    if (
      args.key === FLAG_KEYS.videoFlywheelPublicationDelayHours &&
      !isPositiveIntegerHours(args.value)
    ) {
      throw new ConvexError({
        code: 'BAD_REQUEST',
        message: 'Publication delay must be a positive whole number of hours.',
      })
    }

    const existing = await ctx.db
      .query('featureFlags')
      .withIndex('by_key', (q) => q.eq('key', args.key))
      .unique()

    const now = Date.now()

    if (existing) {
      await ctx.db.insert('featureFlagHistory', {
        key: existing.key,
        value: existing.value,
        updatedAt: existing.updatedAt,
        updatedBy: existing.updatedBy,
        note: existing.note,
      })
      await ctx.db.patch(existing._id, {
        value: args.value,
        updatedAt: now,
        updatedBy: 'flywheel-seed',
      })
    } else {
      await ctx.db.insert('featureFlags', {
        key: args.key,
        value: args.value,
        updatedAt: now,
        updatedBy: 'flywheel-seed',
      })
    }

    return { ok: true, key: args.key, value: args.value }
  },
})
