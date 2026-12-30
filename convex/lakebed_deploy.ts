'use node'

import { api, internal } from './_generated/api'
import { action } from './_generated/server'
import { v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import type { ActionCtx } from './_generated/server'
import type { LakebedDeployResult } from '../src/features/deployments/server/lakebed-deploy-service'
import type { StableExportInput } from '../src/features/exports/services/stable-artifact-contract'
import { publishPreviewArgs } from './lib/session/session_validators'
import { createConvexLogger } from './lib/logger'
import type { SessionEditOverride } from './lib/edit_helpers'
import type { CachedSourceTranslation } from './lib/session/session_translation_cache_helpers'

type PreparedLakebedDeployment = {
  sessionId: Id<'sessions'>
  prompt?: string
  source: string
  generatedSource?: string
  edits?: SessionEditOverride[]
  translations?: CachedSourceTranslation[]
  sourceKind?: 'html' | 'generated'
  siteSpecJson?: string
  previewHtml?: string
  html?: string
  /** Every non-home page of a multi-page site (route + raw HTML document). */
  pages?: Array<{ route: string; source: string }>
  previewVersion: number
  themeName?: string
  isDark?: boolean
  locale?: string
  includeBadge?: boolean
  selectedBrandLogo?: {
    name: string
    domain: string | null
    brandId: string | null
    icon: string | null
    logo: string | null
  } | null
}

type LakebedProjectFiles = {
  files: Record<string, string>
  fileCount: number
  projectName: string
}

export function lakebedExportInputForDeployment(
  prepared: PreparedLakebedDeployment,
): StableExportInput {
  const locale = prepared.locale?.trim().replaceAll('_', '-') || 'en'

  return {
    artifact: {
      html: prepared.previewHtml ?? prepared.html ?? '',
      pages: (prepared.pages ?? []).map((page) => ({
        route: page.route,
        html: page.source,
      })),
      generatedSource: prepared.source,
      ...(prepared.siteSpecJson ? { siteSpecJson: prepared.siteSpecJson } : {}),
    },
    sessionId: prepared.sessionId,
    target: 'lakebed',
    theme: {
      name: prepared.themeName,
      isDark: prepared.isDark,
      locale,
    },
    localization: {
      locale,
      translations:
        (prepared.translations as Array<{
          sourceText: string
          translation: string
        }>) ?? [],
    },
    includeBadge: prepared.includeBadge === true,
    prompt: prepared.prompt,
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const lakebedLogger = createConvexLogger('lakebed_deploy')

function logLakebedDeploy(
  sessionId: string,
  message: string,
  details: Record<string, unknown> = {},
) {
  lakebedLogger.info(message, { sessionId, ...details })
}

function successArgs(
  prepared: PreparedLakebedDeployment,
  requestedSlug: string | undefined,
  deployed: LakebedDeployResult,
) {
  return {
    sessionId: prepared.sessionId,
    requestedSlug,
    previewVersion: prepared.previewVersion,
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
  }
}

async function recordLakebedDeployProgress(
  ctx: ActionCtx,
  prepared: Pick<PreparedLakebedDeployment, 'sessionId' | 'previewVersion'>,
  stageKey: string,
) {
  await ctx.runMutation(internal.sessions.updateExportArtifactProgress, {
    sessionId: prepared.sessionId,
    target: 'lakebed',
    previewVersion: prepared.previewVersion,
    stageKey,
    willDeploy: true,
  })
}

function isPrebuiltLakebedArtifact(value: unknown): value is {
  sessionId: Id<'sessions'>
  prompt: string
  previewVersion: number
  status: string
  filesUrl?: string | null
} {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'sessionId' in value &&
    'prompt' in value &&
    'previewVersion' in value &&
    'status' in value &&
    typeof value.sessionId === 'string' &&
    typeof value.prompt === 'string' &&
    typeof value.previewVersion === 'number' &&
    typeof value.status === 'string' &&
    (!('filesUrl' in value) ||
      typeof value.filesUrl === 'string' ||
      value.filesUrl === null)
  )
}

async function readProjectFiles(
  url: string,
): Promise<Record<string, string> | null> {
  const response = await fetch(url)
  if (!response.ok) return null
  const parsed = (await response.json()) as unknown
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  const files: Record<string, string> = {}
  for (const [path, contents] of Object.entries(parsed)) {
    if (typeof contents !== 'string') return null
    files[path] = contents
  }
  return files
}

export const deploy = action({
  args: publishPreviewArgs,
  handler: async (ctx, args): Promise<unknown> => {
    const startedAt = Date.now()
    let prepared: PreparedLakebedDeployment | null = null

    // Ownership/entitlement is asserted OUTSIDE the try on purpose.
    //
    // It used to sit inside it, so an unauthorized caller's rejection was
    // caught by the handler below, which then ran
    // `recordLakebedDeploymentFailure` at full internal privilege using the
    // attacker's own `sessionId` and `requestedSlug` — letting anyone stamp a
    // failed-deployment record (and its slug) onto a session they do not own,
    // purely by being refused. A refused caller must produce no writes at all.
    //
    // Defense-in-depth payment gate — the primary gate is in
    // lakebed-publish-response.ts, but this ensures the action itself
    // refuses to run for non-entitled users regardless of caller.
    await ctx.runMutation(
      api.sessions.assertLakebedDeploymentEntitlementByLookup,
      {
        lookup: args.sessionId,
        anonymousOwnerSecret: args.anonymousOwnerSecret,
      },
    )

    try {
      logLakebedDeploy(args.sessionId, 'action:start', {
        requestedSlug: args.requestedSlug,
      })

      const artifactResult = await ctx.runQuery(
        api.sessions.getOwnedLakebedDeploymentArtifact,
        args,
      )
      const artifact = isPrebuiltLakebedArtifact(artifactResult)
        ? artifactResult
        : null
      if (artifact?.status === 'ready' && artifact.filesUrl) {
        const files = await readProjectFiles(artifact.filesUrl)
        if (files !== null) {
          prepared = {
            sessionId: artifact.sessionId,
            source: '',
            previewVersion: artifact.previewVersion,
            sourceKind: 'generated',
          }
          logLakebedDeploy(artifact.sessionId, 'prebuilt:loaded', {
            fileCount: Object.keys(files).length,
          })
          const { deployLakebedProjectFiles } =
            await import('../src/features/deployments/server/lakebed-deploy-service')
          const existingDeployment = (await ctx.runQuery(
            internal.sessions.getLakebedDeploymentUpdateTarget,
            { sessionId: artifact.sessionId },
          )) as { claimUrl: string; deployId: string; url: string } | null
          const deployed = await deployLakebedProjectFiles({
            existingDeployment: existingDeployment ?? undefined,
            files,
            log: (message, details) =>
              logLakebedDeploy(
                artifact.sessionId,
                `lakebed-api:${message}`,
                details,
              ),
            onProgress: async (stageKey: string) => {
              await ctx.runMutation(
                internal.sessions.updateExportArtifactProgress,
                {
                  sessionId: artifact.sessionId,
                  target: 'lakebed',
                  previewVersion: artifact.previewVersion,
                  stageKey,
                  willDeploy: true,
                },
              )
            },
          })
          await recordLakebedDeployProgress(ctx, prepared, 'deployed')
          const result: unknown = await ctx.runMutation(
            internal.sessions.recordLakebedDeploymentSuccess,
            successArgs(prepared, args.requestedSlug, deployed),
          )
          logLakebedDeploy(artifact.sessionId, 'prebuilt:deployed', {
            totalElapsedMs: Date.now() - startedAt,
          })
          return result
        }
      }

      logLakebedDeploy(args.sessionId, 'prepare:start')
      prepared = (await ctx.runQuery(
        api.sessions.prepareLakebedDeploymentForPublish,
        args,
      )) as PreparedLakebedDeployment
      const preparedPayloadBytes = JSON.stringify(prepared).length
      logLakebedDeploy(args.sessionId, 'prepare:stored', {
        batchId: 'in-memory',
        chunkCount: 1,
        payloadBytes: preparedPayloadBytes,
        elapsedMs: Date.now() - startedAt,
      })
      logLakebedDeploy(prepared.sessionId, 'prepare:complete', {
        previewVersion: prepared.previewVersion,
        sourceBytes: prepared.source.length,
        sourceKind: prepared.sourceKind ?? 'generated',
        previewHtmlBytes: prepared.previewHtml?.length ?? 0,
        themeName: prepared.themeName,
        isDark: prepared.isDark,
        elapsedMs: Date.now() - startedAt,
      })

      const buildStartedAt = Date.now()
      const sourceKind = prepared.sourceKind ?? 'generated'
      logLakebedDeploy(prepared.sessionId, 'project-build:start', {
        sourceKind,
      })
      const storedHtml: string | null =
        prepared.html ?? prepared.previewHtml ?? null
      if (!storedHtml || !storedHtml.trim()) {
        throw new Error(
          'Lakebed deploys render from the stored HTML document. Regenerate this site before publishing to Lakebed.',
        )
      }

      const { buildLakebedProjectFilesFromHtml } =
        await import('../src/features/exports/services/lakebed-html-project-builder')
      const { files } = await buildLakebedProjectFilesFromHtml({
        html: storedHtml,
        pages: (prepared.pages ?? []).map((page) => ({
          route: page.route,
          html: page.source,
        })),
        sessionId: prepared.sessionId,
        ...(prepared.siteSpecJson
          ? { siteSpecJson: prepared.siteSpecJson }
          : {}),
      })
      const project: LakebedProjectFiles = {
        files,
        fileCount: Object.keys(files).length,
        projectName: prepared.sessionId,
      }
      logLakebedDeploy(prepared.sessionId, 'project-build:complete', {
        fileCount: project.fileCount,
        projectName: project.projectName,
        totalBytes: Object.values(project.files).reduce(
          (sum, contents) => sum + (contents as string).length,
          0,
        ),
        elapsedMs: Date.now() - buildStartedAt,
      })

      const deployStartedAt = Date.now()
      logLakebedDeploy(prepared.sessionId, 'lakebed-api:module-import:start')
      const { deployLakebedProjectFiles } =
        await import('../src/features/deployments/server/lakebed-deploy-service')
      logLakebedDeploy(
        prepared.sessionId,
        'lakebed-api:module-import:complete',
        {
          elapsedMs: Date.now() - deployStartedAt,
        },
      )
      logLakebedDeploy(prepared.sessionId, 'lakebed-api:start', {
        fileCount: project.fileCount,
      })
      const existingDeployment = (await ctx.runQuery(
        internal.sessions.getLakebedDeploymentUpdateTarget,
        { sessionId: prepared.sessionId },
      )) as { claimUrl: string; deployId: string; url: string } | null
      const deployed = await deployLakebedProjectFiles({
        existingDeployment: existingDeployment ?? undefined,
        files: project.files,
        log: (message, details) =>
          logLakebedDeploy(
            prepared!.sessionId,
            `lakebed-api:${message}`,
            details,
          ),
        onProgress: async (stageKey: string) => {
          await ctx.runMutation(
            internal.sessions.updateExportArtifactProgress,
            {
              sessionId: prepared!.sessionId,
              target: 'lakebed',
              previewVersion: prepared!.previewVersion,
              stageKey,
              willDeploy: true,
            },
          )
        },
      })
      await recordLakebedDeployProgress(ctx, prepared, 'deployed')
      logLakebedDeploy(prepared.sessionId, 'lakebed-api:complete', {
        clientBundleBytes: deployed.clientBundleBytes,
        deployId: deployed.deployId,
        requestBodyBytes: deployed.requestBodyBytes,
        serverBundleBytes: deployed.serverBundleBytes,
        sourceFileCount: deployed.sourceFileCount,
        url: deployed.url,
        elapsedMs: Date.now() - deployStartedAt,
      })

      const recordStartedAt = Date.now()
      logLakebedDeploy(prepared.sessionId, 'record:start')
      const result: unknown = await ctx.runMutation(
        internal.sessions.recordLakebedDeploymentSuccess,
        successArgs(prepared, args.requestedSlug, deployed),
      )
      logLakebedDeploy(prepared.sessionId, 'record:complete', {
        elapsedMs: Date.now() - recordStartedAt,
        totalElapsedMs: Date.now() - startedAt,
      })

      return result
    } catch (error) {
      logLakebedDeploy(prepared?.sessionId ?? args.sessionId, 'failed', {
        error: errorMessage(error),
        stack: error instanceof Error ? error.stack : undefined,
        elapsedMs: Date.now() - startedAt,
      })
      await ctx.runMutation(internal.sessions.recordLakebedDeploymentFailure, {
        sessionId: args.sessionId,
        requestedSlug: args.requestedSlug,
        errorMessage: errorMessage(error),
      })
      throw error
    }
  },
})

export const deployByLookup = action({
  args: {
    lookup: v.string(),
    anonymousOwnerSecret: v.optional(v.string()),
    requestedSlug: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<unknown> => {
    const artifactResult = await ctx.runQuery(
      api.sessions.getOwnedLakebedDeploymentArtifactByLookup,
      args,
    )
    const artifact = isPrebuiltLakebedArtifact(artifactResult)
      ? artifactResult
      : null
    if (artifact === null) {
      throw new Error('Session not found')
    }
    return await ctx.runAction(api.lakebed_deploy.deploy, {
      sessionId: artifact.sessionId,
      anonymousOwnerSecret: args.anonymousOwnerSecret,
      requestedSlug: args.requestedSlug,
    })
  },
})
