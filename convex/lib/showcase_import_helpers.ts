import type { Doc } from '../_generated/dataModel'
import { hasRenderablePublicGalleryArtifact } from './session/session_gallery_helpers'

/**
 * Pure helpers for copying a finished, public showcase generation from one
 * Convex deployment (e.g. staging) into another (e.g. production).
 *
 * The copy is deliberately an ALLOW-LIST: only the fields a gallery card and
 * the public /preview page render are carried over. Owner identity, IP and
 * client hashes, cost, Slack payloads, deployment slugs and prompt-cache keys
 * never leave the source deployment.
 */

/** Session fields copied verbatim from the source session. */
export const SHOWCASE_SESSION_FIELDS = [
  'prompt',
  'preferredLanguage',
  'preferredExportTarget',
  'status',
  'genuiStatus',
  'homepageReady',
  'siteSpecReady',
  'ready',
  'elapsed',
  'themeOverride',
  'themeMode',
  'selectedBrandLogo',
  'previewVersion',
  'engineVersion',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof Doc<'sessions'>)[]

export type ShowcaseSessionFields = Pick<
  Doc<'sessions'>,
  (typeof SHOWCASE_SESSION_FIELDS)[number]
>

export type ShowcaseEligibility = {
  isPrivate: boolean
  showcaseExcluded: boolean
  deleted: boolean
  isDraft: boolean
  cloneMode: boolean
}

export type ShowcaseModule = Pick<
  Doc<'generatedModules'>,
  'moduleKey' | 'source' | 'status' | 'createdAt' | 'updatedAt'
>

export type ShowcasePreview = Pick<
  Doc<'previews'>,
  | 'version'
  | 'html'
  | 'generatedSource'
  | 'compositionSpecJson'
  | 'siteSpecJson'
  | 'createdAt'
  | 'source'
>

export type ShowcaseSiteSpec = Pick<
  Doc<'siteSpecs'>,
  'specJson' | 'spec' | 'createdAt' | 'updatedAt'
>

export type ShowcaseEdit = Omit<
  Doc<'edits'>,
  '_id' | '_creationTime' | 'sessionId' | 'userId'
>

export type ShowcaseRunCompleted = {
  createdAt: number
  elapsedMs?: number
  previewVersion?: number
}

/** What the source deployment hands the runner for one session. */
export type ShowcaseExport = {
  sourceSessionId: string
  session: ShowcaseSessionFields
  eligibility: ShowcaseEligibility
  modules: ShowcaseModule[]
  preview: ShowcasePreview | null
  siteSpec: ShowcaseSiteSpec | null
  edits: ShowcaseEdit[]
  runCompleted: ShowcaseRunCompleted | null
  thumbnail: {
    url: string
    contentType: string
    size: number
    cacheVersion: string
  } | null
}

/** Copies only the allow-listed fields, dropping any that are unset. */
export function pickShowcaseSessionFields(
  session: Doc<'sessions'>,
): ShowcaseSessionFields {
  const picked: Record<string, unknown> = {}
  for (const field of SHOWCASE_SESSION_FIELDS) {
    const value = session[field]
    if (value !== undefined) picked[field] = value
  }
  return picked as ShowcaseSessionFields
}

export function readShowcaseEligibility(
  session: Doc<'sessions'>,
): ShowcaseEligibility {
  return {
    isPrivate: session.isPrivate === true,
    showcaseExcluded: session.showcaseExcluded === true,
    deleted: session.deletedAt !== undefined,
    isDraft: session.isDraft === true,
    cloneMode: session.cloneMode === true,
  }
}

/**
 * The imported session document: public, platform-owned (no userId, no
 * anonymous owner secret/client hash — so nobody can edit, claim or delete
 * it through the app), and listed in the public gallery.
 */
export function buildImportedSessionDoc(fields: ShowcaseSessionFields) {
  return {
    ...fields,
    isPrivate: false,
    isDraft: false,
  }
}

/** The preview thumbnail is only valid for the session version it was cut for. */
export function sessionCacheVersion(fields: {
  createdAt: number
  updatedAt?: number
}): string {
  return String(fields.updatedAt ?? fields.createdAt)
}

const CONVEX_STORAGE_URL_PATTERN =
  /https:\/\/[a-z0-9-]+\.convex\.(?:cloud|site)\/api\/storage\/[0-9a-f-]{36}/gi

/** Absolute Convex file-storage URLs baked into a source (user uploads). */
export function findConvexStorageUrls(text: string | undefined): string[] {
  if (!text) return []
  return [...new Set(text.match(CONVEX_STORAGE_URL_PATTERN) ?? [])]
}

export function collectShowcaseStorageUrls(
  bundle: Pick<ShowcaseExport, 'modules' | 'preview' | 'siteSpec' | 'edits'>,
): string[] {
  const texts = [
    ...bundle.modules.map((module) => module.source),
    bundle.preview?.html,
    bundle.preview?.generatedSource,
    bundle.preview?.siteSpecJson,
    bundle.siteSpec?.specJson,
    bundle.siteSpec?.spec,
    ...bundle.edits.flatMap((edit) => [edit.afterHtml, edit.afterText]),
  ]
  return [...new Set(texts.flatMap(findConvexStorageUrls))]
}

/** Replaces every occurrence of each `from` URL with its target-deployment URL. */
export function rewriteStorageUrls<T extends string | undefined>(
  text: T,
  urlMap: ReadonlyMap<string, string>,
): T {
  if (text === undefined || urlMap.size === 0) return text
  let rewritten: string = text
  for (const [from, to] of urlMap) rewritten = rewritten.split(from).join(to)
  return rewritten as T
}

/** `https://lovable-lark-258.convex.cloud` → `lovable-lark-258`. */
export function deploymentNameFromUrl(url: string): string {
  const host = new URL(url).hostname
  const name = host.split('.')[0]
  if (!name) throw new Error(`Cannot derive deployment name from ${url}`)
  return name
}

const READY_STATUSES = new Set(['preview_ready'])

/**
 * Every reason this export must NOT become a public showcase. Empty = OK.
 * Runs on both sides: in the runner before any upload, and inside the import
 * mutation so a hand-crafted payload cannot bypass it.
 */
export function collectShowcaseProblems(
  bundle: Pick<
    ShowcaseExport,
    'session' | 'modules' | 'preview' | 'siteSpec' | 'edits'
  > & { eligibility?: ShowcaseEligibility },
  rewrittenStorageUrls: ReadonlySet<string> = new Set(),
): string[] {
  const problems: string[] = []
  const { eligibility, session } = bundle
  if (eligibility?.isPrivate) problems.push('session is private')
  if (eligibility?.showcaseExcluded)
    problems.push('session is showcaseExcluded (capture account)')
  if (eligibility?.deleted) problems.push('session is deleted')
  if (eligibility?.isDraft) problems.push('session is a draft')
  if (eligibility?.cloneMode)
    problems.push('clone-mode sessions are not supported')

  if (!session.prompt?.trim()) problems.push('prompt is empty')
  if (!READY_STATUSES.has(session.status ?? ''))
    problems.push(`status is ${session.status ?? 'unset'}, not preview_ready`)

  const moduleKeys = bundle.modules.map((module) => module.moduleKey)
  if (new Set(moduleKeys).size !== moduleKeys.length)
    problems.push('duplicate generatedModules moduleKey')
  const homeModule =
    bundle.modules.find((module) => module.moduleKey === 'home') ?? null
  if (homeModule === null) problems.push('no home module')
  if (bundle.preview === null) problems.push('no preview row')

  const renderable = hasRenderablePublicGalleryArtifact({
    homeModule: homeModule as Doc<'generatedModules'> | null,
    preview: bundle.preview as Doc<'previews'> | null,
    siteSpec: bundle.siteSpec as Doc<'siteSpecs'> | null,
  })
  if (!renderable) problems.push('home source is not renderable')

  const unmapped = collectShowcaseStorageUrls(bundle).filter(
    (url) => !rewrittenStorageUrls.has(url),
  )
  if (unmapped.length > 0)
    problems.push(
      `${unmapped.length} source-deployment storage URL(s) not re-uploaded`,
    )
  return problems
}
