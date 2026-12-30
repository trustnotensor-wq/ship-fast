/**
 * Metricool OAuth single-writer token logic.
 *
 * Metricool's refresh_token ROTATES on every use: presenting it once returns a
 * new refresh_token and invalidates the old one. Any two processes holding the
 * same refresh token therefore race, and the loser is locked out until a human
 * re-runs the consent flow. That happened in practice — staging, prod and local
 * scripts all held the same chain, each in its own file/env copy.
 *
 * The fix is a single writer: one Convex row per deployment is the only copy
 * of the chain, and only Convex actions ever call Metricool's token endpoint.
 * Refreshes are serialized by a lease, and the rotated token is committed with
 * a compare-and-swap on `version` so a stale writer can never overwrite a
 * newer chain.
 *
 * Everything here is pure (no Convex imports) so the decisions and the
 * refresh loop are unit-testable with an in-memory store.
 */

import { deploymentNameFromUrl } from './showcase_import_helpers'

export const METRICOOL_TOKEN_URL = 'https://app.metricool.com/oauth/token'

/** Access tokens are treated as expired this long before their real expiry. */
export const ACCESS_TOKEN_MARGIN_MS = 5 * 60 * 1000
/** How long a refresh lease is held. Longer than the token-endpoint timeout. */
export const REFRESH_LEASE_MS = 60 * 1000
/** Hard timeout on the Metricool token endpoint call. */
export const TOKEN_ENDPOINT_TIMEOUT_MS = 20 * 1000
/** How long a caller waits for another holder's refresh before giving up. */
export const WAIT_FOR_OTHER_HOLDER_MS = 45 * 1000
export const WAIT_POLL_MS = 1000
/** Minimum spacing between "re-auth needed" Slack alerts. */
export const ALERT_THROTTLE_MS = 60 * 60 * 1000

export const METRICOOL_REAUTH_COMMAND = 'bun run metricool:oauth-connect'

const HOUR_MS = 60 * 60 * 1000
/** Keep-alive cron cadence (convex/crons.ts schedules it from this value). */
export const KEEP_ALIVE_INTERVAL_HOURS = 6
export const KEEP_ALIVE_INTERVAL_MS = KEEP_ALIVE_INTERVAL_HOURS * HOUR_MS
/** A chain not rotated for two keep-alive intervals is stale. */
export const STALE_AFTER_MS = 2 * KEEP_ALIVE_INTERVAL_MS
/** Transient refresh failures alert only once this many happen in a row. */
export const TRANSIENT_ALERT_THRESHOLD = 3
/** "Not seeded" has no row to throttle on; it alerts at most once a day. */
export const NOT_SEEDED_ALERT_THROTTLE_MS = 24 * HOUR_MS

export type MetricoolEnv = 'dev' | 'staging' | 'prod'

/**
 * Convex deployment name → Infisical environment. Each deployment holds its
 * own chain, so an alert must name the environment whose consent to redo.
 */
export const METRICOOL_DEPLOYMENT_ENVS: Readonly<Record<string, MetricoolEnv>> =
  {
    'adventurous-mastiff-582': 'dev',
    'lovable-lark-258': 'staging',
    'enduring-rat-447': 'prod',
  }

export type MetricoolDeployment = {
  deployment: string | null
  env: MetricoolEnv | null
}

/** Resolve the environment from a Convex URL (`CONVEX_CLOUD_URL`). */
export const metricoolDeploymentFromUrl = (
  url: string | undefined,
): MetricoolDeployment => {
  if (!url) return { deployment: null, env: null }
  let deployment: string
  try {
    deployment = deploymentNameFromUrl(url)
  } catch {
    return { deployment: null, env: null }
  }
  return { deployment, env: METRICOOL_DEPLOYMENT_ENVS[deployment] ?? null }
}

/** The exact command that re-runs the consent flow for one environment. */
export const metricoolReauthCommand = (env: MetricoolEnv | null): string => {
  const target = env ?? '<dev|staging|prod>'
  return `infisical run --env=${target} -- ${METRICOOL_REAUTH_COMMAND} --env ${target}`
}

export type MetricoolAuthRow = {
  accessToken: string
  refreshToken: string
  clientId: string
  expiresAt: number
  updatedAt: number
  version: number
  leaseHolder?: string
  leaseUntil?: number
  lastError?: string
  lastErrorAt?: number
  lastAlertAt?: number
  /** Set when Metricool rejected this chain's refresh token for good. */
  deadAt?: number
  deadReason?: string
  /** Refresh failures in a row on the current chain; reset on success. */
  consecutiveFailures?: number
}

export type FreshToken = {
  accessToken: string
  expiresAt: number
  version: number
}

export const isAccessTokenFresh = (
  row: Pick<MetricoolAuthRow, 'accessToken' | 'expiresAt'>,
  now: number,
  marginMs = ACCESS_TOKEN_MARGIN_MS,
): boolean => row.accessToken.length > 0 && now < row.expiresAt - marginMs

export const isLeaseHeldByOther = (
  row: Pick<MetricoolAuthRow, 'leaseHolder' | 'leaseUntil'>,
  holderId: string,
  now: number,
): boolean =>
  !!row.leaseHolder &&
  row.leaseHolder !== holderId &&
  (row.leaseUntil ?? 0) > now

/**
 * CAS rule for committing a rotated token. Only the version matters: if the
 * version is unchanged nobody else has rotated the chain, so the token we just
 * received is the only valid one and MUST be stored even if our lease lapsed
 * (dropping it would burn the chain).
 */
export const canCommitRotation = (
  row: Pick<MetricoolAuthRow, 'version'>,
  expectedVersion: number,
): boolean => row.version === expectedVersion

export type TokenEndpointResponse = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

export class MetricoolRefreshError extends Error {
  readonly status: number
  /** The token endpoint's response body (truncated), for classification. */
  readonly body: string
  constructor(message: string, status: number, body: string = message) {
    super(message)
    this.name = 'MetricoolRefreshError'
    this.status = status
    this.body = body
  }
}

export type RefreshFailureKind = 'dead' | 'transient'

/**
 * A refresh failure is `dead` only when Metricool answered 400/401 with an
 * OAuth error that means the chain itself is gone (`invalid_grant`: the
 * refresh token was consumed or revoked; `invalid_client`: the registered
 * client is gone). Only a human consent fixes those. Everything else —
 * 5xx, 429, timeouts, network errors, malformed success bodies — is
 * `transient` and the next attempt may succeed with the same token.
 */
export const classifyRefreshFailure = (
  status: number | undefined,
  body: string,
): RefreshFailureKind =>
  (status === 400 || status === 401) && /\binvalid_(grant|client)\b/u.test(body)
    ? 'dead'
    : 'transient'

export const classifyRefreshError = (error: unknown): RefreshFailureKind =>
  error instanceof MetricoolRefreshError
    ? classifyRefreshFailure(error.status, error.body)
    : 'transient'

export type RefreshFailure = {
  error: string
  kind: RefreshFailureKind
  /** The version whose refresh token was presented. */
  expectedVersion: number
}

/**
 * Row patch recording a failed refresh. A failure only counts against the
 * chain it was made with: if the version moved meanwhile, someone else
 * rotated (or re-seeded) and the failure says nothing about the live chain.
 */
export const refreshFailurePatch = (
  row: Pick<MetricoolAuthRow, 'version' | 'consecutiveFailures' | 'deadAt'>,
  failure: RefreshFailure,
  now: number,
): Partial<
  Pick<
    MetricoolAuthRow,
    | 'lastError'
    | 'lastErrorAt'
    | 'consecutiveFailures'
    | 'deadAt'
    | 'deadReason'
  >
> => {
  if (row.version !== failure.expectedVersion) return {}
  return {
    lastError: failure.error,
    lastErrorAt: now,
    consecutiveFailures: (row.consecutiveFailures ?? 0) + 1,
    ...(failure.kind === 'dead'
      ? { deadAt: row.deadAt ?? now, deadReason: failure.error }
      : {}),
  }
}

export type MetricoolAuthFailureKind = RefreshFailureKind | 'lease_timeout'

/** Every failure `ensureFreshMetricoolToken` throws, typed for alerting. */
export class MetricoolAuthError extends Error {
  readonly kind: MetricoolAuthFailureKind
  readonly consecutiveFailures: number
  constructor(
    kind: MetricoolAuthFailureKind,
    message: string,
    consecutiveFailures = 0,
  ) {
    super(message)
    this.name = 'MetricoolAuthError'
    this.kind = kind
    this.consecutiveFailures = consecutiveFailures
  }
}

/** Call Metricool's token endpoint with a refresh token. Never logs tokens. */
export const refreshAtMetricool = async (
  input: { refreshToken: string; clientId: string; now: number },
  fetchImpl: typeof fetch = fetch,
): Promise<{
  accessToken: string
  refreshToken: string
  expiresAt: number
}> => {
  const resp = await fetchImpl(METRICOOL_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: input.refreshToken,
      client_id: input.clientId,
    }),
    signal: AbortSignal.timeout(TOKEN_ENDPOINT_TIMEOUT_MS),
  })
  if (!resp.ok) {
    const body = (await resp.text()).slice(0, 300)
    throw new MetricoolRefreshError(
      `Metricool token refresh failed: HTTP ${resp.status} — ${body}`,
      resp.status,
      body,
    )
  }
  const data = (await resp.json()) as TokenEndpointResponse
  if (!data.access_token) {
    throw new MetricoolRefreshError(
      'Metricool token refresh returned no access_token',
      resp.status,
    )
  }
  return {
    accessToken: data.access_token,
    // Rotating: if Metricool ever stops returning one, the old one stays valid.
    refreshToken: data.refresh_token ?? input.refreshToken,
    expiresAt: input.now + (data.expires_in ?? 3600) * 1000,
  }
}

export type LeaseResult =
  | { acquired: true; row: MetricoolAuthRow }
  | { acquired: false; row: MetricoolAuthRow | null }

export type CommitResult = { committed: boolean; row: MetricoolAuthRow | null }

/** The storage + network operations the refresh loop needs. */
export type EnsureFreshDeps = {
  holderId: string
  now: () => number
  sleep: (ms: number) => Promise<void>
  readRow: () => Promise<MetricoolAuthRow | null>
  acquireLease: (holderId: string) => Promise<LeaseResult>
  commit: (input: {
    holderId: string
    expectedVersion: number
    accessToken: string
    refreshToken: string
    expiresAt: number
  }) => Promise<CommitResult>
  releaseLease: (input: {
    holderId: string
    failure?: RefreshFailure
  }) => Promise<void>
  refresh: (input: { refreshToken: string; clientId: string }) => Promise<{
    accessToken: string
    refreshToken: string
    expiresAt: number
  }>
}

export type EnsureFreshOptions = {
  /** Refresh even if the access token still looks valid (keep-alive). */
  force?: boolean
  /**
   * The access token a caller just got a 401 with. If the stored token is
   * already different (someone else rotated), it is returned without another
   * refresh; otherwise a refresh is forced.
   */
  rejectedAccessToken?: string
  waitForOtherHolderMs?: number
}

export type EnsureFreshResult =
  | { status: 'ok'; token: FreshToken; refreshed: boolean }
  | { status: 'not_seeded' }

const toFresh = (row: MetricoolAuthRow): FreshToken => ({
  accessToken: row.accessToken,
  expiresAt: row.expiresAt,
  version: row.version,
})

const deadError = (row: MetricoolAuthRow): MetricoolAuthError =>
  new MetricoolAuthError(
    'dead',
    `Metricool refresh chain is dead (${row.deadReason ?? 'rejected by Metricool'}) — re-auth required`,
    row.consecutiveFailures ?? 0,
  )

/**
 * Return a usable access token, refreshing under the lease when needed.
 *
 * - dead chain → throws at once; Metricool is never called again until a
 *   `seedToken` `replace` installs a new chain
 * - fresh token and no force → returned as-is
 * - lease held by someone else → poll until the version moves (bounded)
 * - lease acquired → refresh with the lease-time refresh token, CAS-commit
 * - refresh fails but the version moved meanwhile → use the newer token
 */
export const ensureFreshMetricoolToken = async (
  deps: EnsureFreshDeps,
  options: EnsureFreshOptions = {},
): Promise<EnsureFreshResult> => {
  const waitMs = options.waitForOtherHolderMs ?? WAIT_FOR_OTHER_HOLDER_MS
  const deadline = deps.now() + waitMs
  const startRow = await deps.readRow()
  if (!startRow) return { status: 'not_seeded' }
  if (startRow.deadAt !== undefined) throw deadError(startRow)
  const startVersion = startRow.version

  const needsRefresh = (row: MetricoolAuthRow): boolean => {
    // Someone rotated since we started → their token is new, use it.
    if (row.version !== startVersion)
      return !isAccessTokenFresh(row, deps.now())
    if (options.force) return true
    if (
      options.rejectedAccessToken !== undefined &&
      row.accessToken === options.rejectedAccessToken
    )
      return true
    return !isAccessTokenFresh(row, deps.now())
  }

  let row: MetricoolAuthRow | null = startRow
  for (;;) {
    if (!row) return { status: 'not_seeded' }
    if (row.deadAt !== undefined) throw deadError(row)
    if (!needsRefresh(row))
      return { status: 'ok', token: toFresh(row), refreshed: false }

    const lease = await deps.acquireLease(deps.holderId)
    if (!lease.acquired) {
      if (deps.now() >= deadline) {
        throw new MetricoolAuthError(
          'lease_timeout',
          'Timed out waiting for another holder to refresh the Metricool token',
        )
      }
      await deps.sleep(WAIT_POLL_MS)
      row = await deps.readRow()
      continue
    }

    // The lease-time row is authoritative: re-check before spending the
    // refresh token, a refresh may have landed between our read and the lease.
    if (lease.row.deadAt !== undefined) {
      await deps.releaseLease({ holderId: deps.holderId })
      throw deadError(lease.row)
    }
    if (!needsRefresh(lease.row)) {
      await deps.releaseLease({ holderId: deps.holderId })
      return { status: 'ok', token: toFresh(lease.row), refreshed: false }
    }

    let rotated: Awaited<ReturnType<EnsureFreshDeps['refresh']>>
    try {
      rotated = await deps.refresh({
        refreshToken: lease.row.refreshToken,
        clientId: lease.row.clientId,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const kind = classifyRefreshError(error)
      await deps.releaseLease({
        holderId: deps.holderId,
        failure: { error: message, kind, expectedVersion: lease.row.version },
      })
      const latest = await deps.readRow()
      if (
        latest &&
        latest.version !== lease.row.version &&
        isAccessTokenFresh(latest, deps.now())
      ) {
        return { status: 'ok', token: toFresh(latest), refreshed: false }
      }
      throw new MetricoolAuthError(
        kind,
        message,
        latest?.version === lease.row.version
          ? (latest.consecutiveFailures ?? 0)
          : 0,
      )
    }

    const commit = await deps.commit({
      holderId: deps.holderId,
      expectedVersion: lease.row.version,
      ...rotated,
    })
    if (commit.committed && commit.row) {
      return { status: 'ok', token: toFresh(commit.row), refreshed: true }
    }
    // CAS lost: another writer rotated after our lease lapsed. Our token is
    // still a valid access token for now, but the stored chain is the newer
    // one — prefer it.
    if (commit.row && isAccessTokenFresh(commit.row, deps.now())) {
      return { status: 'ok', token: toFresh(commit.row), refreshed: false }
    }
    return {
      status: 'ok',
      token: {
        accessToken: rotated.accessToken,
        expiresAt: rotated.expiresAt,
        version: -1,
      },
      refreshed: true,
    }
  }
}

/** Should a failure post a "re-auth needed" Slack alert right now? */
export const shouldAlert = (
  row: Pick<MetricoolAuthRow, 'lastAlertAt'> | null,
  now: number,
): boolean =>
  row?.lastAlertAt === undefined || now - row.lastAlertAt >= ALERT_THROTTLE_MS

/** May a "not seeded" alert go out, given when the last one did? */
export const shouldAlertNotSeeded = (
  lastAlertAt: number | null,
  now: number,
): boolean =>
  lastAlertAt === null || now - lastAlertAt >= NOT_SEEDED_ALERT_THROTTLE_MS

export type MetricoolAlertKind = 'dead' | 'transient' | 'stale' | 'not_seeded'

/**
 * Which alert, if any, a thrown refresh failure deserves.
 *
 * - dead → always (still throttled hourly by the caller)
 * - transient → only from the TRANSIENT_ALERT_THRESHOLD-th failure in a row
 * - lease timeout → never: another holder is mid-refresh, nothing is broken
 * - anything else (Convex/infra errors) → never: re-auth would not fix it
 */
export const alertKindForFailure = (
  error: unknown,
): MetricoolAlertKind | null => {
  if (!(error instanceof MetricoolAuthError)) return null
  if (error.kind === 'dead') return 'dead'
  if (
    error.kind === 'transient' &&
    error.consecutiveFailures >= TRANSIENT_ALERT_THRESHOLD
  )
    return 'transient'
  return null
}

const ALERT_TITLES: Record<MetricoolAlertKind, string> = {
  dead: 'Metricool re-auth needed',
  transient: 'Metricool token refresh keeps failing',
  stale: 'Metricool token chain is stale',
  not_seeded: 'Metricool not connected',
}

/** Slack alert content naming the environment and its exact fix command. */
export const buildMetricoolAlert = (input: {
  kind: MetricoolAlertKind
  reason: string
  convexUrl: string | undefined
}): { title: string; fields: { label: string; value: string }[] } => {
  const { deployment, env } = metricoolDeploymentFromUrl(input.convexUrl)
  const envLabel = env
    ? `${env} (${deployment})`
    : `unknown (${deployment ?? 'no CONVEX_CLOUD_URL'})`
  const command = metricoolReauthCommand(env)
  const fix =
    input.kind === 'transient'
      ? `Metricool's token endpoint failed ${TRANSIENT_ALERT_THRESHOLD}+ times in a row. If it persists, run \`${command}\` and approve the consent page.`
      : `Run \`${command}\` and approve the consent page.`
  return {
    title: `${ALERT_TITLES[input.kind]} — ${env ?? 'unknown env'}`,
    fields: [
      { label: 'Environment', value: envLabel },
      { label: 'Error', value: input.reason.slice(0, 500) },
      { label: 'Fix', value: fix },
    ],
  }
}

export type MetricoolHealthStatus = 'ok' | 'stale' | 'dead' | 'not_seeded'

export type MetricoolHealth = {
  status: MetricoolHealthStatus
  version: number | null
  updatedAt: number | null
  accessExpiresAt: number | null
  lastError: string | null
}

/**
 * Health of this deployment's chain. Never includes token material.
 *
 * - not_seeded: no row
 * - dead: Metricool rejected the chain; needs a human consent
 * - stale: not rotated for STALE_AFTER_MS (two missed keep-alives)
 * - ok: otherwise
 */
export const summarizeMetricoolHealth = (
  row: MetricoolAuthRow | null,
  now: number,
): MetricoolHealth => {
  if (!row) {
    return {
      status: 'not_seeded',
      version: null,
      updatedAt: null,
      accessExpiresAt: null,
      lastError: null,
    }
  }
  const status: MetricoolHealthStatus =
    row.deadAt !== undefined
      ? 'dead'
      : now - row.updatedAt > STALE_AFTER_MS
        ? 'stale'
        : 'ok'
  return {
    status,
    version: row.version,
    updatedAt: row.updatedAt,
    accessExpiresAt: row.expiresAt,
    lastError:
      (status === 'dead' ? row.deadReason : undefined) ?? row.lastError ?? null,
  }
}

/** Alert kind for a health status that must block posting, else null. */
export const alertKindForHealth = (
  status: MetricoolHealthStatus,
): MetricoolAlertKind | null => (status === 'ok' ? null : status)
