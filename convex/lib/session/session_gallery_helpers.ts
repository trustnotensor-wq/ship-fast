import { ConvexError } from 'convex/values'

import type { Doc, Id } from '../../_generated/dataModel'
import type { QueryCtx } from '../../_generated/server'
import { applyEditsToSource } from '../edit_helpers'
import {
  loadCachedTranslationsForSource,
  type CachedSourceTranslation,
} from './session_translation_cache_helpers'
import {
  getGalleryCategories,
  getGalleryCategoryOptions,
  isGalleryVisibleSession,
  isPublicShowcaseSession,
  matchesGalleryFilters,
} from '../gallery_helpers'
import {
  getUserId,
  hashOwnerSecret,
  isUserAdmin,
} from './session_access_helpers'

export type PublicGalleryArtifacts = {
  preview: Doc<'previews'> | null
  homeModule: Doc<'generatedModules'> | null
  siteSpec: Doc<'siteSpecs'> | null
  edits?: Doc<'edits'>[] | null
  translations?: CachedSourceTranslation[] | null
  // The composition spec travels with the previews row even when the render
  // source comes from generatedModules (world-lane sessions have both), so
  // the shell can honor formatContract regardless of which source renders.
  compositionSpecJson?: string | null
}

export type PublicGallerySessionOptions = {
  legacySiteSpecFallback?: boolean
  previewReadyFromStoredPreview?: boolean
}

export type PublicGalleryListInput = {
  limit?: number
  page?: number
  search?: string
  category?: string
}

export type OwnedGalleryListInput = PublicGalleryListInput & {
  anonymousClientId?: string
  includeArchived?: boolean
}

function readGalleryLimit(value: number | undefined): number {
  const limit = value ?? 12
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new ConvexError({
      code: 'INVALID_ARGUMENT',
      message: 'limit must be a positive integer',
    })
  }
  return Math.min(limit, 48)
}

function readGalleryPage(value: number | undefined): number {
  const page = value ?? 1
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new ConvexError({
      code: 'INVALID_ARGUMENT',
      message: 'page must be a positive integer',
    })
  }
  return page
}

async function loadPublicGalleryBaseArtifacts(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
): Promise<PublicGalleryArtifacts> {
  const [homeModule, siteSpec] = await Promise.all([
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
  ])
  const hasSourceWithoutPreview =
    (homeModule?.source && isLikelyGeneratedSource(homeModule.source)) ||
    readGeneratedSourceFromSiteSpec(siteSpec) !== undefined
  const previewRow = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', sessionId),
    )
    .order('desc')
    .first()
  const preview = hasSourceWithoutPreview ? null : previewRow
  const edits = await ctx.db
    .query('edits')
    .withIndex('by_sessionId_createdAt', (index) =>
      index.eq('sessionId', sessionId),
    )
    .collect()
    .catch(() => [])

  const compositionSpecJson = previewRow?.compositionSpecJson ?? null
  const baseArtifacts =
    edits.length > 0
      ? { preview, homeModule, siteSpec, edits, compositionSpecJson }
      : { preview, homeModule, siteSpec, compositionSpecJson }

  return baseArtifacts
}

export async function loadPublicGalleryArtifacts(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
  preferredLanguage?: string,
): Promise<PublicGalleryArtifacts> {
  const baseArtifacts = await loadPublicGalleryBaseArtifacts(ctx, sessionId)
  const rawSource = resolveGalleryGeneratedSource(baseArtifacts)
  const editedSource = applyEditsToSource(
    rawSource,
    baseArtifacts.edits ?? undefined,
  )
  const translations = await loadCachedTranslationsForSource(
    ctx,
    preferredLanguage,
    editedSource,
    sessionId,
  )

  return translations.length > 0
    ? { ...baseArtifacts, translations }
    : baseArtifacts
}

function isLikelyGeneratedSource(source: string | undefined): boolean {
  if (source === undefined) return false
  const trimmed = source.trim()
  if (!trimmed) return false
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) {
    return true
  }
  if (/(?:^|\n)\s*(?:root|\$page)\s*=/.test(trimmed)) return true
  return false
}

function readGeneratedSourceFromSiteSpec(
  siteSpec: Doc<'siteSpecs'> | null,
): string | undefined {
  const candidates = [siteSpec?.specJson, siteSpec?.spec]

  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue

    try {
      const parsed = JSON.parse(candidate) as unknown
      if (
        parsed !== null &&
        typeof parsed === 'object' &&
        'pages' in parsed &&
        parsed.pages !== null &&
        typeof parsed.pages === 'object'
      ) {
        const home = (parsed.pages as Record<string, unknown>).home
        if (typeof home === 'string' && isLikelyGeneratedSource(home))
          return home
      }
    } catch {
      if (isLikelyGeneratedSource(candidate)) return candidate
    }
  }

  return undefined
}

function resolveGalleryGeneratedSource(
  artifacts: PublicGalleryArtifacts,
): string {
  const { preview, homeModule, siteSpec } = artifacts
  return preview?.generatedSource &&
    isLikelyGeneratedSource(preview.generatedSource)
    ? preview.generatedSource
    : (readGeneratedSourceFromSiteSpec(siteSpec) ??
        (homeModule?.source && isLikelyGeneratedSource(homeModule.source)
          ? homeModule.source
          : undefined) ??
        (preview?.html && isLikelyGeneratedSource(preview.html)
          ? preview.html
          : undefined) ??
        '')
}

function containsPublicGalleryBlockedPreviewText(
  text: string | undefined | null,
): boolean {
  if (typeof text !== 'string' || text.trim().length === 0) return false
  return /(?:failed to render|renderer-error|does not support|unsupported|cannot render)/i.test(
    text,
  )
}

function isRenderableGallerySource(source: string): boolean {
  const trimmed = source.trim()
  if (!trimmed) return false
  if (containsPublicGalleryBlockedPreviewText(trimmed)) return false

  return isLikelyGeneratedSource(trimmed)
}

export function hasRenderablePublicGalleryArtifact(
  artifacts: PublicGalleryArtifacts,
): boolean {
  return isRenderableGallerySource(resolveGalleryGeneratedSource(artifacts))
}

/**
 * Resolves the same source `resolveGalleryGeneratedSource` would return, but
 * reads lazily so the gallery LIST path doesn't pull every artifact doc for
 * every listed session. Read order mirrors the semantics: when a siteSpec
 * home source or a home module exists, the preview row is nulled out
 * (`hasSourceWithoutPreview`), so previews is only read when neither applies.
 */
async function resolvePublicGalleryRenderableSource(
  ctx: Pick<QueryCtx, 'db'>,
  sessionId: Id<'sessions'>,
): Promise<string> {
  const siteSpec = await ctx.db
    .query('siteSpecs')
    .withIndex('by_sessionId', (index) => index.eq('sessionId', sessionId))
    .first()
  const specHome = readGeneratedSourceFromSiteSpec(siteSpec)
  if (specHome !== undefined) return specHome

  const homeModule = await ctx.db
    .query('generatedModules')
    .withIndex('by_sessionId_moduleKey', (index) =>
      index.eq('sessionId', sessionId).eq('moduleKey', 'home'),
    )
    .first()
  if (homeModule?.source && isLikelyGeneratedSource(homeModule.source)) {
    return homeModule.source
  }

  const previewRow = await ctx.db
    .query('previews')
    .withIndex('by_sessionId_version', (index) =>
      index.eq('sessionId', sessionId),
    )
    .order('desc')
    .first()
  if (
    previewRow?.generatedSource &&
    isLikelyGeneratedSource(previewRow.generatedSource)
  ) {
    return previewRow.generatedSource
  }
  if (previewRow?.html && isLikelyGeneratedSource(previewRow.html)) {
    return previewRow.html
  }
  return ''
}

export type PublicGallerySession = ReturnType<
  typeof serializePublicGallerySession
>

export function serializePublicGallerySession(
  session: Doc<'sessions'>,
  artifacts: PublicGalleryArtifacts,
  options: PublicGallerySessionOptions = {},
) {
  const previewReady =
    session.status === 'preview_ready' ||
    (options.previewReadyFromStoredPreview === true &&
      artifacts.preview !== null)
  const siteSpecJson =
    artifacts.siteSpec?.specJson ??
    (options.legacySiteSpecFallback === true
      ? artifacts.siteSpec?.spec
      : undefined) ??
    null
  // Return raw source + html + edits + translations — the caller
  // (session-preview-raw-response.ts) runs prepareSessionRender to bake
  // them in. This avoids duplicating transformation logic.
  const rawSource = resolveGalleryGeneratedSource(artifacts)
  const previewHtml = artifacts.preview?.html ?? null
  return {
    id: session._id,
    sessionId: session._id,
    prompt: session.prompt,
    preferredLanguage: session.preferredLanguage,
    themeOverride: session.themeOverride ?? null,
    themeMode: session.themeMode ?? null,
    selectedBrandLogo: session.selectedBrandLogo ?? null,
    status: session.status ?? null,
    previewVersion: artifacts.preview?.version ?? session.previewVersion ?? 0,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt ?? session.createdAt,
    moduleSource: rawSource.trim().length > 0 ? rawSource : null,
    generatedSource: artifacts.preview?.generatedSource ?? null,
    html: previewHtml,
    compositionSpecJson:
      artifacts.compositionSpecJson ??
      artifacts.preview?.compositionSpecJson ??
      null,
    edits: artifacts.edits ?? null,
    translations: artifacts.translations ?? null,
    siteSpecJson,
    categories: getGalleryCategories(session.prompt),
    elapsed: session.elapsed ?? null,
    homepageReady: session.homepageReady ?? null,
    siteSpecReady: session.siteSpecReady ?? null,
    ready: session.ready ?? null,
    readiness: {
      homepageReady: session.homepageReady ?? null,
      siteSpecReady: session.siteSpecReady ?? null,
      ready: session.ready ?? null,
      previewReady,
    },
  }
}

/**
 * Longest prompt text a gallery LIST endpoint will hand back.
 *
 * `listPublicSessions` is unauthenticated and enumerable, so it must not
 * become a bulk dump of everybody's raw prompt text. The gallery card only
 * renders the prompt as a card title, so a truncated copy is all the UI
 * needs. The single-session detail path is deliberately NOT truncated: it
 * serves one already-public session and feeds that session's own preview
 * HTML title.
 */
const GALLERY_LIST_PROMPT_MAX_LENGTH = 100

/**
 * Truncate a prompt for a list payload, preserving whole words where it can
 * and appending an ellipsis so the UI can tell the text was cut.
 */
export function toGalleryListPrompt(prompt: string): string {
  const collapsed = prompt.trim().replace(/\s+/g, ' ')
  if (collapsed.length <= GALLERY_LIST_PROMPT_MAX_LENGTH) return collapsed

  const hardCut = collapsed.slice(0, GALLERY_LIST_PROMPT_MAX_LENGTH)
  const lastSpace = hardCut.lastIndexOf(' ')
  // Only fall back to a word boundary when it keeps most of the budget;
  // a single very long token would otherwise collapse to almost nothing.
  const body =
    lastSpace > GALLERY_LIST_PROMPT_MAX_LENGTH * 0.6
      ? hardCut.slice(0, lastSpace)
      : hardCut
  return `${body.trimEnd()}…`
}

/**
 * Minimal metadata returned by gallery LIST endpoints.
 *
 * Only the fields the gallery card chrome needs: sessionId, prompt,
 * categories, elapsed, ready, and updatedAt for preview image cache
 * busting.  No HTML, no generated source, no siteSpec, no translations,
 * no theme, and no cost.
 * Preview HTML is fetched per-card via the per-session thumbnail endpoint.
 */
type GallerySessionMetadata = {
  sessionId: Id<'sessions'>
  prompt: string
  categories: string[]
  elapsed: number | null
  ready: boolean | null
  updatedAt: number
  isPrivate: boolean
}

function toGallerySessionMetadata(
  session: Doc<'sessions'>,
): GallerySessionMetadata {
  return {
    sessionId: session._id,
    prompt: toGalleryListPrompt(session.prompt),
    // Categorisation reads the FULL prompt on purpose — truncating first
    // would silently drop category keywords past the cutoff.
    categories: getGalleryCategories(session.prompt),
    elapsed: session.elapsed ?? null,
    ready: session.ready ?? null,
    updatedAt: session.updatedAt ?? session.createdAt,
    isPrivate: session.isPrivate === true,
  }
}

export async function listPublicGallerySessions(
  ctx: QueryCtx,
  args: PublicGalleryListInput,
) {
  const limit = readGalleryLimit(args.limit)
  const requestedPage = readGalleryPage(args.page)

  // Super-admins see every generation on the gallery/homepage regardless of
  // the private flag (PRODUCT-SPEC.md §Super-Admin Access). Non-admin callers
  // get the public-only view via the by_public_createdAt index.
  //
  // Private sessions are NEVER merged into this listing — not even the
  // caller's own. PRODUCT-SPEC.md's Pricing & Tiers table requires private
  // sessions to stay "hidden from gallery" with no owner carve-out, and the
  // card this listing feeds renders its live preview via
  // `/api/sessions/:id/preview-raw`, which is served by an unauthenticated
  // Convex HTTP client (`createRuntimeConvexHttpClient`, see
  // session-preview-raw-response.ts) that can never prove ownership. A
  // private session surfaced here would render a gallery card whose preview
  // permanently fails with "Preview not found or not public" for every
  // viewer, including the owner — the card should never have been listed in
  // the first place. Owners find their private work in "My generations"
  // (`listOwnedGallerySessions`), a separate, owner-scoped listing.
  const isAdmin = await isUserAdmin(ctx)

  const buildSessionQuery = () =>
    isAdmin
      ? ctx.db.query('sessions').withIndex('by_createdAt').order('desc')
      : ctx.db
          .query('sessions')
          .withIndex('by_public_createdAt', (index) =>
            index.eq('isPrivate', false),
          )
          .order('desc')
  // ponytail: full index-range collect — session docs are small (~KBs), but
  // artifact docs are not, so renderability is checked only for the page
  // slice below. Ceiling: at ~5k+ sessions this re-approaches the 16MB read
  // limit; upgrade path is a denormalized renderable flag on sessions.
  const candidateSessions = await buildSessionQuery().collect()

  const visibleSessions = candidateSessions.filter(isPublicShowcaseSession)
  const searchFilteredSessions = visibleSessions.filter((session) =>
    matchesGalleryFilters(session, args.search, undefined),
  )
  const availableCategories = getGalleryCategoryOptions(searchFilteredSessions)
  const filteredSessions = searchFilteredSessions.filter((session) =>
    matchesGalleryFilters(session, undefined, args.category),
  )

  const total = filteredSessions.length
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const page = Math.min(requestedPage, totalPages)

  // Renderability requires reading fat artifact docs (previews/siteSpecs/
  // generatedModules), so it is checked only for sessions on the requested
  // page — never for the whole table. Up to `limit` extra candidates are
  // checked to backfill slots left by unrenderable sessions, keeping each
  // call bounded at ~2*limit artifact resolutions. Trade-off vs the old
  // check-everything order: `total`/`availableCategories` count
  // gallery-visible sessions whether or not their artifacts render.
  const pageStart = (page - 1) * limit
  const pageSessions: Doc<'sessions'>[] = []
  const checkEnd = Math.min(pageStart + limit * 2, filteredSessions.length)
  for (
    let index = pageStart;
    index < checkEnd && pageSessions.length < limit;
    index += 1
  ) {
    const session = filteredSessions[index]
    const source = await resolvePublicGalleryRenderableSource(ctx, session._id)
    if (isRenderableGallerySource(source)) pageSessions.push(session)
  }
  const items = pageSessions.map(toGallerySessionMetadata)

  return {
    items,
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
    availableCategories,
  }
}

export async function loadPublicGallerySession(
  ctx: QueryCtx,
  sessionIdValue: string,
) {
  const sessionId = ctx.db.normalizeId('sessions', sessionIdValue)
  if (sessionId === null) return null

  const session = await ctx.db.get(sessionId)
  if (session === null || !isGalleryVisibleSession(session)) {
    return null
  }

  // Private sessions are visible to admins and the session owner. Non-owners
  // get null (treated as not found) so private URLs aren't enumerable.
  if (session.isPrivate === true) {
    const isAdmin = await isUserAdmin(ctx)
    if (!isAdmin) {
      const userId = await getUserId(ctx)
      if (userId === undefined || session.userId !== userId) {
        return null
      }
    }
  }

  const artifacts = await loadPublicGalleryArtifacts(
    ctx,
    session._id,
    session.preferredLanguage,
  )
  if (!hasRenderablePublicGalleryArtifact(artifacts)) return null

  return serializePublicGallerySession(session, artifacts)
}

// "My generations" — returns sessions owned by the caller (signed-in userId via
// Convex auth, or anonymousClientId hashed to anonymousClientIdHash), including
// PRIVATE sessions the caller owns. Excludes sessions owned by anyone else.
export async function listOwnedGallerySessions(
  ctx: QueryCtx,
  args: OwnedGalleryListInput,
) {
  const userId = await getUserId(ctx)
  const anonymousClientIdHash =
    userId === undefined && args.anonymousClientId !== undefined
      ? await hashOwnerSecret(args.anonymousClientId)
      : undefined

  if (userId === undefined && anonymousClientIdHash === undefined) {
    return {
      items: [],
      page: 1,
      limit: Math.min(Math.max(args.limit ?? 12, 1), 48),
      total: 0,
      totalPages: 1,
      hasNext: false,
      hasPrev: false,
      availableCategories: [],
    }
  }

  const ownedSessions =
    userId !== undefined
      ? await ctx.db
          .query('sessions')
          .withIndex('by_userId', (index) => index.eq('userId', userId))
          .collect()
      : await ctx.db
          .query('sessions')
          .withIndex('by_anonymousClientIdHash', (index) =>
            index.eq('anonymousClientIdHash', anonymousClientIdHash),
          )
          .collect()

  // by_userId / by_anonymousClientIdHash are NOT createdAt-ordered, so sort
  // newest-first to match the public gallery's by_public_createdAt desc order.
  ownedSessions.sort(
    (left, right) =>
      Number(right.createdAt ?? right._creationTime ?? 0) -
      Number(left.createdAt ?? left._creationTime ?? 0),
  )

  // Owned sessions are visible to their owner regardless of gallery-ready
  // signals (a private in-progress generation is still "mine"), but we keep
  // the gallery-visible filter so the grid shows previews once they exist.
  const visibleSessions = ownedSessions.filter(isGalleryVisibleSession)
  const archiveFilteredSessions =
    args.includeArchived === true
      ? visibleSessions
      : visibleSessions.filter((session) => session.isArchived !== true)
  const searchFilteredSessions = archiveFilteredSessions.filter((session) =>
    matchesGalleryFilters(session, args.search, undefined),
  )
  const availableCategories = getGalleryCategoryOptions(searchFilteredSessions)
  const filteredSessions = searchFilteredSessions.filter((session) =>
    matchesGalleryFilters(session, undefined, args.category),
  )

  const limit = Math.min(Math.max(args.limit ?? 12, 1), 48)
  const requestedPage = Math.max(args.page ?? 1, 1)

  const total = filteredSessions.length
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const page = Math.min(requestedPage, totalPages)
  const pageSessions = filteredSessions.slice((page - 1) * limit, page * limit)
  const items = pageSessions.map(toGallerySessionMetadata)

  return {
    items,
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
    availableCategories,
  }
}
