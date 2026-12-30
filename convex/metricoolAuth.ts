import { v } from 'convex/values'

import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from './_generated/server'
import { internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import {
  alertKindForFailure,
  buildMetricoolAlert,
  canCommitRotation,
  ensureFreshMetricoolToken,
  isLeaseHeldByOther,
  refreshAtMetricool,
  refreshFailurePatch,
  REFRESH_LEASE_MS,
  shouldAlert,
  shouldAlertNotSeeded,
  summarizeMetricoolHealth,
  type CommitResult,
  type EnsureFreshOptions,
  type EnsureFreshResult,
  type LeaseResult,
  type MetricoolAlertKind,
  type MetricoolAuthRow,
  type MetricoolHealth,
} from './lib/metricool_auth_helpers'
import {
  verifyServerSecret,
  SERVER_MUTATION_SECRET_ENV,
} from './lib/server_secret'
import {
  sendSharedNotification,
  SLACK_COLORS,
} from './lib/slack_notifications_shared'

/**
 * Metricool OAuth — single writer.
 *
 * The `metricoolAuth` row is the only copy of the rotating refresh-token
 * chain for this deployment, and the actions in this file are the only code
 * that calls Metricool's token endpoint. Render workers and local scripts ask
 * `getFreshMetricoolAccessToken` for an access token and never see the
 * refresh token, so they cannot burn the chain.
 *
 * See convex/lib/metricool_auth_helpers.ts for the lease/CAS rules.
 */

const toRow = (doc: Doc<'metricoolAuth'>): MetricoolAuthRow => ({
  accessToken: doc.accessToken,
  refreshToken: doc.refreshToken,
  clientId: doc.clientId,
  expiresAt: doc.expiresAt,
  updatedAt: doc.updatedAt,
  version: doc.version,
  leaseHolder: doc.leaseHolder,
  leaseUntil: doc.leaseUntil,
  lastError: doc.lastError,
  lastErrorAt: doc.lastErrorAt,
  lastAlertAt: doc.lastAlertAt,
  deadAt: doc.deadAt,
  deadReason: doc.deadReason,
  consecutiveFailures: doc.consecutiveFailures,
})

const loadDoc = async (
  ctx: Pick<MutationCtx, 'db'>,
): Promise<Doc<'metricoolAuth'> | null> => ctx.db.query('metricoolAuth').first()

export const getToken = internalQuery({
  args: {},
  handler: async (ctx): Promise<MetricoolAuthRow | null> => {
    const doc = await ctx.db.query('metricoolAuth').first()
    return doc ? toRow(doc) : null
  },
})

export const acquireRefreshLease = internalMutation({
  args: { holderId: v.string() },
  handler: async (ctx, args): Promise<LeaseResult> => {
    const doc = await loadDoc(ctx)
    if (!doc) return { acquired: false, row: null }
    const now = Date.now()
    if (isLeaseHeldByOther(doc, args.holderId, now)) {
      return { acquired: false, row: toRow(doc) }
    }
    await ctx.db.patch(doc._id, {
      leaseHolder: args.holderId,
      leaseUntil: now + REFRESH_LEASE_MS,
    })
    return {
      acquired: true,
      row: {
        ...toRow(doc),
        leaseHolder: args.holderId,
        leaseUntil: now + REFRESH_LEASE_MS,
      },
    }
  },
})

export const commitRotatedToken = internalMutation({
  args: {
    holderId: v.string(),
    expectedVersion: v.number(),
    accessToken: v.string(),
    refreshToken: v.string(),
    expiresAt: v.number(),
  },
  handler: async (ctx, args): Promise<CommitResult> => {
    const doc = await loadDoc(ctx)
    if (!doc) return { committed: false, row: null }
    if (!canCommitRotation(doc, args.expectedVersion)) {
      return { committed: false, row: toRow(doc) }
    }
    const now = Date.now()
    const releaseLease = doc.leaseHolder === args.holderId
    await ctx.db.patch(doc._id, {
      accessToken: args.accessToken,
      refreshToken: args.refreshToken,
      expiresAt: args.expiresAt,
      updatedAt: now,
      version: doc.version + 1,
      lastError: undefined,
      lastErrorAt: undefined,
      lastAlertAt: undefined,
      deadAt: undefined,
      deadReason: undefined,
      consecutiveFailures: undefined,
      ...(releaseLease
        ? { leaseHolder: undefined, leaseUntil: undefined }
        : {}),
    })
    const next = await ctx.db.get(doc._id)
    return { committed: true, row: next ? toRow(next) : null }
  },
})

export const releaseRefreshLease = internalMutation({
  args: {
    holderId: v.string(),
    failure: v.optional(
      v.object({
        error: v.string(),
        kind: v.union(v.literal('dead'), v.literal('transient')),
        expectedVersion: v.number(),
      }),
    ),
  },
  handler: async (ctx, args): Promise<null> => {
    const doc = await loadDoc(ctx)
    if (!doc) return null
    await ctx.db.patch(doc._id, {
      ...(doc.leaseHolder === args.holderId
        ? { leaseHolder: undefined, leaseUntil: undefined }
        : {}),
      ...(args.failure
        ? refreshFailurePatch(doc, args.failure, Date.now())
        : {}),
    })
    return null
  },
})

export const markAlerted = internalMutation({
  args: { at: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const doc = await loadDoc(ctx)
    if (doc) await ctx.db.patch(doc._id, { lastAlertAt: args.at })
    return null
  },
})

/** When the last row-less ("not seeded") alert went out, or null. */
export const getNotSeededAlertAt = internalQuery({
  args: {},
  handler: async (ctx): Promise<number | null> => {
    const doc = await ctx.db
      .query('metricoolAlerts')
      .withIndex('by_kind', (q) => q.eq('kind', 'not_seeded'))
      .first()
    return doc?.lastAlertAt ?? null
  },
})

export const markNotSeededAlerted = internalMutation({
  args: { at: v.number() },
  handler: async (ctx, args): Promise<null> => {
    const doc = await ctx.db
      .query('metricoolAlerts')
      .withIndex('by_kind', (q) => q.eq('kind', 'not_seeded'))
      .first()
    if (doc) await ctx.db.patch(doc._id, { lastAlertAt: args.at })
    else
      await ctx.db.insert('metricoolAlerts', {
        kind: 'not_seeded',
        lastAlertAt: args.at,
      })
    return null
  },
})

/** Chain health for this deployment. No token material. */
export const metricoolAuthHealth = internalQuery({
  args: {},
  handler: async (ctx): Promise<MetricoolHealth> => {
    const doc = await ctx.db.query('metricoolAuth').first()
    return summarizeMetricoolHealth(doc ? toRow(doc) : null, Date.now())
  },
})

/** Server-secret guarded health read for scripts and the render worker. */
export const getMetricoolAuthHealth = query({
  args: { secret: v.string() },
  handler: async (ctx, args): Promise<MetricoolHealth> => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const doc = await ctx.db.query('metricoolAuth').first()
    return summarizeMetricoolHealth(doc ? toRow(doc) : null, Date.now())
  },
})

/**
 * Seed or replace the chain. Server-secret guarded.
 *
 * - `mode: 'replace'` — used by `bun run metricool:oauth-connect` after a
 *   fresh consent. Bumps the version so any in-flight refresh of the old
 *   chain loses its CAS, and clears any dead/failure state.
 * - `mode: 'ifEmpty'` — one-time migration from a worker's legacy token file
 *   or env var. A no-op once Convex holds a chain, so stale copies can never
 *   overwrite the live one.
 */
export const seedToken = mutation({
  args: {
    secret: v.string(),
    mode: v.union(v.literal('replace'), v.literal('ifEmpty')),
    accessToken: v.optional(v.string()),
    refreshToken: v.string(),
    clientId: v.string(),
    expiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{ seeded: boolean; version: number }> => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const doc = await loadDoc(ctx)
    if (doc && args.mode === 'ifEmpty') {
      return { seeded: false, version: doc.version }
    }
    const now = Date.now()
    const fields = {
      accessToken: args.accessToken ?? '',
      refreshToken: args.refreshToken,
      clientId: args.clientId,
      // Unknown expiry → 0 forces a refresh on first use.
      expiresAt: args.accessToken ? (args.expiresAt ?? 0) : 0,
      updatedAt: now,
      leaseHolder: undefined,
      leaseUntil: undefined,
      lastError: undefined,
      lastErrorAt: undefined,
      lastAlertAt: undefined,
      deadAt: undefined,
      deadReason: undefined,
      consecutiveFailures: undefined,
    }
    if (doc) {
      await ctx.db.patch(doc._id, { ...fields, version: doc.version + 1 })
      return { seeded: true, version: doc.version + 1 }
    }
    await ctx.db.insert('metricoolAuth', { ...fields, version: 1 })
    return { seeded: true, version: 1 }
  },
})

/**
 * Post an environment-specific Metricool alert to Slack, throttled:
 * row-backed kinds at most hourly (`lastAlertAt`, cleared by a successful
 * rotation), `not_seeded` at most daily (`metricoolAlerts`). Also used by the
 * flywheel preflight (convex/flywheel.ts).
 */
export const postMetricoolAlert = async (
  ctx: ActionCtx,
  kind: MetricoolAlertKind,
  reason: string,
): Promise<void> => {
  const now = Date.now()
  if (kind === 'not_seeded') {
    const lastAt: number | null = await ctx.runQuery(
      internal.metricoolAuth.getNotSeededAlertAt,
      {},
    )
    if (!shouldAlertNotSeeded(lastAt, now)) return
  } else {
    const row: MetricoolAuthRow | null = await ctx.runQuery(
      internal.metricoolAuth.getToken,
      {},
    )
    if (!shouldAlert(row, now)) return
  }
  const alert = buildMetricoolAlert({
    kind,
    reason,
    convexUrl: process.env.CONVEX_CLOUD_URL,
  })
  const result = await sendSharedNotification({
    emoji: '🚨',
    title: alert.title,
    color: SLACK_COLORS.BLOCKER_RED,
    fields: alert.fields,
  })
  if (!result.sent) {
    console.warn(`Metricool Slack alert not sent: ${result.reason}`)
    return
  }
  if (kind === 'not_seeded') {
    await ctx.runMutation(internal.metricoolAuth.markNotSeededAlerted, {
      at: now,
    })
  } else {
    await ctx.runMutation(internal.metricoolAuth.markAlerted, { at: now })
  }
}

export const runEnsureFresh = async (
  ctx: ActionCtx,
  options: EnsureFreshOptions,
): Promise<EnsureFreshResult> => {
  const holderId = crypto.randomUUID()
  try {
    return await ensureFreshMetricoolToken(
      {
        holderId,
        now: Date.now,
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        readRow: () => ctx.runQuery(internal.metricoolAuth.getToken, {}),
        acquireLease: (id) =>
          ctx.runMutation(internal.metricoolAuth.acquireRefreshLease, {
            holderId: id,
          }),
        commit: (input) =>
          ctx.runMutation(internal.metricoolAuth.commitRotatedToken, input),
        releaseLease: async (input) => {
          await ctx.runMutation(
            internal.metricoolAuth.releaseRefreshLease,
            input,
          )
        },
        refresh: (input) => refreshAtMetricool({ ...input, now: Date.now() }),
      },
      options,
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const kind = alertKindForFailure(error)
    if (kind) await postMetricoolAlert(ctx, kind, message)
    else console.warn(`Metricool token refresh failed (no alert): ${message}`)
    throw error
  }
}

/**
 * Borrowed chain. A deployment with no consent of its own (dev) points at
 * another deployment's single writer (staging) and asks it for short-lived
 * access tokens. It never stores a refresh token, never rotates, and never
 * needs a human consent. Copying the upstream chain instead would create a
 * second writer: the first rotation in either deployment kills the other.
 *
 * Infra config, not a behavior flag: the URL + server secret of the
 * deployment that owns the chain. Both set → borrowed; otherwise this
 * deployment owns its own chain.
 */
export const METRICOOL_UPSTREAM_URL_ENV = 'METRICOOL_UPSTREAM_CONVEX_URL'
export const METRICOOL_UPSTREAM_SECRET_ENV = 'METRICOOL_UPSTREAM_SECRET'
const UPSTREAM_TIMEOUT_MS = 30_000

type MetricoolUpstream = { url: string; secret: string }

export const readMetricoolUpstream = (): MetricoolUpstream | null => {
  const url = process.env[METRICOOL_UPSTREAM_URL_ENV]?.trim()
  const secret = process.env[METRICOOL_UPSTREAM_SECRET_ENV]?.trim()
  if (!url || !secret) return null
  return { url: url.replace(/\/+$/, ''), secret }
}

type ConvexHttpResult<T> =
  | { status: 'success'; value: T }
  | { status: 'error'; errorMessage?: string }

const callUpstream = async <T>(
  upstream: MetricoolUpstream,
  kind: 'query' | 'action',
  path: string,
  args: Record<string, unknown>,
): Promise<T> => {
  const response = await fetch(`${upstream.url}/api/${kind}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path,
      args: { ...args, secret: upstream.secret },
      format: 'json',
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })
  const body: ConvexHttpResult<T> = await response.json()
  if (!response.ok || body.status !== 'success') {
    const detail =
      body.status === 'error' ? body.errorMessage : `HTTP ${response.status}`
    throw new Error(`Metricool upstream ${path} failed: ${detail}`)
  }
  return body.value
}

type FreshTokenResult =
  | { status: 'ok'; accessToken: string; expiresAt: number; version: number }
  | { status: 'not_seeded' }

/** Health of the chain this deployment uses — its own, or the upstream's. */
export const readMetricoolHealth = async (
  ctx: ActionCtx,
): Promise<MetricoolHealth> => {
  const upstream = readMetricoolUpstream()
  if (upstream) {
    return callUpstream<MetricoolHealth>(
      upstream,
      'query',
      'metricoolAuth:getMetricoolAuthHealth',
      {},
    )
  }
  return ctx.runQuery(internal.metricoolAuth.metricoolAuthHealth, {})
}

/**
 * Worker/script entry point: returns a valid access token (never the refresh
 * token). Pass `rejectedAccessToken` after a 401 to force exactly one rotation
 * unless someone else already rotated. A borrowing deployment forwards the
 * request to the upstream single writer.
 */
export const getFreshMetricoolAccessToken = action({
  args: {
    secret: v.string(),
    rejectedAccessToken: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<FreshTokenResult> => {
    verifyServerSecret(SERVER_MUTATION_SECRET_ENV, args.secret)
    const upstream = readMetricoolUpstream()
    if (upstream) {
      return callUpstream<FreshTokenResult>(
        upstream,
        'action',
        'metricoolAuth:getFreshMetricoolAccessToken',
        { rejectedAccessToken: args.rejectedAccessToken },
      )
    }
    const result = await runEnsureFresh(ctx, {
      rejectedAccessToken: args.rejectedAccessToken,
    })
    if (result.status === 'not_seeded') return result
    return { status: 'ok', ...result.token }
  },
})

/**
 * Cron keep-alive: rotate proactively so the chain never idles out and a
 * dead chain is discovered (and alerted) before a post needs it.
 *
 * Runs whenever a row exists — deliberately NOT gated on the flywheel flag or
 * any secret: an idle chain dies while the flywheel is off, and then the
 * first post after re-enabling fails (staging, 2026-11-06). No row → a
 * `not_seeded` alert at most once a day. A borrowing deployment has no chain
 * to keep alive — the upstream's own keep-alive owns it.
 */
export const keepAlive = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ status: 'refreshed' | 'not_seeded' | 'fresh' | 'borrowed' }> => {
    if (readMetricoolUpstream()) return { status: 'borrowed' }
    const result = await runEnsureFresh(ctx, { force: true })
    if (result.status === 'not_seeded') {
      await postMetricoolAlert(
        ctx,
        'not_seeded',
        'No Metricool token chain is stored in this deployment (metricoolAuth is empty).',
      )
      return { status: 'not_seeded' }
    }
    return { status: result.refreshed ? 'refreshed' : 'fresh' }
  },
})
