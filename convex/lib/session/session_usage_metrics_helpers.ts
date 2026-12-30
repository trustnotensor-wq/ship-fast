import type { Doc, Id } from '../../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../_generated/server'

type UsageMetricsMutationCtx = Pick<MutationCtx, 'db'>
type UsageMetricsQueryCtx = Pick<QueryCtx, 'db'>

export type RecordUsageMetricInput = {
  sessionId: Id<'sessions'>
  eventType: string
  elapsedMs: number
  cost: number
  provider: string
  userId?: string
  anonymousClientIdHash?: string
  model?: string
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  reasoningTokens?: number
  usageSource?: 'provider' | 'estimated'
}

export async function recordSessionUsageMetric(
  ctx: UsageMetricsMutationCtx,
  args: RecordUsageMetricInput,
  timestamp = Date.now(),
) {
  await ctx.db.insert('usageMetrics', {
    sessionId: args.sessionId,
    eventType: args.eventType,
    timestamp,
    elapsedMs: args.elapsedMs,
    cost: args.cost,
    provider: args.provider,
    userId: args.userId,
    anonymousClientIdHash: args.anonymousClientIdHash,
    model: args.model,
    inputTokens: args.inputTokens,
    outputTokens: args.outputTokens,
    totalTokens: args.totalTokens,
    cachedInputTokens: args.cachedInputTokens,
    reasoningTokens: args.reasoningTokens,
    usageSource: args.usageSource,
  })

  return { recorded: true }
}

export function summarizeUsageMetrics(metrics: Doc<'usageMetrics'>[]) {
  return {
    totalCost: metrics.reduce((sum, metric) => sum + metric.cost, 0),
    totalElapsedMs: metrics.reduce((sum, metric) => sum + metric.elapsedMs, 0),
    totalInputTokens: metrics.reduce(
      (sum, metric) => sum + (metric.inputTokens ?? 0),
      0,
    ),
    totalOutputTokens: metrics.reduce(
      (sum, metric) => sum + (metric.outputTokens ?? 0),
      0,
    ),
    totalTokens: metrics.reduce(
      (sum, metric) => sum + (metric.totalTokens ?? 0),
      0,
    ),
    totalCachedInputTokens: metrics.reduce(
      (sum, metric) => sum + (metric.cachedInputTokens ?? 0),
      0,
    ),
    totalReasoningTokens: metrics.reduce(
      (sum, metric) => sum + (metric.reasoningTokens ?? 0),
      0,
    ),
    count: metrics.length,
    successfulCount: metrics.filter(
      (metric) => metric.eventType === 'run_completed',
    ).length,
    byModel: metrics.reduce(
      (acc, metric) => {
        if (metric.model) acc[metric.model] = (acc[metric.model] || 0) + 1
        return acc
      },
      {} as Record<string, number>,
    ),
    byProvider: metrics.reduce(
      (acc, metric) => {
        acc[metric.provider] = (acc[metric.provider] || 0) + 1
        return acc
      },
      {} as Record<string, number>,
    ),
    byEventType: metrics.reduce(
      (acc, metric) => {
        acc[metric.eventType] = (acc[metric.eventType] || 0) + 1
        return acc
      },
      {} as Record<string, number>,
    ),
  }
}

/**
 * Pagination cap. The previous code used a flat .take(500), so any user or
 * session past 500 usage rows silently under-reported — a total that looks
 * authoritative while being wrong is worse than a slower query. We page
 * properly now, and if even this cap is hit the summary says so explicitly
 * via `truncated` rather than quietly returning a partial total.
 */
const USAGE_METRICS_MAX_ROWS = 10_000
const USAGE_METRICS_PAGE = 1_000

async function collectAll(query: {
  paginate: (opts: { cursor: string; numItems: number }) => Promise<{
    page: Doc<'usageMetrics'>[]
    isDone: boolean
    continueCursor: string
  }>
}): Promise<{ rows: Doc<'usageMetrics'>[]; truncated: boolean }> {
  const rows: Doc<'usageMetrics'>[] = []
  let cursor = ''
  for (;;) {
    const res = await query.paginate({ cursor, numItems: USAGE_METRICS_PAGE })
    rows.push(...res.page)
    if (res.isDone) return { rows, truncated: false }
    cursor = res.continueCursor
    if (rows.length >= USAGE_METRICS_MAX_ROWS) {
      return { rows, truncated: true }
    }
  }
}

export async function loadSessionUsageMetrics(
  ctx: UsageMetricsQueryCtx,
  sessionId: Id<'sessions'>,
) {
  const { rows, truncated } = await collectAll(
    ctx.db
      .query('usageMetrics')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId)),
  )

  return { ...summarizeUsageMetrics(rows), eventCount: rows.length, truncated }
}

export async function loadUserUsageMetrics(
  ctx: UsageMetricsQueryCtx,
  args: { userId: string; since?: number },
) {
  const { rows: paged, truncated } = await collectAll(
    ctx.db
      .query('usageMetrics')
      .withIndex('by_userId', (index) => index.eq('userId', args.userId))
      .order('desc'),
  )
  const userMetrics = paged
  const since = args.since
  const metrics =
    since === undefined
      ? userMetrics
      : userMetrics.filter((metric) => metric.timestamp >= since)

  return {
    ...summarizeUsageMetrics(metrics),
    eventCount: metrics.length,
    truncated,
  }
}
