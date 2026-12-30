import { createHash, randomUUID } from 'node:crypto'

import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { createLogger } from '@/lib/logger'
import { checkRateLimit, downloadHits, exportHits } from '@/lib/rate-limit'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import {
  downloadUrlWithGrant,
  issueDownloadGrant,
  verifyDownloadGrant,
  type DownloadActorClass,
} from '@/features/exports/services/download-grant'
import { createExportResponse } from './create-export-response'

const logger = createLogger('export')

/**
 * Signing key for download grants.
 *
 * Reuses the single shared server secret rather than adding another required
 * variable: each extra env var is one more that can be missing on a deployment
 * and take a code path down with it, and this one is already server-only and
 * length-validated by the production config drift check.
 */
const GRANT_SECRET_ENV = 'SHARE_BONUS_MUTATION_SECRET'

const grantSecret = (): string => process.env[GRANT_SECRET_ENV] ?? ''

/**
 * Stable, non-reversible identifier for the actor a grant is minted for.
 *
 * Hashed so the credential itself never lands inside a URL the user can see,
 * copy into a support ticket, or leave in browser history.
 */
function actorIdFor(credential: string): string {
  return createHash('sha256')
    .update(credential, 'utf8')
    .digest('hex')
    .slice(0, 32)
}

function resolveGrantActor(request: Request): {
  actorClass: DownloadActorClass
  actorId: string
} {
  const bearer = getBearerToken(request)
  if (bearer !== null) {
    return { actorClass: 'user', actorId: actorIdFor(bearer) }
  }
  const ownerSecret = readOwnerSecretHeader(request)
  if (ownerSecret !== undefined) {
    return { actorClass: 'anonymous', actorId: actorIdFor(ownerSecret) }
  }
  return { actorClass: 'anonymous', actorId: 'unauthenticated' }
}

function isReadyExportResult(
  value: unknown,
): value is { status?: string; previewVersion?: number } {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Rejects a download that does not carry a valid grant for exactly this
 * session and target; returns `null` when it does.
 */
function denyUngrantedDownload(
  request: Request,
  sessionId: string,
  target: ExportTarget,
): Response | null {
  const grant = new URL(request.url).searchParams.get('grant') ?? ''
  const verification = verifyDownloadGrant(grant, {
    secret: grantSecret(),
    now: Date.now(),
  })

  // One message and one status for every failure mode. Distinguishing
  // "expired" from "forged" tells an attacker which half of the token to keep
  // working on.
  const refused = json(
    { error: 'This download link is no longer valid. Export again.' },
    { status: 403 },
  )
  if (!verification.ok) return refused

  // The grant must authorise *this* resource: without this a valid grant for
  // one export would download any other.
  return verification.claims.sessionId === sessionId &&
    verification.claims.target === target
    ? null
    : refused
}

type ExportApiClient = Pick<ConvexHttpClient, 'query' | 'mutation'> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>
type ExportTarget = 'html' | 'react' | 'next' | 'lakebed' | 'convex'

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (!text.trim()) return {}
  const parsed: unknown = JSON.parse(text)
  return isJsonObject(parsed) ? parsed : {}
}

function normalizeTarget(value: unknown): ExportTarget | null {
  switch (value) {
    case 'html':
    case 'react':
    case 'next':
    case 'lakebed':
    case 'convex':
      return value
    default:
      return null
  }
}

// Owner secrets travel only in the canonical header. See
// `src/shared/http/owner-secret.ts` for why body/query transports are refused.

function createClient(clientOverride?: ExportApiClient): ExportApiClient {
  return clientOverride ?? createRuntimeConvexHttpClient()
}

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

function setClientAuth(client: ExportApiClient, request: Request) {
  const token = getBearerToken(request)
  if (token !== null) client.setAuth?.(token)
}

export async function createSessionExportResponse(
  sessionId: string,
  request: Request,
  clientOverride?: ExportApiClient,
): Promise<Response> {
  logger.error('export_session_export_response_start', {
    sessionId,
  })
  // Rate limit: max 10 export requests per 10 minutes per IP. Prevents
  // compute exhaustion from spamming export build requests.
  const ipHash = hashClientIp(getClientIp(request))
  if (!checkRateLimit(ipHash, exportHits, 10, 10 * 60 * 1000)) {
    return json(
      { error: 'Too many export requests. Please wait a few minutes.' },
      { status: 429 },
    )
  }

  let body: Record<string, unknown>
  try {
    body = await readJsonBody(request)
  } catch {
    logger.error('export_post_invalid_json_body')
    return json({ error: 'Invalid export request.' }, { status: 400 })
  }

  const target = normalizeTarget(body.target ?? body.exportTarget)
  if (target === null) {
    logger.error('export_post_unsupported_target', {
      target: body.target ?? body.exportTarget,
    })
    return json(
      { error: 'Export target must be html, react, next, lakebed, or convex.' },
      { status: 400 },
    )
  }

  try {
    const client = createClient(clientOverride)
    setClientAuth(client, request)
    const result = await client.mutation(api.sessions.createExportByLookup, {
      lookup: sessionId,
      target,
      anonymousOwnerSecret: readOwnerSecretHeader(request),
    })

    // A download URL is a signed capability, not a guessable path. It is minted
    // only after the mutation above has validated ownership and entitlement —
    // the grant records that decision, it never makes it.
    const secret = grantSecret()
    const ready =
      isReadyExportResult(result) && result.status === 'ready' && secret !== ''
    if (!ready) {
      // Log WHY the download URL is being stripped — this was previously
      // silent, making it impossible to diagnose why exports didn't download.
      const reason = !isReadyExportResult(result)
        ? 'invalid_result_shape'
        : result.status !== 'ready'
          ? `status_${result?.status ?? 'unknown'}`
          : secret === ''
            ? 'grant_secret_empty'
            : 'unknown'
      const logPayload = {
        sessionId,
        target,
        reason,
        hasResult: result !== null && typeof result === 'object',
        resultStatus: isReadyExportResult(result) ? result.status : undefined,
        hasGrantSecret: secret !== '',
      }
      createLogger('export').warn('create_export_not_ready', logPayload)
      return json({ ...result, downloadUrl: undefined })
    }

    const actor = resolveGrantActor(request)
    const grant = issueDownloadGrant({
      sessionId,
      target,
      actorClass: actor.actorClass,
      actorId: actor.actorId,
      artifactVersion:
        typeof result.previewVersion === 'number' ? result.previewVersion : 0,
      nonce: randomUUID(),
      issuedAt: Date.now(),
      secret,
    })

    return json({
      ...result,
      downloadUrl: downloadUrlWithGrant(sessionId, target, grant),
    })
  } catch (error) {
    // Log the full error — this was previously a silent catch that made
    // export failures invisible. Include the error message and stack so
    // the log is actionable, not just "Export request failed."
    const errorPayload = {
      sessionId,
      target,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }
    createLogger('export').error('create_export_failed', errorPayload)
    return json({ error: 'Export request failed.' }, { status: 503 })
  }
}

export async function createSessionDownloadResponse(
  sessionId: string,
  target: string,
  requestOrClient?: Request | ExportApiClient,
): Promise<Response> {
  logger.error('export_session_download_response_start', {
    sessionId,
    target,
  })
  const normalizedTarget = normalizeTarget(target)
  if (normalizedTarget === null) {
    logger.error('export_download_unsupported_target', { target })
    return new Response('Unsupported export target', {
      status: 400,
      headers: { 'content-type': 'text/plain' },
    })
  }

  // Rate limit downloads: max 20 per 10 minutes per IP.
  if (requestOrClient instanceof Request) {
    const ipHash = hashClientIp(getClientIp(requestOrClient))
    if (!checkRateLimit(ipHash, downloadHits, 20, 10 * 60 * 1000)) {
      logger.error('export_download_rate_limited', {
        target: normalizedTarget,
      })
      return new Response(
        JSON.stringify({
          error: 'Too many downloads. Please wait a few minutes.',
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      )
    }

    // Capability check before any session lookup, so an unsigned or expired
    // grant cannot be used to probe which session ids exist.
    const denial = denyUngrantedDownload(
      requestOrClient,
      sessionId,
      normalizedTarget,
    )
    if (denial !== null) {
      const grantParam =
        new URL(requestOrClient.url).searchParams.get('grant') ?? ''
      logger.error('export_download_grant_denied', {
        sessionId,
        target: normalizedTarget,
        grantLength: grantParam.length,
        grantPrefix: grantParam.slice(0, 20),
        hasSecret: grantSecret() !== '',
      })
      return denial
    }
    logger.error('export_download_grant_verified', {
      target: normalizedTarget,
    })
  }

  logger.error('export_calling_create_export_response', {
    sessionId,
    target: normalizedTarget,
  })
  return await createExportResponse(
    sessionId,
    normalizedTarget,
    requestOrClient,
  )
}
