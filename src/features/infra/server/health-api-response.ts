import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'

type HealthConvexClient = {
  query: (reference: unknown, args: Record<string, unknown>) => Promise<unknown>
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      ...init?.headers,
    },
  })
}

/**
 * Identifies the build that is actually serving traffic.
 *
 * A release check that cannot name the release is not a release check: without
 * this, confirming "production is healthy" says nothing about *which* code was
 * healthy. Set at image build time; reported as `unknown` rather than omitted
 * when unset, so an unlabelled deploy is visible instead of silent.
 */
export function resolveReleaseIdentifier(
  env: {
    RELEASE_SHA?: string
    SOURCE_COMMIT?: string
    GIT_COMMIT_SHA?: string
    COMMIT_SHA?: string
  } = {
    RELEASE_SHA: process.env.RELEASE_SHA,
    SOURCE_COMMIT: process.env.SOURCE_COMMIT,
    GIT_COMMIT_SHA: process.env.GIT_COMMIT_SHA,
    COMMIT_SHA: process.env.COMMIT_SHA,
  },
  releaseFilePath = join(process.cwd(), '.output/release-sha'),
): string {
  for (const value of [
    env.RELEASE_SHA,
    env.SOURCE_COMMIT,
    env.GIT_COMMIT_SHA,
    env.COMMIT_SHA,
  ]) {
    const normalized = value?.trim()
    if (normalized) return normalized
  }

  try {
    const bakedRelease = readFileSync(releaseFilePath, 'utf8').trim()
    if (bakedRelease) return bakedRelease
  } catch {
    // Development and test runs may not have a built release artifact.
  }

  return 'unknown'
}

export async function createHealthApiResponse(
  clientOverride?: HealthConvexClient,
  timeoutMs = 5000,
): Promise<Response> {
  const release = resolveReleaseIdentifier()
  const startedAt = Date.now()
  try {
    const client = clientOverride ?? createRuntimeConvexHttpClient()
    const { api } = await import('../../../../convex/_generated/api')
    await Promise.race([
      // Point read on one appSettings doc — listPublicSessions does a full
      // index-range collect (whole sessions table per probe) which made this
      // health check one of the largest Database I/O consumers.
      client.query(api.maintenance.getStatus, {}),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('convex timeout')), timeoutMs),
      ),
    ])
    return json({
      ok: true,
      convex: 'reachable',
      latencyMs: Date.now() - startedAt,
      release,
    })
  } catch (error) {
    const message =
      error instanceof Error && error.message === 'convex timeout'
        ? 'convex timeout'
        : 'Dependency health check failed.'
    return json(
      {
        ok: false,
        convex: 'unreachable',
        latencyMs: Date.now() - startedAt,
        // Reported on the failure path too: an outage is exactly when you need
        // to know which build is deployed.
        release,
        error: message,
      },
      { status: 503 },
    )
  }
}
