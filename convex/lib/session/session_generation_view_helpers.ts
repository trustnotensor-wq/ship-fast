import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { siteCssSourceHash } from '../site_css'
import { canReadPrivateSession } from './session_access_helpers'
import { serializeAiModuleForViewer } from './session_ai_module_helpers'
import { redactGenerationEventsForViewer } from './session_event_redaction'
import { serializeSession } from './session_serialization_helpers'

type GenerationViewCtx = Pick<QueryCtx, 'db'>
type AuthenticatedGenerationViewCtx = Pick<QueryCtx, 'auth' | 'db'>

const isHtmlDocumentSource = (source: string | undefined): boolean => {
  const normalized = source?.trim()
  if (!normalized) return false

  return (
    /^<!doctype\s+html\b/i.test(normalized) ||
    /^<html(?:\s|>)/i.test(normalized)
  )
}

export type GenerationViewLookupArgs = {
  sessionId?: Id<'sessions'>
  lookup?: string
}

export async function resolveGenerationViewSessionId(
  ctx: GenerationViewCtx,
  args: GenerationViewLookupArgs,
): Promise<Id<'sessions'> | null> {
  const lookup = args.lookup
  const directSessionId: Id<'sessions'> | null =
    args.sessionId ??
    (lookup === undefined ? null : ctx.db.normalizeId('sessions', lookup))

  if (directSessionId !== null) return directSessionId

  const exportId =
    lookup === undefined ? null : ctx.db.normalizeId('exports', lookup)
  const exportRecord = exportId === null ? null : await ctx.db.get(exportId)

  if (exportRecord !== null) return exportRecord.sessionId

  const previewId =
    lookup === undefined ? null : ctx.db.normalizeId('previews', lookup)
  const preview = previewId === null ? null : await ctx.db.get(previewId)

  if (preview !== null) return preview.sessionId
  if (lookup === undefined) return null

  const deployment = await ctx.db
    .query('deployments')
    .withIndex('by_slug', (index) => index.eq('slug', lookup))
    .first()

  return deployment?.sessionId ?? null
}

async function resolveReadableGenerationSession(
  ctx: AuthenticatedGenerationViewCtx,
  args: GenerationViewLookupArgs,
): Promise<Doc<'sessions'> | null> {
  const sessionId = await resolveGenerationViewSessionId(ctx, args)

  if (sessionId === null) return null

  const session = await ctx.db.get(sessionId)

  if (
    session === null ||
    session.deletedAt !== undefined ||
    !(await canReadPrivateSession(ctx, session))
  ) {
    return null
  }

  return session
}

/**
 * Slim half of the generation view: session + tasks + events + model.
 * These docs are small; the query re-runs on every progress tick during an
 * active generation, which is exactly why the fat artifact reads were split
 * out — see loadGenerationArtifacts.
 */
export async function loadGenerationProgress(
  ctx: AuthenticatedGenerationViewCtx,
  args: GenerationViewLookupArgs,
) {
  const session = await resolveReadableGenerationSession(ctx, args)

  if (session === null) return null

  const [tasks, events, latestGenerationUsage] = await Promise.all([
    ctx.db
      .query('tasks')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', session._id))
      .take(100),
    ctx.db
      .query('generationEvents')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', session._id),
      )
      .order('desc')
      .take(80),
    ctx.db
      .query('usageMetrics')
      .withIndex('by_sessionId_eventType_timestamp', (index) =>
        index.eq('sessionId', session._id).eq('eventType', 'run_completed'),
      )
      .order('desc')
      .first(),
  ])

  return {
    session: { ...serializeSession(session), isPrivate: session.isPrivate },
    tasks: [...tasks].sort(
      (left, right) => (left.order ?? 0) - (right.order ?? 0),
    ),
    events: await redactGenerationEventsForViewer(
      ctx,
      session,
      [...events].reverse(),
    ),
    generationModel: latestGenerationUsage?.model?.trim() || undefined,
  }
}

/**
 * Fat half of the generation view: preview/module/spec docs (~100s of KB
 * each). Subscribe to this only for the rendered artifact — it re-runs when
 * the artifact docs change (a new preview version), not on every event tick.
 */
export async function loadGenerationArtifacts(
  ctx: AuthenticatedGenerationViewCtx,
  args: GenerationViewLookupArgs,
) {
  const session = await resolveReadableGenerationSession(ctx, args)

  if (session === null) return null

  const [homeModule, siteSpec, latestPreview, aiModules] = await Promise.all([
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', session._id).eq('moduleKey', 'home'),
      )
      .first(),
    ctx.db
      .query('siteSpecs')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', session._id))
      .first(),
    ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', session._id),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('aiModules')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', session._id))
      .take(100),
  ])

  const htmlSources = [latestPreview?.generatedSource, latestPreview?.html]
  const hasHtmlDocumentSource = htmlSources.some(isHtmlDocumentSource)
  const artifactKind =
    hasHtmlDocumentSource ||
    (Boolean(latestPreview?.html?.trim()) &&
      !latestPreview?.generatedSource?.trim())
      ? ('html' as const)
      : ('generated' as const)

  return {
    homeModule: homeModule as Doc<'generatedModules'> | null,
    siteSpec: siteSpec as Doc<'siteSpecs'> | null,
    latestPreview: latestPreview ? (latestPreview as Doc<'previews'>) : null,
    aiModules: aiModules.map(serializeAiModuleForViewer),
    artifactKind,
  }
}

export async function loadGenerationView(
  ctx: AuthenticatedGenerationViewCtx,
  args: GenerationViewLookupArgs,
) {
  const session = await resolveReadableGenerationSession(ctx, args)

  if (session === null) return null

  const sessionId = session._id

  const [
    tasks,
    events,
    homeModule,
    siteSpec,
    latestPreview,
    aiModules,
    latestGenerationUsage,
  ] = await Promise.all([
    ctx.db
      .query('tasks')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .take(100),
    ctx.db
      .query('generationEvents')
      .withIndex('by_sessionId_createdAt', (index) =>
        index.eq('sessionId', sessionId),
      )
      .order('desc')
      .take(80),
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', sessionId).eq('moduleKey', 'home'),
      )
      .first(),
    ctx.db
      .query('siteSpecs')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .first(),
    ctx.db
      .query('previews')
      .withIndex('by_sessionId_version', (index) =>
        index.eq('sessionId', sessionId),
      )
      .order('desc')
      .first(),
    ctx.db
      .query('aiModules')
      .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
      .take(100),
    ctx.db
      .query('usageMetrics')
      .withIndex('by_sessionId_eventType_timestamp', (index) =>
        index.eq('sessionId', sessionId).eq('eventType', 'run_completed'),
      )
      .order('desc')
      .first(),
  ])

  const generationModel = latestGenerationUsage?.model?.trim() || undefined
  const htmlSources = [latestPreview?.generatedSource, latestPreview?.html]
  const hasHtmlDocumentSource = htmlSources.some(isHtmlDocumentSource)
  const artifactKind =
    hasHtmlDocumentSource ||
    (Boolean(latestPreview?.html?.trim()) &&
      !latestPreview?.generatedSource?.trim())
      ? ('html' as const)
      : ('generated' as const)

  return {
    session: {
      ...serializeSession(session),
      // The owner/admin-only view shows the visibility flag so the dashboard
      // toggle reflects the real state. loadGenerationView is gated by
      // canReadPrivateSession above, so a private session is unreachable by
      // anyone except the owner/admin and the flag never leaks through this
      // path. It stays out of serializeSession itself because that helper's
      // DTO is reused by owner-redacted projections (the public event-stream
      // surface strips it, and the six-field redaction contract in
      // getGenerationSessionPublic covers the raw session document).
      isPrivate: session.isPrivate,
    },
    tasks: [...tasks].sort(
      (left, right) => (left.order ?? 0) - (right.order ?? 0),
    ),
    // Redact before the value leaves Convex, not in the HTTP route, so every
    // transport inherits the same boundary.
    events: await redactGenerationEventsForViewer(
      ctx,
      session,
      [...events].reverse(),
    ),
    homeModule: homeModule as Doc<'generatedModules'> | null,
    siteSpec: siteSpec as Doc<'siteSpecs'> | null,
    latestPreview: latestPreview ? (latestPreview as Doc<'previews'>) : null,
    aiModules: aiModules.map(serializeAiModuleForViewer),
    generationModel,
    artifactKind,
  }
}

/**
 * Exactly what a site's served document is built from, in one read: the
 * resolved session id (the frame's bridge id), the selected logo (baked into
 * the document) and one page's source. Only finished sites qualify — any
 * other state is left to the client's generation view. `moduleKey` follows
 * the client's lookup: an exact key, else the `.html`-less alias of a
 * missing `<page>.html` key.
 */
export async function loadSiteDocumentSource(
  ctx: AuthenticatedGenerationViewCtx,
  args: GenerationViewLookupArgs & { moduleKey: string },
) {
  const session = await resolveReadableGenerationSession(ctx, args)
  if (session === null || session.status !== 'preview_ready') return null

  const readModule = (moduleKey: string) =>
    ctx.db
      .query('generatedModules')
      .withIndex('by_sessionId_moduleKey', (index) =>
        index.eq('sessionId', session._id).eq('moduleKey', moduleKey),
      )
      .first()
  let module = await readModule(args.moduleKey)
  const stem = args.moduleKey.endsWith('.html')
    ? args.moduleKey.slice(0, -5)
    : ''
  if (module === null && stem && !stem.endsWith('/')) {
    module = await readModule(stem)
  }
  if (module === null || module.source.trim().length === 0) return null

  // The page's server-compiled Tailwind CSS, read with the source so serving
  // it costs no extra round trip (`null`: not compiled yet).
  const source = module.source
  const compiled = await ctx.db
    .query('compiledSiteCss')
    .withIndex('by_sourceHash', (index) =>
      index.eq('sourceHash', siteCssSourceHash(source)),
    )
    .first()

  const logo = session.selectedBrandLogo
  return {
    sessionId: session._id,
    logoSrc: logo?.logo || logo?.icon || null,
    source,
    siteCss: compiled === null ? null : { css: compiled.css },
  }
}

/**
 * Where a session's page stands, for the `/generate/<id>` loader boundary
 * (`waitForSessionPage`): `building` until the homepage is renderable,
 * `ready` once it is (finished status + a non-empty home source — the same
 * test `loadSiteDocumentSource` applies), `failed`, or `missing`. No page
 * content and no viewer-specific data, so it is read without auth: a private
 * session's phase is no more than its id already implies, and the result only
 * changes when the phase does, so a subscription to it costs one message per
 * phase change. `createdAt` lets the waiter stop at the generation deadline.
 */
export async function loadSessionPagePhase(
  ctx: GenerationViewCtx,
  args: GenerationViewLookupArgs,
): Promise<
  | { phase: 'missing' }
  | { phase: 'building' | 'ready' | 'failed'; createdAt: number }
> {
  const sessionId = await resolveGenerationViewSessionId(ctx, args)
  const session = sessionId === null ? null : await ctx.db.get(sessionId)
  if (session === null || session.deletedAt !== undefined) {
    return { phase: 'missing' }
  }
  const createdAt = session._creationTime
  if (session.status === 'failed') return { phase: 'failed', createdAt }
  if (session.status !== 'preview_ready') {
    return { phase: 'building', createdAt }
  }
  const home = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', session._id).eq('moduleKey', 'home'),
    )
    .first()
  // Finished without a home module source (e.g. a cloned site, whose pages
  // live elsewhere): nothing more will arrive, so stop waiting and let the
  // dashboard render whatever the session has.
  if (home === null || home.source.trim().length === 0) {
    return { phase: 'failed', createdAt }
  }
  return { phase: 'ready', createdAt }
}
