import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createLogger } from '@/lib/logger'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { UNEXPECTED_PUBLIC_ERROR_MESSAGE } from '@/shared/errors/public-error-message'
import type { ExportTarget } from '../services/export-types'
import { exportGeneratorRevision } from '../services/export-generator-revision'
import {
  buildDownloadFromStableArtifact,
  buildExportFromStableArtifact,
} from '../services/stable-export-builder'
import {
  isExportBuildInputPayload,
  stableExportInputFromBuildInput,
} from './export-build-input'

const logger = createLogger('export')

type ExportConvexClient = Pick<ConvexHttpClient, 'query' | 'mutation'> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>

type ArtifactDownloadPayload = {
  export: {
    status: string
    requiresPayment?: boolean
    errorMessage?: string
    previewVersion?: number
  }
  artifact?: {
    status: string
    filename?: string
    contentType?: string
    errorMessage?: string
    previewVersion?: number
    generatorRevision?: string
  } | null
  storageUrl?: string | null
  latestPreviewVersion?: number
}

function normalizeTarget(target: string): ExportTarget | null {
  if (
    target === 'html' ||
    target === 'react' ||
    target === 'next' ||
    target === 'lakebed' ||
    target === 'convex'
  )
    return target
  if (target === 'nextjs') return 'next'
  return null
}

function createDownloadHeaders(contentType: string, filename: string) {
  const safeFilename =
    filename
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[._-]+|[._-]+$/g, '')
      .slice(0, 120) || 'download'
  return {
    'content-type': contentType,
    'content-disposition': `attachment; filename="${safeFilename}"`,
  }
}

const isPrivateIpv4Address = (hostname: string): boolean => {
  const parts = hostname.split('.').map(Number)
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false
  }
  const [first = 0, second = 0] = parts
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19)) ||
    first >= 224
  )
}

const isPrivateIpv6Address = (hostname: string): boolean => {
  const address = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return (
    address === '::' ||
    address === '::1' ||
    address.startsWith('fc') ||
    address.startsWith('fd') ||
    /^fe[89ab]/.test(address) ||
    address.startsWith('::ffff:127.') ||
    address.startsWith('::ffff:10.') ||
    address.startsWith('::ffff:192.168.')
  )
}

const isSafeArtifactStorageUrl = (value: string): boolean => {
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase()
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      hostname !== 'localhost' &&
      !hostname.endsWith('.localhost') &&
      !hostname.endsWith('.local') &&
      !isPrivateIpv4Address(hostname) &&
      !isPrivateIpv6Address(hostname)
    )
  } catch {
    return false
  }
}

// Re-export for callers that need the same SSRF check
export { isSafeArtifactStorageUrl as isSafeFetchUrl }

const isExpectedArtifactMediaType = (
  target: ExportTarget,
  contentType: string | undefined,
): boolean => {
  const normalized = contentType?.split(';', 1)[0]?.trim().toLowerCase()
  // A multi-page HTML site is a zip of every page; a single page is one file.
  return target === 'html'
    ? normalized === 'text/html' || normalized === 'application/zip'
    : normalized === 'application/zip'
}

const hasZipSignature = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
    (bytes[2] === 0x05 && bytes[3] === 0x06) ||
    (bytes[2] === 0x07 && bytes[3] === 0x08))

/** Maximum artifact download size — prevents OOM from corrupted/huge artifacts. */
const MAX_ARTIFACT_BYTES = 100 * 1024 * 1024 // 100 MB

const isValidArtifactBody = (
  target: ExportTarget,
  bytes: Uint8Array,
): boolean => {
  if (target !== 'html') return hasZipSignature(bytes)
  // Multi-page HTML site: a zip of every page.
  if (hasZipSignature(bytes)) return true
  if (bytes.byteLength === 0) return false
  // Refuse to serve renderer-error HTML as a download — same check as
  // buildExportOnDemand uses on the build input.
  const html = new TextDecoder().decode(bytes)
  if (/renderer-error|failed to render/i.test(html)) return false
  return true
}

const unavailableArtifactResponse = (): Response =>
  new Response('Export artifact is unavailable and could not be rebuilt.', {
    status: 502,
    headers: { 'content-type': 'text/plain' },
  })

function isExportConvexClient(
  value: Request | ExportConvexClient | undefined,
): value is ExportConvexClient {
  return value !== undefined && 'query' in value
}

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

function getOwnerSecret(request?: Request): string | undefined {
  if (!request) return undefined
  return request.headers.get('x-ship-fast-owner-secret') ?? undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isArtifactDownloadPayload(
  value: unknown,
): value is ArtifactDownloadPayload {
  if (!isRecord(value) || !isRecord(value.export)) return false
  const artifact = value.artifact
  return (
    typeof value.export.status === 'string' &&
    (value.export.requiresPayment === undefined ||
      typeof value.export.requiresPayment === 'boolean') &&
    (value.export.errorMessage === undefined ||
      typeof value.export.errorMessage === 'string') &&
    (value.export.previewVersion === undefined ||
      typeof value.export.previewVersion === 'number') &&
    (artifact === undefined ||
      artifact === null ||
      (isRecord(artifact) &&
        typeof artifact.status === 'string' &&
        (artifact.filename === undefined ||
          typeof artifact.filename === 'string') &&
        (artifact.contentType === undefined ||
          typeof artifact.contentType === 'string') &&
        (artifact.errorMessage === undefined ||
          typeof artifact.errorMessage === 'string') &&
        (artifact.previewVersion === undefined ||
          typeof artifact.previewVersion === 'number') &&
        (artifact.generatorRevision === undefined ||
          typeof artifact.generatorRevision === 'string'))) &&
    (value.storageUrl === undefined ||
      value.storageUrl === null ||
      typeof value.storageUrl === 'string') &&
    (value.latestPreviewVersion === undefined ||
      typeof value.latestPreviewVersion === 'number')
  )
}

function setClientAuth(client: ExportConvexClient, request?: Request) {
  if (!request) return
  const token = getBearerToken(request)
  if (token !== null) client.setAuth?.(token)
}

function errorStatus(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error)
  if (/FORBIDDEN|own/i.test(message)) return 403
  if (/AUTH_REQUIRED|Sign in/i.test(message)) return 401
  if (/NOT_FOUND|Validator: v\.id\("sessions"\)/i.test(message)) return 404
  if (/EXPORT_STALE|stale/i.test(message)) return 409
  if (/PAYMENT_REQUIRED|Subscribe|purchase/i.test(message)) return 402
  return 500
}

function textErrorResponse(error: unknown) {
  const status = errorStatus(error)
  return new Response(
    status === 500
      ? UNEXPECTED_PUBLIC_ERROR_MESSAGE
      : 'Export request could not be completed.',
    {
      status,
      headers: { 'content-type': 'text/plain' },
    },
  )
}

function buildingResponse(artifactStatus?: string) {
  return new Response(
    JSON.stringify({
      status: artifactStatus ?? 'queued',
      message: 'Export is still being prepared.',
    }),
    {
      status: 202,
      headers: { 'content-type': 'application/json' },
    },
  )
}

function responseFromBuiltExport(download: {
  body: string | Uint8Array
  contentType: string
  filename: string
}): Response {
  const body = (() => {
    if (typeof download.body === 'string') return download.body
    const arrayBuffer = new ArrayBuffer(download.body.byteLength)
    new Uint8Array(arrayBuffer).set(download.body)
    return arrayBuffer
  })()

  return new Response(body, {
    headers: createDownloadHeaders(download.contentType, download.filename),
  })
}

async function buildExportOnDemand(
  client: ExportConvexClient,
  sessionId: string,
  target: ExportTarget,
  anonymousOwnerSecret?: string,
): Promise<Response | null> {
  const logTag = 'EXPORT:' + target
  const buildInputResult = await client.query(
    api.sessions.getOwnedExportBuildInputByLookup,
    {
      lookup: sessionId,
      target,
      anonymousOwnerSecret,
    },
  )

  if (!isExportBuildInputPayload(buildInputResult)) {
    const logPayload = {
      sessionId,
      target,
      reason: 'failed_isExportBuildInputPayload',
      resultKeys:
        buildInputResult !== null && typeof buildInputResult === 'object'
          ? Object.keys(buildInputResult)
          : typeof buildInputResult,
      resultStatus:
        buildInputResult !== null &&
        typeof buildInputResult === 'object' &&
        'status' in buildInputResult
          ? (buildInputResult as Record<string, unknown>).status
          : undefined,
    }
    createLogger('export').warn('on_demand_build_input_invalid', logPayload)
    logger.error(logTag + ' build input invalid', logPayload)
    return null
  }

  // For HTML-based sessions (v3 engine), html is empty but source
  // has the content. For legacy HTML sessions, html has the content.
  // Either one is sufficient to build the export.
  const hasContent =
    buildInputResult.source.trim().length > 0 ||
    (buildInputResult.html?.trim().length ?? 0) > 0
  if (!hasContent) {
    const noContentPayload = {
      sessionId,
      target,
      sourceLength: buildInputResult.source.length,
      htmlLength: buildInputResult.html?.length ?? 0,
    }
    createLogger('export').warn('on_demand_build_no_content', noContentPayload)
    logger.error(logTag + ' no content to build', noContentPayload)
    return null
  }

  // Refuse to build from renderer-error HTML — this is a stored error page,
  // not real site content.
  const isRendererError =
    /renderer-error|failed to render/i.test(buildInputResult.source) ||
    /renderer-error|failed to render/i.test(buildInputResult.html ?? '')
  if (isRendererError) {
    logger.error(logTag + ' refusing to build from renderer-error HTML')
    return null
  }

  // Prepare the session render data — ONE function bakes edits,
  // translations, logo, and theme into every page's source. All targets
  // consume this prepared output. No target applies transformations itself.
  const stableInput = stableExportInputFromBuildInput(buildInputResult, target)
  const artifact = await buildExportFromStableArtifact(stableInput)
  const download = await buildDownloadFromStableArtifact(
    stableInput,
    artifact.files,
    artifact.download,
  )
  return responseFromBuiltExport(download)
}

export async function createExportResponse(
  sessionId: string,
  target: string,
  requestOrClient?: Request | ExportConvexClient,
  clientOverride?: ExportConvexClient,
): Promise<Response> {
  logger.error('EXPORT:' + target + ' createExportResponse START', {
    sessionId,
    target,
  })
  const normalizedTarget = normalizeTarget(target)
  if (normalizedTarget === null) {
    logger.error('EXPORT:' + target + ' unsupported target')
    return new Response('Unsupported export target', {
      status: 400,
      headers: { 'content-type': 'text/plain' },
    })
  }

  const logTag = 'EXPORT:' + normalizedTarget

  try {
    const client = isExportConvexClient(requestOrClient)
      ? requestOrClient
      : (clientOverride ?? createRuntimeConvexHttpClient())
    const request = isExportConvexClient(requestOrClient)
      ? undefined
      : requestOrClient
    setClientAuth(client, request)
    const downloadResult = await client.query(
      api.sessions.getOwnedExportArtifactDownloadByLookup,
      {
        lookup: sessionId,
        target: normalizedTarget,
        anonymousOwnerSecret: getOwnerSecret(request),
      },
    )
    logger.error(logTag + ' download query result', {
      hasResult: downloadResult !== null,
      isArtifactPayload: isArtifactDownloadPayload(downloadResult),
      exportStatus: downloadResult?.export?.status,
      artifactStatus: downloadResult?.artifact?.status,
      hasStorageUrl: !!downloadResult?.storageUrl,
    })
    const download =
      downloadResult === null
        ? null
        : isArtifactDownloadPayload(downloadResult)
          ? downloadResult
          : null

    if (download === null) {
      logger.error(logTag + ' download is null, kicking off build')
      // No export record exists yet — kick off the build so the next request
      // finds a ready artifact instead of returning 404 again.
      try {
        await client.mutation(api.sessions.ensureExportArtifactByLookup, {
          lookup: sessionId,
          target: normalizedTarget,
          anonymousOwnerSecret: getOwnerSecret(request),
        })
      } catch (ensureError) {
        createLogger('export').warn('ensure_artifact_failed', {
          sessionId,
          target: normalizedTarget,
          phase: 'no_export_record',
          error:
            ensureError instanceof Error
              ? ensureError.message
              : String(ensureError),
        })
      }

      // The export record now exists with entitlement info. Re-query to
      // enforce the payment gate, then attempt a synchronous on-demand
      // build so the user gets the file now instead of a 202 "still being
      // prepared" response.
      try {
        const reQuery = await client.query(
          api.sessions.getOwnedExportArtifactDownloadByLookup,
          {
            lookup: sessionId,
            target: normalizedTarget,
            anonymousOwnerSecret: getOwnerSecret(request),
          },
        )
        const reDownload =
          reQuery !== null && isArtifactDownloadPayload(reQuery)
            ? reQuery
            : null
        if (
          reDownload !== null &&
          (reDownload.export.status === 'payment_required' ||
            reDownload.export.requiresPayment === true)
        ) {
          return new Response(
            reDownload.export.errorMessage ??
              'Subscribe to Pro or purchase download credits to export ZIP files.',
            {
              status: 402,
              headers: { 'content-type': 'text/plain' },
            },
          )
        }
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        const errorPayload = {
          sessionId,
          target: normalizedTarget,
          phase: 'no_export_record',
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
          stack:
            onDemandError instanceof Error ? onDemandError.stack : undefined,
        }
        createLogger('export').warn('on_demand_build_failed', errorPayload)
        logger.error(
          logTag + ' on-demand build failed (no_export_record)',
          errorPayload,
        )
      }

      createLogger('export').warn('export_returning_202', {
        sessionId,
        target: normalizedTarget,
        phase: 'no_export_record',
      })
      return buildingResponse('queued')
    }

    const exportRecord = download.export
    if (
      exportRecord.status === 'payment_required' ||
      exportRecord.requiresPayment === true
    ) {
      return new Response(
        exportRecord.errorMessage ??
          'Subscribe to Pro or purchase download credits to export ZIP files.',
        {
          status: 402,
          headers: { 'content-type': 'text/plain' },
        },
      )
    }

    if (exportRecord.status !== 'ready') {
      // The Convex artifact may still be building but the preview is ready
      // — build synchronously instead of returning 202. Payment has
      // already been checked above.
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        const errorPayload = {
          sessionId,
          target: normalizedTarget,
          phase: 'export_not_ready',
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
          stack:
            onDemandError instanceof Error ? onDemandError.stack : undefined,
        }
        createLogger('export').warn('on_demand_build_failed', errorPayload)
        logger.error(
          logTag + ' on-demand build failed (export_not_ready)',
          errorPayload,
        )
      }
      return buildingResponse(exportRecord.status)
    }

    // HTML and Lakebed exports are always rebuilt on-demand in the server
    // runtime. HTML uses buildHtmlAppHtml (same source of truth as gallery
    // preview). Lakebed uses buildLakebedProjectFilesFromHtml (HTML
    // project builder + esbuild — neither can run inside Convex).
    //
    // This MUST happen BEFORE the stale/version/generatorRevision checks —
    // those checks only make sense for targets that serve pre-built Convex
    // artifacts (react, next). HTML and Lakebed always rebuild from the
    // session's live source, so a stale artifact revision or version
    // mismatch must NOT block the download.
    if (normalizedTarget === 'html' || normalizedTarget === 'lakebed') {
      logger.error(logTag + ' entering on-demand build path', {
        target: normalizedTarget,
      })
      const onDemand = await buildExportOnDemand(
        client,
        sessionId,
        normalizedTarget,
        getOwnerSecret(request),
      )
      logger.error(logTag + ' on-demand build result', {
        hasResult: !!onDemand,
      })
      if (onDemand) return onDemand
      const nullPayload = {
        sessionId,
        target: normalizedTarget,
        artifactStatus: download.artifact?.status,
        hasStorageUrl: !!download.storageUrl,
        exportStatus: exportRecord.status,
        previewVersion: exportRecord.previewVersion,
      }
      createLogger('export').warn('on_demand_returned_null', nullPayload)
      logger.error(logTag + ' on-demand build returned null', nullPayload)
      // If the artifact failed, surface the real error message instead
      // of a generic 502.
      if (download.artifact?.status === 'failed') {
        return new Response(
          download.artifact.errorMessage ?? 'Export artifact failed.',
          {
            status: 409,
            headers: { 'content-type': 'text/plain' },
          },
        )
      }
      if (download.artifact?.status !== 'ready' || !download.storageUrl) {
        return unavailableArtifactResponse()
      }
    }

    if (download.artifact?.status === 'failed') {
      // Artifact failed — try on-demand rebuild before giving up.
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after failed artifact', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return new Response(
        download.artifact.errorMessage ?? 'Export artifact failed.',
        {
          status: 409,
          headers: { 'content-type': 'text/plain' },
        },
      )
    }

    if (download.artifact?.status !== 'ready' || !download.storageUrl) {
      // Artifact not ready — try on-demand rebuild before giving up.
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after not-ready artifact', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }

    if (
      download.artifact.previewVersion !== download.latestPreviewVersion ||
      (exportRecord.previewVersion !== undefined &&
        download.artifact.previewVersion !== exportRecord.previewVersion)
    ) {
      // Stale — rebuild on-demand instead of erroring.
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after stale artifact', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }

    if (
      download.artifact?.status === 'ready' &&
      download.artifact.generatorRevision !==
        exportGeneratorRevision(normalizedTarget)
    ) {
      // Generator revision mismatch — rebuild on-demand instead of erroring.
      logger.error(
        logTag + ' generatorRevision mismatch, attempting on-demand rebuild',
        {
          artifactRevision: download.artifact.generatorRevision,
          expectedRevision: exportGeneratorRevision(normalizedTarget),
        },
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after revision mismatch', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }

    if (
      !isExpectedArtifactMediaType(
        normalizedTarget,
        download.artifact.contentType,
      ) ||
      !isSafeArtifactStorageUrl(download.storageUrl)
    ) {
      logger.error(
        logTag + ' invalid artifact metadata, attempting on-demand rebuild',
        {
          contentType: download.artifact.contentType,
          storageUrl: download.storageUrl?.slice(0, 50),
        },
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(
          logTag + ' on-demand rebuild after invalid metadata failed',
          {
            error:
              onDemandError instanceof Error
                ? onDemandError.message
                : String(onDemandError),
          },
        )
      }
      return new Response('Export artifact metadata is invalid.', {
        status: 422,
        headers: { 'content-type': 'text/plain' },
      })
    }

    let artifactResponse: Response
    try {
      artifactResponse = await fetch(download.storageUrl)
    } catch (fetchError) {
      logger.error(
        logTag + ' fetch storage URL failed, attempting on-demand rebuild',
        {
          error:
            fetchError instanceof Error
              ? fetchError.message
              : String(fetchError),
        },
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after fetch fail', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }
    if (!artifactResponse.ok || artifactResponse.body === null) {
      logger.error(
        logTag + ' storage response not ok, attempting on-demand rebuild',
        {
          status: artifactResponse.status,
          hasBody: artifactResponse.body !== null,
        },
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after bad storage response', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }

    const artifactBytes = new Uint8Array(await artifactResponse.arrayBuffer())
    if (artifactBytes.byteLength > MAX_ARTIFACT_BYTES) {
      logger.error(
        logTag + ' artifact too large, attempting on-demand rebuild',
        {
          byteLength: artifactBytes.byteLength,
          maxBytes: MAX_ARTIFACT_BYTES,
        },
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after oversize artifact', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }
    if (!isValidArtifactBody(normalizedTarget, artifactBytes)) {
      logger.error(
        logTag + ' invalid artifact body, attempting on-demand rebuild',
      )
      try {
        const onDemand = await buildExportOnDemand(
          client,
          sessionId,
          normalizedTarget,
          getOwnerSecret(request),
        )
        if (onDemand) return onDemand
      } catch (onDemandError) {
        logger.error(logTag + ' on-demand rebuild after invalid body', {
          error:
            onDemandError instanceof Error
              ? onDemandError.message
              : String(onDemandError),
        })
      }
      return unavailableArtifactResponse()
    }

    return new Response(artifactBytes, {
      headers: createDownloadHeaders(
        download.artifact.contentType ?? 'application/octet-stream',
        download.artifact.filename ?? `${sessionId}-${normalizedTarget}.zip`,
      ),
    })
  } catch (error) {
    const errorPayload = {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      sessionId,
      target: normalizedTarget,
    }
    createLogger('export').error('export_failed', errorPayload)
    logger.error(logTag + ' createExportResponse failed', errorPayload)
    return textErrorResponse(error)
  }
}
