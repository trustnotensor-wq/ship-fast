'use node'

import { createHash } from 'node:crypto'

import { internal } from './_generated/api'
import { internalAction } from './_generated/server'
import type { ActionCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { exportArtifactBuildArgs } from './lib/session/session_validators'
import { createConvexLogger } from './lib/logger'
import type {
  BuiltExport,
  ExportTarget,
} from '../src/features/exports/services/export-types'
import type { FormatFileCache } from '../src/features/exports/services/format-export-files'
import type {
  StableEngineArtifact,
  StableExportInput,
} from '../src/features/exports/services/stable-artifact-contract'
import type { ThemeStyles } from '@ship-fast/engine/theme-presets.js'

type PreparedExportArtifact = {
  sessionId: Id<'sessions'>
  prompt: string
  target: ExportTarget
  previewVersion: number
  source: string
  html: string
  /** Every non-home page of a multi-page site (route + raw HTML document). */
  pages?: Array<{ route: string; source: string }>
  generatedSource?: string
  edits?: Array<{
    editType: string
    beforeText?: string
    afterText?: string
    occurrenceIndex?: number
    locale?: string
    canonicalSourceText?: string
    materializedInSource?: boolean
  }>
  translations?: Array<{
    sourceText: string
    translation: string
  }>
  siteSpecJson?: string
  compositionSpecJson?: string
  previewHtml?: string
  themeName?: string
  isDark?: boolean
  themeStyles?: unknown
  locale?: string
  includeBadge?: boolean
  buildDurationMs?: number
  selectedBrandLogo?: {
    name: string
    domain: string | null
    brandId: string | null
    icon: string | null
    logo: string | null
  } | null
  isPrivate: boolean
}

const logger = createConvexLogger('export_artifacts')

const textEncoder = new TextEncoder()

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function bodyBytes(body: string | Uint8Array): Uint8Array {
  return typeof body === 'string' ? textEncoder.encode(body) : body
}

function hashBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function storeText(ctx: ActionCtx, text: string, contentType: string) {
  return await ctx.storage.store(new Blob([text], { type: contentType }))
}

async function storeBytes(
  ctx: ActionCtx,
  bytes: Uint8Array,
  contentType: string,
) {
  const arrayBuffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(arrayBuffer).set(bytes)
  return await ctx.storage.store(new Blob([arrayBuffer], { type: contentType }))
}

// Batches format-cache reads/writes through the Convex `exportRenderCache`
// table so a rebuild where most generated files are byte-identical to the
// last build (e.g. only the theme or logo changed) skips reformatting them.
function createFormatFileCache(ctx: ActionCtx): FormatFileCache {
  return {
    get: async (hashes) => {
      if (hashes.length === 0) return {}
      return await ctx.runQuery(internal.exportRenderCache.getMany, {
        hashes,
      })
    },
    set: async (entries) => {
      if (entries.length === 0) return
      await ctx.runMutation(internal.exportRenderCache.setMany, { entries })
    },
  }
}

function createProgressReporter(
  ctx: ActionCtx,
  prepared: PreparedExportArtifact,
  willDeploy: boolean,
) {
  return async (stageKey: string) => {
    await ctx.runMutation(internal.sessions.updateExportArtifactProgress, {
      sessionId: prepared.sessionId,
      target: prepared.target,
      previewVersion: prepared.previewVersion,
      locale: prepared.locale,
      stageKey,
      willDeploy,
    })
  }
}

export async function stableArtifactInput(
  prepared: PreparedExportArtifact,
  options: {
    formatCache?: FormatFileCache
    onProgress?: (stageKey: string) => void | Promise<void>
  } = {},
): Promise<StableExportInput | null> {
  const finalHtml =
    prepared.previewHtml?.trim() ||
    (/^\s*<!doctype html\b|^\s*<html\b/i.test(prepared.source)
      ? prepared.html.trim()
      : '')
  // Source-backed previews can be exported even when the final HTML has not
  // been materialized yet; the export builder falls back to generatedSource.
  if (!finalHtml && !prepared.source.trim()) {
    return null
  }

  let siteSpec: StableEngineArtifact['siteSpec']
  if (prepared.siteSpecJson) {
    try {
      const parsed: unknown = JSON.parse(prepared.siteSpecJson)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        siteSpec = parsed as StableEngineArtifact['siteSpec']
      }
    } catch {
      // A malformed optional spec must not block a final-HTML export.
    }
  }

  return {
    artifact: {
      html: finalHtml,
      ...(prepared.pages === undefined || prepared.pages.length === 0
        ? {}
        : {
            pages: prepared.pages.map((page) => ({
              route: page.route,
              html: page.source,
            })),
          }),
      generatedSource: prepared.source,
      ...(prepared.siteSpecJson ? { siteSpecJson: prepared.siteSpecJson } : {}),
      ...(prepared.compositionSpecJson
        ? { compositionSpecJson: prepared.compositionSpecJson }
        : {}),
      ...(siteSpec === undefined ? {} : { siteSpec }),
    },
    sessionId: prepared.sessionId,
    target: prepared.target,
    theme: {
      name: prepared.themeName,
      isDark: prepared.isDark,
      locale: prepared.locale,
      styles: prepared.themeStyles as ThemeStyles | undefined,
    },
    localization: {
      locale: prepared.locale?.trim().replaceAll('_', '-') || 'en',
      translations: (prepared.translations ?? []) as Array<{
        sourceText: string
        translation: string
      }>,
    },
    includeBadge: prepared.includeBadge === true,
    ...(prepared.buildDurationMs === undefined
      ? {}
      : { buildDurationMs: prepared.buildDurationMs }),
    prompt: prepared.prompt,
    ...(options.formatCache === undefined
      ? {}
      : { formatCache: options.formatCache }),
    ...(options.onProgress === undefined
      ? {}
      : { onProgress: options.onProgress }),
  }
}

async function buildGitHubFiles(
  ctx: ActionCtx,
  prepared: PreparedExportArtifact,
  willDeploy: boolean,
): Promise<{
  files: Record<string, string>
  download?: BuiltExport
}> {
  try {
    // Every target — Lakebed included — builds its real project files here.
    // The Lakebed project builder is pure string work (esbuild only runs at
    // deploy time), so the stored artifact is the complete multi-page
    // project that prebuilt deploys and GitHub pushes ship verbatim.
    const stableInput = await stableArtifactInput(prepared, {
      formatCache: createFormatFileCache(ctx),
      onProgress: createProgressReporter(ctx, prepared, willDeploy),
    })
    if (stableInput !== null) {
      const { buildExportFromStableArtifact } =
        await import('../src/features/exports/services/stable-export-builder')
      return await buildExportFromStableArtifact(stableInput)
    }
    throw new Error(
      'No stable artifact available for export. Regenerate the preview before exporting.',
    )
  } catch (error) {
    logger.error('buildGitHubFiles failed', {
      target: prepared.target,
      sessionId: prepared.sessionId,
      previewVersion: prepared.previewVersion,
      sourceLength: prepared.source.length,
      siteSpecLength: prepared.siteSpecJson?.length ?? 0,
      previewHtmlLength: prepared.previewHtml?.length ?? 0,
      error: errorMessage(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
    throw error
  }
}

async function buildDownload(
  prepared: PreparedExportArtifact,
  artifact: {
    files: Record<string, string>
    download?: BuiltExport
  },
): Promise<BuiltExport> {
  const stableInput = await stableArtifactInput(prepared)
  if (stableInput !== null) {
    const { buildDownloadFromStableArtifact } =
      await import('../src/features/exports/services/stable-export-builder')
    return await buildDownloadFromStableArtifact(
      stableInput,
      artifact.files,
      artifact.download,
    )
  }
  throw new Error(
    'No stable artifact available for download. Regenerate the preview before exporting.',
  )
}

async function deployLakebedIfRequested(
  ctx: ActionCtx,
  prepared: PreparedExportArtifact,
  files: Record<string, string>,
) {
  if (prepared.target !== 'lakebed' || prepared.isPrivate) {
    return
  }

  try {
    const { deployLakebedProjectFiles } =
      await import('../src/features/deployments/server/lakebed-deploy-service')
    const existingDeployment = (await ctx.runQuery(
      internal.sessions.getLakebedDeploymentUpdateTarget,
      { sessionId: prepared.sessionId },
    )) as { claimUrl: string; deployId: string; url: string } | null
    const reportProgress = createProgressReporter(ctx, prepared, true)
    const deployed = await deployLakebedProjectFiles({
      existingDeployment: existingDeployment ?? undefined,
      files,
      onProgress: reportProgress,
    })
    await reportProgress('deployed')
    await ctx.runMutation(internal.sessions.recordLakebedDeploymentSuccess, {
      sessionId: prepared.sessionId,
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
    })
  } catch (error) {
    logger.error('deployLakebedIfRequested failed', {
      target: prepared.target,
      sessionId: prepared.sessionId,
      previewVersion: prepared.previewVersion,
      fileCount: Object.keys(files).length,
      error: errorMessage(error),
      stack: error instanceof Error ? error.stack : undefined,
    })
    await ctx.runMutation(internal.sessions.recordLakebedDeploymentFailure, {
      sessionId: prepared.sessionId,
      errorMessage: errorMessage(error),
    })
  }
}

export const build = internalAction({
  args: exportArtifactBuildArgs,
  handler: async (ctx, args) => {
    let stage = 'mark-started'
    try {
      await ctx.runMutation(
        internal.sessions.markExportArtifactBuildStarted,
        args,
      )
      stage = 'prepare-input'
      const prepared = await ctx.runQuery(
        internal.sessions.prepareExportArtifactBuildInput,
        args,
      )
      if (prepared === null) {
        return { target: args.target, status: 'stale' as const }
      }
      const willDeploy = args.autoDeployPublic === true
      const reportProgress = createProgressReporter(ctx, prepared, willDeploy)
      stage = 'build-files'
      const artifact = await buildGitHubFiles(ctx, prepared, willDeploy)
      stage = 'validate-files'
      // Never persist renderer-error output as a ready artifact — a failed
      // SSR pass must surface as a build failure, not a poisoned download.
      const brokenFile = Object.entries(artifact.files).find(([, contents]) =>
        contents.includes('Failed to render:'),
      )
      if (brokenFile !== undefined) {
        throw new Error(
          `Rendered artifact file ${brokenFile[0]} contains a renderer error`,
        )
      }
      stage = 'build-download'
      const download = await buildDownload(prepared, artifact)
      stage = 'encode-download'
      const bytes = bodyBytes(download.body)
      await reportProgress('packaging')
      stage = 'store-artifacts'
      const [storageId, filesStorageId] = await Promise.all([
        storeBytes(ctx, bytes, download.contentType),
        storeText(
          ctx,
          JSON.stringify(artifact.files),
          'application/json; charset=utf-8',
        ),
      ])
      await reportProgress('saving')

      stage = 'record-ready'
      await reportProgress('ready')
      await ctx.runMutation(internal.sessions.recordExportArtifactBuildReady, {
        ...args,
        locale: prepared.locale,
        storageId,
        filesStorageId,
        filename: download.filename,
        contentType: download.contentType,
        fileCount: download.fileCount,
        byteLength: bytes.byteLength,
        hash: hashBytes(bytes),
      })

      // Auto-deploy for Lakebed is handled by the Ship Fast server (via the
      // /api/sessions/:sessionId/deploy/lakebed endpoint) because esbuild
      // cannot run inside Convex.
      if (willDeploy && prepared.target !== 'lakebed') {
        stage = 'auto-deploy-lakebed'
        await deployLakebedIfRequested(ctx, prepared, artifact.files)
      }

      return { target: args.target, status: 'ready' as const }
    } catch (error) {
      logger.error('build failed', {
        stage,
        target: args.target,
        sessionId: args.sessionId,
        previewVersion: args.previewVersion,
        error: errorMessage(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
      await ctx.runMutation(
        internal.sessions.recordExportArtifactBuildFailure,
        {
          ...args,
          errorMessage: errorMessage(error),
        },
      )
      throw error
    }
  },
})
