import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { isSessionOwner, isUserAdmin } from './session_access_helpers'
import { normalizeSessionStatus } from './session_serialization_helpers'

type SessionApiResponseCtx = Pick<QueryCtx, 'db' | 'auth'>

export type SessionApiResponseArtifacts = {
  tasks: Doc<'tasks'>[]
  exports: Doc<'exports'>[]
  deployment: Doc<'deployments'> | null
  homeModule?: Doc<'generatedModules'> | null
  latestPreview?: Doc<'previews'> | null
  siteSpec?: Doc<'siteSpecs'> | null
}

function isCompletedTask(task: Doc<'tasks'>): boolean {
  return task.status === 'succeeded' || task.status === 'failed'
}

function serializeDeployment(
  session: Doc<'sessions'>,
  deployment: Doc<'deployments'> | null,
) {
  return deployment === null
    ? session.deploymentSlug !== undefined &&
      session.deploymentUrl !== undefined
      ? {
          slug: session.deploymentSlug,
          url: session.deploymentUrl,
          status: 'ready',
        }
      : null
    : {
        slug: deployment.slug,
        url: deployment.url,
        status: deployment.status,
      }
}

export function serializeSessionApiResponse(
  session: Doc<'sessions'>,
  artifacts: SessionApiResponseArtifacts,
  isPrivilegedViewer: boolean,
) {
  const sortedTasks = [...artifacts.tasks].sort(
    (left, right) => (left.order ?? 0) - (right.order ?? 0),
  )
  const done = sortedTasks.filter(isCompletedTask).length

  // Owner-only operational fields. The /api/sessions/{id} REST endpoint is
  // unauthenticated and reachable for any public session, so it must not leak
  // owner-level data (task list, deployment slug/url, export targets, internal
  // error details, anonymity flag, preferred export target) to anonymous
  // callers. The public gallery surface (serializePublicGallerySession) is the
  // intended anonymous projection; everything beyond it is gated to the
  // privileged viewer (owner or admin). Mirrors the existing ecommerce /
  // integrations.medusa gating below.
  const tasks = isPrivilegedViewer
    ? sortedTasks.map((task) => ({
        id: task._id,
        title: task.title,
        status: task.status,
        order: task.order ?? 0,
        errorMessage: task.errorMessage ?? null,
      }))
    : []

  return {
    id: session._id,
    sessionId: session._id,
    prompt: session.prompt,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt ?? session.createdAt,
    status: normalizeSessionStatus(session),
    errorCode: isPrivilegedViewer ? session.errorCode : null,
    errorMessage: isPrivilegedViewer ? session.errorMessage : null,
    deployment: isPrivilegedViewer
      ? serializeDeployment(session, artifacts.deployment)
      : null,
    homepageReady: session.homepageReady === true,
    siteSpecReady: session.siteSpecReady === true,
    preferredExportTarget: isPrivilegedViewer
      ? session.preferredExportTarget
      : null,
    preferredLanguage: session.preferredLanguage,
    exportTargets: isPrivilegedViewer
      ? artifacts.exports.map((exportRecord) => exportRecord.target)
      : [],
    payment: null,
    themeOverride: session.themeOverride ?? null,
    selectedBrandLogo: session.selectedBrandLogo ?? null,
    previewVersion: session.previewVersion ?? 0,
    preview:
      artifacts.latestPreview === null || artifacts.latestPreview === undefined
        ? null
        : {
            version: artifacts.latestPreview.version,
            generatedSource: artifacts.latestPreview.generatedSource,
            siteSpecJson: artifacts.latestPreview.siteSpecJson,
            createdAt: artifacts.latestPreview.createdAt,
          },
    homeModule:
      artifacts.homeModule === null || artifacts.homeModule === undefined
        ? null
        : {
            moduleKey: artifacts.homeModule.moduleKey,
            source: artifacts.homeModule.source,
            status: artifacts.homeModule.status,
            updatedAt: artifacts.homeModule.updatedAt,
          },
    siteSpec:
      artifacts.siteSpec === null || artifacts.siteSpec === undefined
        ? null
        : {
            specJson: artifacts.siteSpec.specJson ?? artifacts.siteSpec.spec,
            updatedAt:
              artifacts.siteSpec.updatedAt ?? artifacts.siteSpec.createdAt,
          },
    taskCount: isPrivilegedViewer ? sortedTasks.length : 0,
    done: isPrivilegedViewer ? done : 0,
    tasks,
    elapsed: session.elapsed ?? null,
    isAnonymous: isPrivilegedViewer ? session.userId === undefined : false,
    ecommerce: isPrivilegedViewer && session.medusaConfig !== undefined,
    ready: session.ready === true,
    integrations: {
      medusa:
        isPrivilegedViewer && session.medusaConfig !== undefined
          ? { enabled: true }
          : null,
    },
    medusaAdminEmbed: {
      show: false,
      url: null,
    },
  }
}

export async function loadSessionApiResponse(
  ctx: SessionApiResponseCtx,
  lookup: string,
) {
  let sessionId: Id<'sessions'> | null = ctx.db.normalizeId('sessions', lookup)

  if (sessionId === null) {
    const previewId = ctx.db.normalizeId('previews', lookup)
    const preview = previewId === null ? null : await ctx.db.get(previewId)
    sessionId = preview?.sessionId ?? null
  }

  if (sessionId === null) return null

  const session = await ctx.db.get(sessionId)
  if (session === null || session.deletedAt !== undefined) return null

  // Enforce private-session ownership: unauthenticated or wrong-user callers
  // get null instead of the session payload.
  if (session.isPrivate === true) {
    const owner = await isSessionOwner(ctx, session, undefined)
    if (!owner) return null
  }

  // Determine whether the current viewer is privileged (owner or admin). Only
  // privileged viewers learn that a medusaConfig is present — public viewers
  // always see `ecommerce: false` and `integrations.medusa: null` so the
  // presence of ecommerce configuration is not leaked to anonymous callers.
  const isPrivilegedViewer =
    (await isUserAdmin(ctx)) || (await isSessionOwner(ctx, session, undefined))

  const [
    tasks,
    exportRecords,
    deployment,
    homeModule,
    latestPreview,
    siteSpec,
  ] = await Promise.all([
    ctx.db
      .query('tasks')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .take(200),
    ctx.db
      .query('exports')
      .withIndex('by_sessionId_target', (index) =>
        index.eq('sessionId', sessionId),
      )
      .take(20),
    ctx.db
      .query('deployments')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .order('desc')
      .first(),
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', sessionId).eq('moduleKey', 'home'),
      )
      .first(),
    ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', sessionId),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('siteSpecs')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .order('desc')
      .first(),
  ])

  return serializeSessionApiResponse(
    session,
    {
      tasks,
      exports: exportRecords,
      deployment,
      homeModule,
      latestPreview,
      siteSpec,
    },
    isPrivilegedViewer,
  )
}
