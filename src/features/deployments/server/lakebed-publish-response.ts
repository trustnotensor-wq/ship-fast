import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { containsHandoffMarkers } from '../../../../convex/lib/preview_html_safety'
import { createLogger } from '@/lib/logger'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import {
  validateRazorpayDeploymentCredentials,
  type RazorpayDeploymentCredentials,
} from '@/features/deployments/services/razorpay-deployment-credentials'
import { deployLakebedProjectFiles } from '@/features/deployments/server/lakebed-deploy-service'
import { buildLakebedProjectFilesFromHtml } from '@/features/exports/services/lakebed-html-project-builder'
import {
  isExportBuildInputPayload,
  stableExportInputFromBuildInput,
} from '@/features/exports/server/export-build-input'

type LakebedPublishClient = Pick<
  ConvexHttpClient,
  'action' | 'mutation' | 'query'
> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>

type LakebedPublishBody = {
  razorpay?: RazorpayDeploymentCredentials
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  })
}

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

function isLakebedPublishBody(value: unknown): value is LakebedPublishBody {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (!('razorpay' in value) ||
      (value.razorpay !== null &&
        typeof value.razorpay === 'object' &&
        !Array.isArray(value.razorpay) &&
        'environment' in value.razorpay &&
        (value.razorpay.environment === 'test' ||
          value.razorpay.environment === 'live') &&
        'keyId' in value.razorpay &&
        typeof value.razorpay.keyId === 'string' &&
        'keySecret' in value.razorpay &&
        typeof value.razorpay.keySecret === 'string'))
  )
}

function isLakebedArtifactStatus(
  value: unknown,
): value is { status?: string; filesUrl?: string | null } {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (!('status' in value) || typeof value.status === 'string') &&
    (!('filesUrl' in value) ||
      typeof value.filesUrl === 'string' ||
      value.filesUrl === null)
  )
}

function isPaymentRequiredError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /PAYMENT_REQUIRED|Subscribe|purchase/i.test(message)
}

export async function createLakebedPublishResponse(
  request: Request,
  sessionId: string,
  clientOverride?: LakebedPublishClient,
  deployOverride?: typeof deployLakebedProjectFiles,
): Promise<Response> {
  const logTag = 'EXPORT:lakebed'
  let body: LakebedPublishBody = {}
  let invalidBody = false

  try {
    const parsed = await request.json()
    if (isLakebedPublishBody(parsed)) body = parsed
    else invalidBody = true
  } catch {
    console.error(logTag + ' JSON body parse failed, using empty body')
    body = {}
  }

  if (invalidBody) {
    console.error(logTag + ' invalid publish body')
    return json({ error: 'Invalid Lakebed publish request.' }, { status: 400 })
  }

  if (body.razorpay !== undefined) {
    const credentialError = validateRazorpayDeploymentCredentials(body.razorpay)
    if (credentialError !== undefined) {
      console.error(logTag + ' invalid razorpay credentials:', credentialError)
      return json({ error: credentialError }, { status: 400 })
    }
  }

  // Owner secrets travel only in the canonical header. See
  // `src/shared/http/owner-secret.ts` for why body/query transports are refused.
  const anonymousOwnerSecret = readOwnerSecretHeader(request)

  try {
    const client = clientOverride ?? createRuntimeConvexHttpClient(60_000)
    const token = getBearerToken(request)
    if (token !== null) client.setAuth?.(token)

    // Server-side payment gate — block non-entitled users before any deploy
    // compute starts. Mirrors the export entitlement check pattern.
    try {
      await client.mutation(
        api.sessions.assertLakebedDeploymentEntitlementByLookup,
        {
          lookup: sessionId,
          anonymousOwnerSecret,
        },
      )
    } catch (error) {
      if (isPaymentRequiredError(error)) {
        const message = error instanceof Error ? error.message : undefined
        console.error(logTag + ' payment required for deployment')
        return json(
          {
            error: /Subscribe to Pro|purchase download credits/i.test(
              message ?? '',
            )
              ? message
              : 'Subscribe to Pro or purchase download credits to deploy to Lakebed.',
          },
          { status: 402 },
        )
      }
      throw error
    }

    const existing = await client.query(
      api.sessions.getDeploymentStatusByLookup,
      {
        lookup: sessionId,
      },
    )
    if (existing?.provider === 'lakebed' && existing.status === 'failed') {
      console.error(logTag + ' previous deployment failed', {
        status: existing.status,
      })
      return json(
        {
          status: existing.status,
          error: 'Lakebed deployment failed.',
        },
        { status: 500 },
      )
    }

    // Ensure the lakebed artifact build has been kicked off before checking
    // its status. Without this, a direct publish attempt (e.g. admin bypassing
    // the client-side prepare flow) would see a non-ready artifact and return
    // "still being prepared" without ever starting the build.
    try {
      await client.mutation(api.sessions.ensureExportArtifactByLookup, {
        lookup: sessionId,
        target: 'lakebed' as const,
        anonymousOwnerSecret,
      })
    } catch (ensureError) {
      console.error(
        logTag + ' ensureExportArtifact failed (may be in-flight):',
        ensureError instanceof Error
          ? ensureError.message
          : String(ensureError),
      )
    }

    const artifactResult = await client.query(
      api.sessions.getOwnedLakebedDeploymentArtifactByLookup,
      {
        lookup: sessionId,
        anonymousOwnerSecret,
      },
    )
    const artifact = isLakebedArtifactStatus(artifactResult)
      ? artifactResult
      : { status: 'queued', filesUrl: null }
    if (artifact.status !== 'ready' || !artifact.filesUrl) {
      console.error(logTag + ' artifact not ready', {
        status: artifact.status,
        hasFilesUrl: !!artifact.filesUrl,
      })
      return json(
        {
          status: artifact.status ?? 'queued',
          error: 'Lakebed app is still being prepared.',
        },
        { status: 202 },
      )
    }

    try {
      const filesResponse = await fetch(artifact.filesUrl)
      if (filesResponse.ok) {
        const filesJson = (await filesResponse.json()) as {
          files?: Record<string, string>
        }
        const fileContents = Object.values(filesJson.files ?? {}).join('\n')
        if (containsHandoffMarkers(fileContents)) {
          console.error(
            logTag + ' artifact contains handoff markers — not a rendered site',
          )
          return json(
            { error: 'Export artifact is not a rendered static site.' },
            { status: 409 },
          )
        }
      }
    } catch (fetchError) {
      console.error(
        logTag + ' artifact fetch failed (non-fatal, proceeding):',
        fetchError instanceof Error ? fetchError.message : String(fetchError),
      )
    }

    // Build from the stored rendered HTML documents — home plus every
    // subpage — prepared by the same function as the Lakebed download
    // (edits, translations, logo, theme). No source-code conversion is
    // required at publish time.
    const buildInput: unknown = await client.query(
      api.sessions.getOwnedExportBuildInputByLookup,
      {
        lookup: sessionId,
        target: 'lakebed' as const,
        anonymousOwnerSecret,
      },
    )

    if (!isExportBuildInputPayload(buildInput) || !buildInput.html?.trim()) {
      return json(
        {
          error:
            'Lakebed deploy renders from the stored HTML document. Regenerate the site before deploying.',
        },
        { status: 409 },
      )
    }

    const { artifact: prepared } = stableExportInputFromBuildInput(
      buildInput,
      'lakebed',
    )
    const { files } = await buildLakebedProjectFilesFromHtml({
      html: prepared.html,
      ...(prepared.pages === undefined ? {} : { pages: prepared.pages }),
      sessionId,
      ...(buildInput.siteSpecJson === undefined
        ? {}
        : { siteSpecJson: buildInput.siteSpecJson }),
    })

    const existingDeployment = await client
      .query(api.sessions.getLakebedDeploymentTarget, {
        lookup: sessionId,
        secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      })
      .catch((err) => {
        console.error(
          logTag + ' getLakebedDeploymentTarget failed:',
          err instanceof Error ? err.message : String(err),
        )
        return null
      })

    const deployed = await (deployOverride ?? deployLakebedProjectFiles)({
      existingDeployment: existingDeployment ?? undefined,
      files,
    })

    const result = await client.mutation(
      api.sessions.recordLakebedDeploySuccess,
      {
        sessionId,
        previewVersion: artifactResult?.previewVersion ?? 0,
        url: deployed.url,
        deployId: deployed.deployId,
        claimUrl: deployed.claimUrl,
        artifactHash: deployed.artifactHash,
        clientBundleHash: deployed.clientBundleHash,
        clientBundleBytes: deployed.clientBundleBytes,
        requestBodyBytes: deployed.requestBodyBytes,
        serverBundleBytes: deployed.serverBundleBytes,
        sourceFileCount: deployed.sourceFileCount,
        expiresAt: deployed.expiresAt,
        inspectPolicy: deployed.inspectPolicy,
        secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      },
    )

    console.error(logTag + ' deploy success', { url: deployed.url })
    return json(result)
  } catch (error) {
    const errorPayload = {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      sessionId,
    }
    createLogger('lakebed_publish').error('publish_failed', errorPayload)
    console.error(logTag + ' publish failed:', JSON.stringify(errorPayload))
    if (isPaymentRequiredError(error)) {
      const message = error instanceof Error ? error.message : undefined
      return json(
        {
          error: /Subscribe to Pro|purchase download credits/i.test(
            message ?? '',
          )
            ? message
            : 'Subscribe to Pro or purchase download credits to deploy to Lakebed.',
        },
        { status: 402 },
      )
    }
    return json({ error: 'Lakebed publish failed.' }, { status: 500 })
  }
}
