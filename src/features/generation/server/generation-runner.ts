/**
 * Production generation runner — the single live website generation path.
 *
 * Single model call via OpenRouter, real Pexels/Unsplash photos, raw HTML output.
 * No spec pipeline, no module decomposition, no repair passes.
 * The model's full attention goes into visual design.
 *
 * Homepage is persisted immediately via completeGeneration; subpages
 * generate in the background and persist via persistSubpage as they
 * complete. The dashboard picks them up on the next Convex subscription
 * tick.
 */
import { createHash } from 'node:crypto'

import { parseHTML } from 'linkedom'
import {
  retrieveStockPhotoCandidates,
  type StockPhotoCandidate,
} from '@/features/generation/server/stock-media-retrieval'
import {
  dropMedia,
  normalizeGeneratedImageMedia,
  normalizeSrcset,
  normalizeCssUrls,
} from '@/features/generation/server/generation-image-media'
import {
  normalizeGeneratedVideoMedia,
  selectPexelsVideoFile,
} from '@/features/generation/server/generation-media'
import { createLogger } from '@/lib/logger'
import { generateContextAwareQuery } from '@/lib/image-context'
import { SIMPLE_PROMPT, ART_DIRECTOR_PROMPT } from './generation-prompts'
import { generateConvexBackend } from '@ship-fast/engine/genui/convex-codegen.js'
import { routeToModuleKey } from '@ship-fast/engine/site-model.js'
import type {
  LakebedDefinition,
  LakebedField,
} from '@ship-fast/engine/genui/types.js'
import {
  classifyBrief,
  buildKindContract,
  satisfiesKindStructure,
  hasFooter,
  type SiteKind,
} from './site-kind'
import {
  addUsage,
  newUsage,
  usageTotal,
} from '@/features/generation/sitegen/usage.ts'
import {
  planSubpages,
  planSubpagesWithLlm,
  type UsageReporter,
  planWebsiteWithLlm,
  requestsPinnedProductStory,
  unionPagePlans,
  generateSubpagesInParallel,
  MAX_PAGES,
  type PersistSubpageInput,
} from './subpage-orchestration'
import {
  collectFragmentIds,
  compileSiteNavigation,
  planSiteRoutes,
} from '@ship-fast/engine/site-navigation.js'
import { explicitSectionNavigation } from './navigation-scope'
import { generateSite, healSite, prepareSiteGeneration } from '../sitegen/index'
import { AI } from '../sitegen/ai'
import type { CategoryOverrides } from '../sitegen/rubric'
import type { SharedPromptOverrides } from '../sitegen/shared-prompt'
import { injectImageFallbackRuntime } from './image-fallback-runtime'
import { resolveBriefAnchor } from './brief-anchor'
import {
  buildBriefContract,
  resolveOutputLocale,
  selectSitegenModel,
} from './locale-contract'
import {
  inspectCopy,
  issueWeight,
  regenerationNotes,
  repairCurrency,
} from './copy-fidelity'
import { fallbackQueries, filterOffSubjectPhotos } from './stock-relevance'
import { screenStockPhotos } from './stock-vision-screen'
import { injectNarrowViewportRuntime } from '@/shared/narrow-viewport-runtime'
import { enhancePinnedBottleHero } from '@/features/generation/server/pinned-hero-art'
import {
  validateGeneratedHtml,
  partitionValidationIssues,
  FatalValidationError,
  repairDocumentHead,
  repairInteractiveCompleteness,
  repairPinnedStory,
  repairHeroMedia,
  repairPhotoReuse,
  repairTextContrast,
  repairBrokenScripts,
  repairBrandName,
  repairDroppedMarkupCharacters,
} from './html-validation'

// Re-export for backward compatibility — tests and scripts import these
// from the generation runner. The canonical implementation lives in
// subpage-orchestration.ts / html-validation.ts.
export {
  planSubpages,
  planSubpagesWithLlm,
  unionPagePlans,
  type PersistSubpageInput,
  validateGeneratedHtml,
  partitionValidationIssues,
  FatalValidationError,
  repairDocumentHead,
  repairInteractiveCompleteness,
  repairPinnedStory,
}

// ── Persistence interface (same shape as the old generation-runner) ─────

export type PersistCompleteGenerationInput = {
  sessionId: string
  anonymousOwnerSecret?: string
  siteSpecJson?: string
  source?: string
  compositionSpecJson?: string
  /** Subpage routes the homepage links, generated after it persists. */
  pendingSiteRoutes?: string[]
  tasks: Array<{
    id: string
    label: string
    status: 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'FAILED'
    filename?: string
    files?: string[]
  }>
  usage?: {
    model: string
    inputTokens: number
    outputTokens: number
    totalTokens: number
    cachedInputTokens?: number
    reasoningTokens?: number
    providerCost?: number
    estimatedCost?: number
  }
  cost?: number
}

export type PersistFailGenerationInput = {
  sessionId: string
  anonymousOwnerSecret?: string
  message: string
}

export type GenerationPersistence = {
  completeGeneration: (
    input: PersistCompleteGenerationInput,
  ) => Promise<{ previewVersion: number }>
  failGeneration: (input: PersistFailGenerationInput) => Promise<unknown>
  persistSubpage?: (input: PersistSubpageInput) => Promise<unknown>
  /** Quiet heal revision — patches home source in place (no version bump,
   * no events, no iframe reload). */
  patchHealSource?: (source: string) => Promise<unknown>
  /**
   * Once subpages settle: recompile every stored page against the pages that
   * actually persisted (Convex `settleSiteNavigationPublic`), atomically on
   * the current sources so a user edit made meanwhile is kept.
   */
  settleSiteNavigation?: () => Promise<{ changed: string[]; routes: string[] }>
  /**
   * Reconcile the stored cost once every LLM call has settled. Optional: a
   * caller without it keeps the homepage-stage figure, exactly as before.
   */
  finalizeCost?: (input: FinalizeCostInput) => Promise<unknown>
  /**
   * Fires the moment stock photos are retrieved — before the homepage LLM
   * call — so the client intro loader can populate its mock frame and chips
   * with the planned imagery instead of waiting for HTML extraction.
   */
  publishIntroImages?: (input: { imageUrls: string[] }) => Promise<unknown>
}

export interface FinalizeCostInput {
  sessionId: string
  settledCost: number
  model?: string
  provider?: string
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  reasoningTokens?: number
  usageSource?: 'provider' | 'estimated'
}

const SUBPAGE_USAGE_MODEL = 'openrouter/gpt-oss-120b'

const MODEL = 'deepseek/deepseek-v4.1-flash-1017-fast' // sitegen engine
// The gateway serves 1017 at ~150 tok/s (no Baseten on the team allowlist), so the
// writer alone takes ~85-90s; 90s cancelled prod session kh74hn40… on 2026-11-10.
const GENERATION_TIMEOUT_MS = 150_000
const PINNED_STORY_TIMEOUT_MS = 150_000
const CANDIDATE_COUNT = 1
// The prompt system is selected per session: an explicit request override,
// else the Convex feature flag `generation.promptStyle`, else this default.
// The default matches the client-side default in src/lib/home/prompt-style.ts
// so a payload that omits the field (playground batch hooks) runs the SAME
// lane as the homepage — the 2026-08-30 audit traced the weak commerce and
// software results to those hooks silently falling back to 'simple'. The
// software lane has since been removed; this comment is historical.
const DEFAULT_PROMPT_STYLE = 'art-director'

type PromptStyle = 'simple' | 'art-director' | 'custom'

const resolveSystemPrompt = (
  style: PromptStyle,
  customSystemPrompt?: string,
): string => {
  if (style === 'simple') return SIMPLE_PROMPT
  if (style === 'custom') {
    const custom = customSystemPrompt?.trim()
    // A blank custom prompt must never send an empty system message —
    // fall back to the production prompt.
    if (custom) return custom
  }
  return ART_DIRECTOR_PROMPT
}

type PexelsPhoto = Partial<StockPhotoCandidate> & {
  url: string
  alt: string
}

type OpenRouterUsage = {
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  providerCost?: number
  estimatedCost?: number
}

export type RunPlaygroundGenerationInput = {
  sessionId: string
  prompt: string
  /** Hard color constraint from design reference analysis — injected into system prompt */
  colorConstraint?: string | null
  preferredLanguage?: string
  anonymousOwnerSecret?: string
  promptStyle?: PromptStyle
  /** Snapshot of the custom system prompt when promptStyle is 'custom'. */
  customSystemPrompt?: string
  /** Origin the request arrived on — heal loads preview-raw from it. */
  appOrigin?: string
  /** Disable heal and subpage follow-up work for evaluation harness runs. */
  runBackgroundTasks?: boolean
  /** Evaluation-harness override of sitegen CATEGORIES fields. */
  categoryOverrides?: CategoryOverrides
  /** Evaluation-harness replacement of sitegen's shared global prompt blocks. */
  sharedPromptOverrides?: SharedPromptOverrides
  /** EXPERIMENT harness argument — sitegen fan-out (see sitegen/fanout.ts) */
  fanout?: boolean
  persistence: GenerationPersistence
  signal?: AbortSignal
}

export type RunPlaygroundGenerationResult =
  | { status: 'completed'; previewVersion: number }
  | { status: 'failed'; message: string }

type LakebedElementAttrs = {
  table?: string
  operation?: string
}

const lakebedIdentifier = (value: string, fallback: string): string => {
  const normalized = value
    .trim()
    .replace(/[^A-Za-z0-9_$]+/g, '_')
    .replace(/^[^A-Za-z_$]+/, '')
  return normalized || fallback
}

const readLakebedAttribute = (
  attrs: string,
  name: string,
): string | undefined => {
  const match = attrs.match(
    new RegExp(
      `\\b${name}\\s*=\\s*(?:\\"([^\\"]+)\\"|'([^']+)'|([^\\s>]+))`,
      'i',
    ),
  )
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

const readLakebedElementAttrs = (
  attrs: string,
  operationAttribute: string,
): LakebedElementAttrs => ({
  table: readLakebedAttribute(attrs, 'data-lakebed-table'),
  operation: readLakebedAttribute(attrs, operationAttribute),
})

const lakebedField = (type: LakebedField['type']): LakebedField => ({
  type,
  default: type === 'number' ? 0 : '',
  seedFromProps: false,
})

/**
 * Extract the backend contract declared by generated HTML markers and forms.
 *
 * This stays deterministic and local: it never spends another model call.
 * generated pages can opt into explicit operations with
 * `data-lakebed-query`, `data-lakebed-mutation`, and `data-lakebed-table`.
 * Forms become submission tables with fields inferred from named controls.
 */
export const extractLakebedDefinitionFromHtml = (
  html: string,
): LakebedDefinition => {
  const tables = new Map<string, Record<string, LakebedField>>()
  const queries = new Map<
    string,
    { name: string; table: string; body: string }
  >()
  const mutations = new Map<
    string,
    { name: string; table: string; body: string }
  >()

  const ensureTable = (rawName: string): string => {
    const name = lakebedIdentifier(rawName, 'records')
    if (!tables.has(name)) tables.set(name, {})
    return name
  }

  const addOperation = (
    operationAttribute: 'data-lakebed-query' | 'data-lakebed-mutation',
    target: Map<string, { name: string; table: string; body: string }>,
  ) => {
    const tagPattern = new RegExp(`<[^>]*\\b${operationAttribute}\\s*=`, 'gi')
    for (const match of html.matchAll(tagPattern)) {
      const start = match.index ?? 0
      const end = html.indexOf('>', start)
      const attrs = end === -1 ? html.slice(start) : html.slice(start, end)
      const parsed = readLakebedElementAttrs(attrs, operationAttribute)
      if (!parsed.operation) continue
      const name = lakebedIdentifier(parsed.operation, 'operation')
      const table = ensureTable(parsed.table ?? name)
      if (!target.has(name)) {
        target.set(name, {
          name,
          table,
          body: `ctx.db.${table}.${operationAttribute === 'data-lakebed-query' ? 'query' : 'insert'}(args)`,
        })
      }
    }
  }

  addOperation('data-lakebed-query', queries)
  addOperation('data-lakebed-mutation', mutations)

  for (const formMatch of html.matchAll(
    /<form\b([^>]*)>([\s\S]*?)<\/form>/gi,
  )) {
    const attrs = formMatch[1] ?? ''
    const body = formMatch[2] ?? ''
    const table = ensureTable(
      readLakebedAttribute(attrs, 'data-lakebed-table') ??
        readLakebedAttribute(attrs, 'name') ??
        'submissions',
    )
    for (const control of body.matchAll(
      /<(?:input|textarea|select)\b([^>]*)>/gi,
    )) {
      const controlAttrs = control[1] ?? ''
      const rawName =
        readLakebedAttribute(controlAttrs, 'name') ??
        readLakebedAttribute(controlAttrs, 'id')
      if (!rawName) continue
      const fieldName = lakebedIdentifier(rawName, 'value')
      const type =
        readLakebedAttribute(controlAttrs, 'type')?.toLowerCase() === 'number'
          ? 'number'
          : 'string'
      tables.get(table)![fieldName] = lakebedField(type)
    }
    const mutationName = lakebedIdentifier(
      readLakebedAttribute(attrs, 'data-lakebed-mutation') ?? `submit_${table}`,
      `submit_${table}`,
    )
    if (!mutations.has(mutationName)) {
      mutations.set(mutationName, {
        name: mutationName,
        table,
        body: `ctx.db.${table}.insert(args)`,
      })
    }
  }

  return {
    tables: [...tables].map(([name, fields]) => ({ name, fields })),
    queries: [...queries.values()],
    mutations: [...mutations.values()],
  }
}

const extractGeneratedProjectName = (html: string, prompt: string): string => {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
  const candidate = (title ?? heading ?? '').replace(/<[^>]+>/g, '').trim()
  return candidate || prompt.trim().slice(0, 80) || 'Ship Fast App'
}

const buildGeneratedSiteSpecJson = (html: string, prompt: string): string => {
  const lakebed = extractLakebedDefinitionFromHtml(html)
  return JSON.stringify({
    projectName: extractGeneratedProjectName(html, prompt),
    userPrompt: prompt,
    lakebed,
    convexBackend: generateConvexBackend(lakebed),
  })
}

// ── Pexels ─────────────────────────────────────────────────────────────

type PexelsVideo = {
  url: string
  posterUrl?: string
  alt: string
}

type PexelsVideosResponse = {
  videos?: Array<{
    image?: string
    video_files?: Array<{
      file_type?: string
      quality?: string
      link?: string
    }>
  }>
}

/**
 * Detect explicit video intent in the prompt. Ported from the legacy engine
 * (media-hints.ts) — only explicit motion/video requests trigger the video
 * lane, so a photo site never pays the extra API call.
 */
export const requestsVideoMedia = (prompt: string): boolean =>
  /\b(?:background\s+video|video|videos|motion|showreel|film)\b/i.test(prompt)

/** Product briefs often mention film or video capabilities without asking for stock footage. */
export const requestsPinnedStoryStockVideo = (prompt: string): boolean =>
  !/\b(?:no|without|avoid|exclude|do\s+not|don't)\s+(?:(?:any|using|use|stock|background)\s+)*(?:videos?|footage|showreel)\b/i.test(
    prompt,
  ) &&
  /\b(?:background\s+video|video\s+footage|product\s+video|showreel)\b/i.test(
    prompt,
  )

/**
 * Derive a photo search query from the user prompt by stripping common
 * prefixes ("build me a", "create a", "I own a", "we're a", ...) and
 * suffixes ("website", "site", "landing page", ...), then cutting the
 * relative clause. Falls back to the first 4 words (minus a leading
 * pronoun) if no pattern matches.
 *
 * "Build me a website for a bakery" → "bakery"
 * "Design a landing page for a hotel in Norway" → "hotel in Norway"
 * "I own a cozy board game shop in Portland, stocking..." →
 *   "cozy board game shop in Portland"
 *
 * The first-person forms matter: real briefs read "I own/run/sell a …",
 * and the old first-4-words fallback searched Pexels for "I own a cozy" —
 * which returned coffee-shop photos for a board game shop, and the model
 * then wrote coffee copy to match the photos (observed 2026-08-30).
 */
export function derivePhotoQuery(prompt: string): string {
  const prefixPattern =
    /^(?:build\s+me\s+(?:a|an)\s+|create\s+(?:a|an)\s+|make\s+(?:a|an)\s+|design\s+(?:a|an)\s+|generate\s+(?:a|an)\s+|i\s+want\s+(?:a|an)\s+)/i
  const firstPersonPattern =
    /^(?:i|we)(?:['’]m|['’]re|\s+am|\s+are)?(?:\s+(?:own|run|sell|offer|have|operate|provide|founded|started|opened|launched|launching|building|starting|creating|opening|writing|making|selling|running))?\s+(?:a|an|the|my|our)\s+/i
  const suffixPattern =
    /\s+(?:website|site|landing\s+page|web\s+page|page|app)\s*$/i
  const forPattern = /\s+for\s+(?:a|an|the)\s+/i
  const dedicatedToPattern =
    /^(?:(?:a|an|the)\s+)?(?:website|site|landing\s+page|web\s+page|page)\s+(?:dedicated|devoted)\s+to\s+(?:the\s+)?(.+?)\s*[.!?]*$/i
  // Relative/participial clause after the subject noun phrase — search
  // engines want "chocolate shop in Portland", not the whole sentence.
  const clausePattern =
    /\s*(?:,|\s+that\s+|\s+which\s+|\s+who\s+|\s+where\s+|\s+so\s+that\s+)[\s\S]*$/i

  const dedicatedToMatch = prompt.match(dedicatedToPattern)
  if (dedicatedToMatch?.[1]?.trim()) return dedicatedToMatch[1].trim()

  let core = prompt.replace(prefixPattern, '')
  if (core === prompt) core = prompt.replace(firstPersonPattern, '')
  const extracted = core !== prompt

  // If "for a/an/the" is present, take everything after it — handles
  // "website for a bakery" → "bakery", "landing page for a hotel" → "hotel"
  const forMatch = core.match(forPattern)
  if (forMatch && forMatch.index !== undefined) {
    core = core.slice(forMatch.index + forMatch[0].length)
  }

  // Cut the trailing clause only when a real subject was extracted — the
  // untouched-fallback path keeps its historical behavior.
  if (extracted) core = core.replace(clausePattern, '')

  // Strip trailing website/site/app/etc. and any leading article.
  core = core.replace(suffixPattern, '')
  core = core.replace(/^(?:a|an|the)\s+/i, '')

  // If nothing was stripped or the result is too short, fall back —
  // minus a leading pronoun so Pexels never sees "I own a cozy".
  if (core.length < 3 || core === prompt) {
    const withoutPronoun = prompt.replace(
      /^(?:i|we)(?:['’]m|['’]re|\s+am|\s+are)?\s+/i,
      '',
    )
    return withoutPronoun.split(/\s+/).slice(0, 4).join(' ')
  }

  return core.trim().replace(/[.!?]+$/, '')
}

/**
 * Preserve the brief's visual and cultural context when looking up the
 * generation's stock-media candidates. The context-aware resolver is also
 * used by image replacement, so a person-oriented Indian brief, for example,
 * does not silently fall back to an unrelated generic portrait query.
 */
export function deriveContextAwarePhotoQuery(
  prompt: string,
  _siteKind: SiteKind,
): string {
  const subject = derivePhotoQuery(prompt)
  const query =
    generateContextAwareQuery(subject, {
      section: 'hero',
      prompt,
    }) || subject
  // "hero banner" is a layout word, not a subject: stock search engines
  // answer it with banner graphics and it dilutes the subject terms.
  return query.replace(/^hero banner\s+/i, '') || subject
}

// ── Non-Latin brief → English photo gloss ────────────────────────────────
// Pexels/Unsplash index English only. For briefs written in a non-Latin
// script (Hindi, Nepali, Tamil, Gujarati, Odia, Malayalam, Bengali, …) the
// raw-text query returns nothing or irrelevant photos, so retrieval searches
// a short English gloss of the brief instead. Copy language, the language
// block, and <html lang> are untouched — this only feeds the photo search.

const PHOTO_GLOSS_MODEL = 'openai/gpt-oss-120b'
const photoGlossAI = new AI()
const PHOTO_GLOSS_TIMEOUT_MS = 4_000
const PHOTO_GLOSS_CACHE_TTL_MS = 5 * 60_000
const PHOTO_GLOSS_CACHE_MAX_ENTRIES = 500

const photoGlossCache = new Map<string, { query: string; expiresAt: number }>()

const PHOTO_GLOSS_SYSTEM_PROMPT = `You translate a website brief into one English stock-photo search phrase of 3–6 words naming the business or subject AND what it visibly does — the activity, art form, product or place (e.g. "grocery delivery vegetables market", "classical dance class rehearsal", "bank loan counter customer"). Never generic words like courses, services, solutions, academy alone. Reply with ONLY the phrase, lowercase, no punctuation, no explanation.`

/**
 * True when the raw brief is unusable as a stock-photo query: either its
 * letters are mostly non-Latin script, or the resolved output language is
 * not English and the prompt carries almost no ASCII words (romanized or
 * code-mixed briefs such as Hinglish).
 */
export const briefNeedsEnglishPhotoGloss = (
  prompt: string,
  preferredLanguage?: string,
): boolean => {
  const letters = prompt.match(/\p{L}/gu) ?? []
  if (letters.length === 0) return false
  const latinLetters = prompt.match(/\p{Script=Latin}/gu) ?? []
  if (latinLetters.length / letters.length < 0.5) return true
  const language = preferredLanguage?.trim().toLowerCase()
  if (!language || language === 'en') return false
  const asciiWords = prompt.match(/[a-z]+/gi) ?? []
  return asciiWords.length < 4
}

/**
 * One cheap planner-class LLM call mapping a brief to a 3–6 word English
 * stock-photo search phrase. Cached by brief hash like the prompt-language
 * classifier; returns null on any failure so callers keep the raw-text path.
 */
export const deriveEnglishPhotoGloss = async (
  prompt: string,
  signal?: AbortSignal,
): Promise<string | null> => {
  const normalized = prompt.trim().slice(0, 2_000)
  if (!normalized) return null
  const key = createHash('sha256').update(normalized).digest('hex')
  const cached = photoGlossCache.get(key)
  if (cached) {
    if (cached.expiresAt > Date.now()) return cached.query
    photoGlossCache.delete(key)
  }
  const controller = new AbortController()
  const timeout = setTimeout(
    () => controller.abort(new Error('Photo gloss timed out')),
    PHOTO_GLOSS_TIMEOUT_MS,
  )
  signal?.addEventListener('abort', () => controller.abort(signal.reason), {
    once: true,
  })
  try {
    const { text: raw } = await photoGlossAI.call(
      PHOTO_GLOSS_SYSTEM_PROMPT,
      `Website brief: ${normalized}`,
      { model: PHOTO_GLOSS_MODEL, signal: controller.signal },
    )
    const phrase = raw
      .replace(/<[^>]*>/g, ' ')
      .replace(/[^a-z0-9\s-]/gi, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 8)
      .join(' ')
    // Reject empty phrases and non-ASCII echoes of the source script.
    if (
      phrase.length < 3 ||
      phrase.split('').some((char) => char.charCodeAt(0) > 0x7f)
    )
      return null
    if (photoGlossCache.size >= PHOTO_GLOSS_CACHE_MAX_ENTRIES) {
      const oldestKey = photoGlossCache.keys().next().value
      if (typeof oldestKey === 'string') photoGlossCache.delete(oldestKey)
    }
    photoGlossCache.set(key, {
      query: phrase,
      expiresAt: Date.now() + PHOTO_GLOSS_CACHE_TTL_MS,
    })
    return phrase
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Async variant of {@link deriveContextAwarePhotoQuery}. Non-Latin briefs
 * search stock media with the English gloss; everything else keeps the
 * historical raw-text behavior.
 */
export const resolveContextAwarePhotoQuery = async (
  prompt: string,
  siteKind: SiteKind,
  preferredLanguage?: string,
  signal?: AbortSignal,
): Promise<string> => {
  if (briefNeedsEnglishPhotoGloss(prompt, preferredLanguage)) {
    const gloss = await deriveEnglishPhotoGloss(prompt, signal)
    if (gloss) return deriveContextAwarePhotoQuery(gloss, siteKind)
  }
  return deriveContextAwarePhotoQuery(prompt, siteKind)
}

/** Use explicit setting or material cues; omit stock when the brief has none. */
export const deriveAtmosphericPhotoQuery = (
  prompt: string,
  plannedQuery = '',
): string => {
  const settingWords = [
    'street',
    'city',
    'urban',
    'coast',
    'coastal',
    'ocean',
    'sea',
    'beach',
    'forest',
    'woodland',
    'mountain',
    'alpine',
    'desert',
    'garden',
    'countryside',
    'trail',
    'studio',
    'kitchen',
    'home',
    'rain',
    'snow',
    'sunrise',
    'sunset',
    'night',
  ]
  const settings = settingWords.filter((word) =>
    new RegExp(`\\b${word}\\b`, 'i').test(prompt),
  )
  const materialPhrase = prompt.match(
    /\b(?:ingredients?|materials?|(?:distilled|woven|forged|blended|formulated|built|made|crafted) from)\s*(?::|include|including|of)?\s+([a-z][a-z\s,&-]{2,48}?)(?=[.;\n]|$)/i,
  )?.[1]
  const materials = materialPhrase
    ?.split(/,|\band\b|&/i)
    .map((part) => part.trim().split(/\s+/).slice(0, 3).join(' '))
    .filter((part) => part.length > 2)
    .slice(0, 2)
  const proposed = plannedQuery.trim().slice(0, 120)
  const introducesSetting = settingWords.some(
    (word) =>
      new RegExp(`\\b${word}\\b`, 'i').test(proposed) &&
      !new RegExp(`\\b${word}\\b`, 'i').test(prompt),
  )
  const inventsTexture =
    /\b(?:pavement|facade|tiles|concrete|generic texture)\b/i.test(proposed) &&
    !/\b(?:pavement|facade|tiles|concrete|generic texture)\b/i.test(prompt)
  const missesMaterialCloseup =
    Boolean(materials?.length) &&
    !/\b(?:close[- ]?up|macro|still[- ]?life|detail)\b/i.test(proposed)
  if (
    proposed &&
    !introducesSetting &&
    !inventsTexture &&
    !missesMaterialCloseup
  ) {
    return proposed
  }
  if (settings.length > 0) {
    return `${settings.slice(0, 3).join(' ')} place human experience natural light editorial photography`
  }
  if (
    /\b(?:travel|journey|trip|destination|explor(?:e|ation)|adventure)\b/i.test(
      prompt,
    )
  ) {
    return /\b(?:first light|dawn|sunrise)\b/i.test(prompt)
      ? 'travel journey dawn moments human experience editorial photography'
      : 'travel journey human moments natural light editorial photography'
  }
  if (materials?.length) {
    return `${materials.join(' ')} closeup still life editorial photography`
  }
  return ''
}

// Over-fetch, drop off-subject candidates (stock-relevance.ts) and photos
// showing someone else's brand/screen/place (stock-vision-screen.ts), keep at
// most 8 — the model, intro loader and media enforcement only ever see survivors.
// With the old 4-per-provider fetch the filter had nothing to choose from.
const STOCK_PHOTO_LIMIT = 8
const fetchPexelsPhotos = async (
  query: string,
  brief: string,
  signal?: AbortSignal,
): Promise<PexelsPhoto[]> => {
  // a long specific query can return nothing (→ no hero media at all);
  // retry with shorter subject-only phrases before giving up
  for (const attempt of [query, ...fallbackQueries(query)]) {
    const candidates = await retrieveStockPhotoCandidates({
      query: attempt,
      perProvider: 8,
    })
    if (candidates.length === 0) continue
    const screened = await screenStockPhotos(
      filterOffSubjectPhotos(candidates, attempt).photos,
      brief,
      { signal },
    )
    return screened.slice(0, STOCK_PHOTO_LIMIT)
  }
  return []
}

/**
 * Same query-derivation + retrieval the runner performs, exported so session
 * creation can warm `session.introImageUrls` before the engine has even
 * loaded the session document. Pinned-story prompts keep the context-derived
 * query here (the refined one needs the LLM website plan); the runner
 * republishes its own list seconds later, so this is a best-effort early
 * list — last write wins.
 */
export const prefetchIntroPhotoUrls = async (
  prompt: string,
): Promise<string[]> => {
  try {
    const photoQuery = await resolveContextAwarePhotoQuery(
      prompt,
      classifyBrief(prompt),
    )
    if (!photoQuery) return []
    const photos = await fetchPexelsPhotos(photoQuery, prompt)
    return photos.map((photo) => photo.url)
  } catch {
    return []
  }
}

/**
 * Fetch up to 2 Pexels videos for a query. Picks an HD mp4 file when one
 * exists (falling back to the first file), and keeps the poster frame.
 * Ported from the legacy engine (media-hints.ts) — same endpoint and
 * file-selection strategy.
 */
async function fetchPexelsVideos(query: string): Promise<PexelsVideo[]> {
  const apiKey = process.env.PEXELS_API_KEY
  if (!apiKey?.trim()) return []

  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=2`
  const res = await fetch(url, {
    headers: { Authorization: apiKey },
    signal: AbortSignal.timeout(2_000),
  }).catch(() => null)
  if (!res || !res.ok) return []

  const data: PexelsVideosResponse = await res
    .json()
    .catch(() => ({ videos: [] }))
  return (data.videos ?? []).flatMap((video) => {
    const file = selectPexelsVideoFile(video.video_files)
    return file?.link
      ? [{ url: file.link, posterUrl: video.image, alt: query }]
      : []
  })
}

/**
 * Sanitize a Pexels alt text string for safe inclusion in the prompt.
 * Strips HTML tags, markdown, and truncates to 60 chars. This prevents
 * prompt injection from untrusted third-party API text.
 */
function sanitizeAltText(alt: string): string {
  return alt
    .replace(/<[^>]*>/g, '') // strip HTML tags
    .replace(/[*_`#\[\]]/g, '') // strip markdown syntax
    .slice(0, 60)
    .trim()
}

function buildMediaBlock(photos: PexelsPhoto[], videos: PexelsVideo[]): string {
  const lines: string[] = []
  if (photos.length > 0) {
    lines.push(
      "Real photos available (use the exact URLs). Use them for the setting, crowds and craft around the subject; a photo never stands in for a named or priced item (product, property, room, dish), a named project or case study, or a named person (team member, teacher, lawyer, author) — show such an item by its name set large on a coloured panel, a named person by their initials on one, never an empty frame. Skip any that do not fit, and never let a photo's content steer the copy or the brand:",
      ...photos.map(
        (p, i) => `  ${i + 1}. ${p.url} — ${sanitizeAltText(p.alt)}`,
      ),
    )
  }
  if (videos.length > 0) {
    lines.push(
      'Use these real videos (use the exact mp4 URLs; add the poster frame via the poster attribute):',
      ...videos.map((v, i) => {
        const poster = v.posterUrl ? ` | poster: ${v.posterUrl}` : ''
        return `  ${i + 1}. ${v.url}${poster}`
      }),
    )
  }
  if (lines.length === 0) {
    return 'No verified photography is available. Do not use image URLs, placeholder images, or stock-media URLs; use typography, icons, and CSS surfaces instead.'
  }
  return lines.join('\n')
}

/**
 * Prompt block used when no stock media was found (Pexels API returned
 * nothing). Tells the model to use typography, icons, and CSS surfaces
 * instead of inventing image URLs.
 */
const NO_MEDIA_BLOCK =
  'No photography is available. Do not use image URLs, placeholder images, or stock-media URLs; use typography, icons, tables, charts, and CSS surfaces instead.'

/**
 * Keep the model from inventing stock-media URLs. Any photo/video/poster
 * src that points at a stock host (pexels, picsum, unsplash, loremflickr)
 * must match the retrieved inventory. Unverified media rejects the artifact;
 * never substitute unrelated imagery or clips.
 */
/**
 * Placeholder / random-image services. Never approved website media. Matched
 * so their references are removed from the document instead of failing the
 * generation.
 */
const PLACEHOLDER_MEDIA_URL =
  /(?:https?:)?\/\/(?:placeholdr\.dev|placehold\.co|picsum\.photos|loremflickr\.com|via\.placeholder\.com|dummyimage\.com)(?:[/:?#]|$)/i

export const enforceVerifiedMediaUrls = (
  source: string,
  media: {
    photos?: PexelsPhoto[]
    videos?: PexelsVideo[]
    authorizedImages?: string[]
  },
): string => {
  const photos = (media.photos ?? []).filter((photo) => {
    try {
      const url = new URL(photo.url)
      return (
        url.protocol === 'https:' &&
        ['images.pexels.com', 'images.unsplash.com'].includes(url.hostname)
      )
    } catch {
      return false
    }
  })
  const videos = (media.videos ?? []).filter((video) => {
    try {
      const url = new URL(video.url)
      return url.protocol === 'https:' && url.hostname === 'videos.pexels.com'
    } catch {
      return false
    }
  })
  const imageResult = normalizeGeneratedImageMedia(source, { photos, videos })
  const videoResult = normalizeGeneratedVideoMedia(imageResult.html, videos)
  const issue = [...imageResult.issues, ...videoResult.issues][0]
  if (issue) throw new Error(`Media provider policy: ${issue.message}`)
  const imageUrls = new Set([
    ...photos.map((photo) => photo.url),
    ...videos.flatMap((video) => (video.posterUrl ? [video.posterUrl] : [])),
    ...(media.authorizedImages ?? []),
  ])
  const videoUrls = new Set(videos.map((video) => video.url))
  // Compare by origin+pathname, the same identity the retrieved inventory uses.
  // An exact string compare also rejected a supplied asset whenever the
  // document carried a different but equivalent form of the same URL (a
  // rewritten query string, an HTML-escaped ampersand), which failed the whole
  // generation over media that was in fact approved.
  const identityOf = (value: string): string | null => {
    try {
      const url = new URL(value)
      return `${url.origin}${url.pathname}`
    } catch {
      return null
    }
  }
  const imageIdentities = new Set(
    [...imageUrls].map(identityOf).filter((id): id is string => id !== null),
  )
  const videoIdentities = new Set(
    [...videoUrls].map(identityOf).filter((id): id is string => id !== null),
  )
  const { document } = parseHTML(videoResult.html)
  for (const element of document.querySelectorAll(
    'img, input[type="image"], image, video, source',
  )) {
    const videoSource =
      element.localName === 'video' ||
      (element.localName === 'source' && Boolean(element.closest('video')))
    if (
      element.localName === 'source' &&
      !videoSource &&
      !element.closest('picture')
    )
      continue
    let dropped = false
    for (const attribute of ['src', 'poster', 'href', 'xlink:href']) {
      const url = element.getAttribute(attribute)
      if (url === null) continue
      // Placeholder and random-image services are never approved media. They
      // are dropped here rather than thrown on, for the same reason: the ban
      // exists so placeholder art never renders, and removing the element
      // satisfies that without discarding the whole page.
      if (PLACEHOLDER_MEDIA_URL.test(url)) {
        dropMedia(element)
        dropped = true
        break
      }
      const allowed =
        videoSource && attribute === 'src' ? videoIdentities : imageIdentities
      // Unapproved media is dropped, never thrown. Removing the element is
      // what keeps the guarantee: the URL leaves the document entirely, so it
      // cannot render. Failing the whole generation over one bad reference
      // discarded complete sites for a repairable defect.
      // Verified stock images get placement-specific alt text for accessibility.
      const parsed = (() => {
        try {
          return new URL(url)
        } catch {
          return null
        }
      })()
      const isStock =
        parsed &&
        [
          'images.unsplash.com',
          'source.unsplash.com',
          'images.pexels.com',
        ].includes(parsed.hostname)
      if (isStock && imageIdentities.has(identityOf(url) ?? url)) {
        const altText = photos.find(
          (photo) => identityOf(photo.url) === identityOf(url),
        )?.alt
        if (element.localName === 'img' && altText)
          element.setAttribute('alt', altText)
        if (
          element.localName === 'input' &&
          element.getAttribute('type') === 'image' &&
          altText
        )
          element.setAttribute('alt', altText)
      }
      if (!allowed.has(identityOf(url) ?? url)) {
        dropMedia(element)
        dropped = true
        break
      }
    }
    if (dropped) continue
    const srcset = element.getAttribute('srcset')
    if (srcset)
      element.setAttribute(
        'srcset',
        normalizeSrcset(srcset, (url) =>
          imageIdentities.has(identityOf(url) ?? url) ? url : 'none',
        ),
      )
  }
  // Background images and static image URLs in scripts cannot bypass the
  // provider restriction. CDN scripts, navigation links and audio are separate.
  for (const element of document.querySelectorAll('style, [style]')) {
    const css =
      element.localName === 'style'
        ? (element.textContent ?? '')
        : (element.getAttribute('style') ?? '')
    normalizeCssUrls(css, (url) => {
      if (
        /^(?:data:image\/svg\+xml|#)/i.test(url) ||
        /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i.test(url) ||
        PLACEHOLDER_MEDIA_URL.test(url)
      )
        return 'none'
      return imageIdentities.has(identityOf(url) ?? url) ? url : 'none'
    })
  }
  // Browsers enforce the same source boundary for URLs assembled later by
  // authored JavaScript. Audio retains its existing supported source hosts.
  const imageSources = [...imageUrls].map((url) => {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  })
  const videoSources = [...videoUrls].map((url) => {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  })
  const policy = `img-src data: blob: ${imageSources.join(' ')}; media-src https://cdn.pixabay.com/audio/ https://www.soundhelix.com/examples/mp3/ ${videoSources.join(' ')}`
  const authoredSource = document.toString().replace(/<meta\b[^>]*>/gi, '')
  document.querySelector('[data-stock-media-attribution]')?.remove()
  const selected = photos.filter(
    (photo) =>
      photo.photographer &&
      photo.photographerUrl &&
      photo.providerUrl &&
      (authoredSource.includes(photo.url) ||
        authoredSource.includes(photo.url.replace(/&/g, '&amp;'))),
  )
  if (selected.length && document.body) {
    // The credit is built after the CSS sanitisation loop, so generated page CSS
    // cannot reach it: it rendered as unstyled body text. Everything it needs is
    // therefore declared inline. `position: relative` (never fixed/absolute)
    // keeps it in normal flow at the end of the document, so it reserves its own
    // space and the page scrolls past it; `clear: both` escapes floated layouts;
    // the max z-index only settles paint order against a final section that is
    // itself positioned, so the credit is never hidden underneath one. It also
    // carries its own opaque backdrop and explicit colours, so it stays legible
    // whatever the generated page background is.
    const credit = document.createElement('aside')
    credit.setAttribute('data-stock-media-attribution', '')
    credit.setAttribute('aria-label', 'Photo credits')
    credit.setAttribute(
      'style',
      [
        'display:block',
        'position:relative',
        'z-index:2147483647',
        'clear:both',
        'box-sizing:border-box',
        'width:100%',
        'max-width:100%',
        'margin:24px 0 0',
        'padding:10px 16px',
        'background:#f4f4f5',
        'border-top:1px solid #d4d4d8',
        'border-radius:0',
        'color:#52525b',
        'font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif',
        'font-size:12px',
        'font-weight:400',
        'font-style:normal',
        'line-height:1.5',
        'letter-spacing:normal',
        'text-align:center',
        'overflow-wrap:anywhere',
      ].join(';'),
    )
    selected.forEach((photo, index) => {
      const item = document.createElement('span')
      // the runtime drops the line when the photo turns into a name tile
      item.setAttribute('data-sg-src', photo.url)
      if (index > 0) item.append(' · ')
      item.append('Photo by ')
      const creator = document.createElement('a')
      creator.setAttribute('href', photo.photographerUrl ?? '')
      creator.setAttribute(
        'style',
        'color:#18181b;text-decoration:underline;text-underline-offset:2px',
      )
      creator.textContent = photo.photographer ?? ''
      const provider = document.createElement('a')
      provider.setAttribute('href', photo.providerUrl ?? '')
      provider.setAttribute(
        'style',
        'color:#18181b;text-decoration:underline;text-underline-offset:2px',
      )
      provider.textContent =
        photo.provider === 'unsplash' ? 'Unsplash' : 'Pexels'
      item.append(creator, ' on ', provider, '.')
      credit.append(item)
    })
    document.body.append(credit)
  }
  const existing = document.querySelector('meta[data-stock-media-policy]')
  if (existing?.getAttribute('content') === policy) return document.toString()
  existing?.remove()
  const head = document.querySelector('head') ?? document.createElement('head')
  if (!head.isConnected) document.documentElement.prepend(head)
  const meta = document.createElement('meta')
  meta.setAttribute('http-equiv', 'Content-Security-Policy')
  meta.setAttribute('data-stock-media-policy', '')
  meta.setAttribute('content', policy)
  head.prepend(meta)
  return document.toString()
}

/**
 * Software lane: remove stock-media references outright instead of rewriting
 * them — there is no verified set to rewrite TO. <img> tags pointing at a
 * stock host are deleted (the model was told not to emit them; whatever
 * slips through must not render), and CSS url() references become `none`.
 */
export function stripStockMedia(source: string): string {
  return source
    .replace(
      /<img\b[^>]*\bsrc=["']https?:\/\/[^"']*(?:images\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com|picsum\.photos|loremflickr\.com)[^"']*["'][^>]*>/gi,
      '',
    )
    .replace(
      /(url\(\s*["']?)https?:\/\/[^\s)'"`]*(?:images\.unsplash\.com|source\.unsplash\.com|images\.pexels\.com|picsum\.photos|loremflickr\.com)[^\s)'"`]*(["']?\s*\))/gi,
      '$1none$2',
    )
}

// ── Brand profile ─────────────────────────────────────────────────────

export type BrandProfile = {
  brand?: string
  domain?: string
  logo?: string
  description?: string
  colors?: string[]
}

type BrandfetchResponse = {
  name?: string
  claimed?: boolean
  qualityScore?: number
  logos?: Array<{
    type?: string
    formats?: Array<{ src?: string }>
  }>
  descriptions?: Array<{ value?: string }>
  colors?: Array<{ hex?: string }>
}

// A brand is a capitalised name in a NAMING position: after a naming cue
// ("named Kaveri", "for fictional Fold Studio"), as an appositive ("Build
// Fieldwork, a journal…", "Tideform: …") or in quotes. Every other capitalised
// word in a brief is a place, language, platform or acronym ("in Portland",
// "French bakery", "on Steam", "B2B SaaS") — branding the site with it is
// worse than letting the model name the business.
const BRAND_NAMING_CUE =
  /\b(?:named|called|titled|dubbed|fictional|brand(?:ed)?|nomm[ée]e?|appel[ée]e?|llamad[oa]|namens|chiamat[oa])\s+$/i
const BRAND_APPOSITIVE =
  /^(?:\s*,\s*(?:a|an|the|un|une|una|ein|eine)\b|\s*[:—–]|\s+-\s)/i
const BRAND_QUOTED = /["“'‘]$/

export function extractBrandCandidate(prompt: string): string | null {
  const stopwords = new Set([
    'The',
    'A',
    'An',
    'And',
    'For',
    'With',
    'From',
    'This',
    'That',
    'Your',
    'Our',
    'My',
    'Website',
    'Landing',
    'Page',
    'Site',
    'App',
    'Product',
    // Prompt verbs — capitalized sentence-openers are not brand names.
    'Build',
    'Create',
    'Design',
    'Make',
    'Generate',
    'I',
    'We',
    'You',
  ])
  for (const m of prompt.matchAll(
    /\b[A-Z][a-zA-Z&]{2,}(?:\s+[A-Z][a-zA-Z&]{2,}){0,2}\b/g,
  )) {
    const words = m[0].split(/\s+/)
    // "Build Fieldwork" matches as one two-word candidate; dropping it on
    // the stopword must not swallow the real brand riding behind the verb.
    if (words.length > 1 && stopwords.has(words[0])) words.shift()
    const name = words.join(' ')
    // plural acronyms ("FAQs", "KPIs", "APIs") are content, not brands
    if (stopwords.has(words[0]) || /^[A-Z]{2,}s$/.test(name)) continue
    const end = (m.index ?? 0) + m[0].length
    const before = prompt.slice(0, m.index)
    if (
      BRAND_NAMING_CUE.test(before) ||
      BRAND_APPOSITIVE.test(prompt.slice(end)) ||
      BRAND_QUOTED.test(before)
    ) {
      return name
    }
  }
  return null
}

// The domain is guessed from the name, and a guessed domain can belong to
// someone else: northwindlogistics.com is parked, so Brandfetch answered with
// the parking company and the page wore a white "HugeDomains" logo (breadth
// run 97). Brandfetch's assets count only when its brand name is the brief's.
const brandMatches = (brand: string, name: string | undefined): boolean => {
  const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const a = squash(brand)
  const b = squash(name ?? '')
  const first = squash(brand.split(/\s+/)[0] ?? '')
  return (
    b.length > 0 &&
    (a.includes(b) || b.includes(a) || (first.length >= 4 && b.includes(first)))
  )
}

function brandToDomain(brand: string): string | null {
  const normalized = brand.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (normalized.length < 3) return null
  return `${normalized}.com`
}

/**
 * Resolve a brand profile from the prompt via Brandfetch. Best-effort: a
 * hung request must never eat the generation budget (3s timeout). Ported
 * from the legacy engine (brand-profile.ts).
 */
export async function resolveBrandProfile(
  prompt: string,
): Promise<BrandProfile | null> {
  const brand = extractBrandCandidate(prompt)
  if (!brand) return null

  const profile: BrandProfile = { brand }

  const domain = brandToDomain(brand)
  if (!domain) return profile

  profile.domain = domain

  try {
    const response = await fetch(
      `https://api.brandfetch.io/v2/brands/${domain}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.BRANDFETCH_API_KEY || ''}`,
        },
        signal: AbortSignal.timeout(3_000),
      },
    )
    if (response.ok) {
      const data = (await response.json()) as BrandfetchResponse
      // a parked domain can carry the brief's name too (Brandfetch names it
      // after the domain, run 98): an unclaimed record under 0.5 quality is
      // dropped (parked 0.35; real unclaimed bakery 0.75, coffee 0.96)
      if (
        !brandMatches(brand, data.name) ||
        (!data.claimed && (data.qualityScore ?? 1) < 0.5)
      )
        return profile
      const logoUrl = data.logos?.find((l) => l.type === 'logo')?.formats?.[0]
        ?.src
      if (logoUrl) profile.logo = logoUrl
      if (data.descriptions?.[0]?.value) {
        profile.description = data.descriptions[0].value.slice(0, 300)
      }
      if (data.colors) {
        profile.colors = data.colors
          .map((c) => c.hex)
          .filter((hex): hex is string => Boolean(hex))
          .slice(0, 5)
      }
    }
  } catch {
    // Brandfetch is best-effort; continue with prompt-derived brand only.
  }

  return profile
}

function buildBrandBlock(profile: BrandProfile | null): string {
  if (!profile) return ''
  const entries = Object.entries(profile)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `- ${k}: ${String(v)}`)
  if (entries.length === 0) return ''
  return `Brand profile:
${entries.join('\n')}`
}

// ── OpenRouter ─────────────────────────────────────────────────────────

// Structural validation and deterministic repair for generated HTML now
// live in ./html-validation — shared with subpage-orchestration.ts, which
// cannot import from this file (this file already imports from it).

/**
 * Craft scorecard for a generated HTML page, used to pick the stronger of
 * two parallel candidates. Universal checks trace to contracts both live
 * prompts mandate (Tailwind CDN, two Google Font families, hover states,
 * motion, interactivity, nav, CTA, a real footer, content density); the
 * kind-scoped checks grade what makes the page WORK as a site of its kind
 * (commerce: prices + product grid; content: editorial structure; local:
 * contact/location). Both
 * candidates in a run share the same kind, so the per-kind checks never
 * skew selection between them. Scoring only — a low score still ships;
 * structure is guidance, not a gate.
 */
export type CraftScore = {
  score: number
  checks: Record<string, boolean>
}

export function scoreCandidate(html: string, kind: SiteKind): CraftScore {
  const lower = html.toLowerCase()
  const checks: Record<string, boolean> = {}

  // 1. Tailwind loaded via the CDN script — both prompts' output rules.
  checks.tailwind_cdn = lower.includes('cdn.tailwindcss.com')

  // 2. Google Fonts display + body pair — both prompts mandate exactly two
  //    contrasting families.
  const fontFamilyParams = lower.match(/family=[^&"'\s]+/g) ?? []
  checks.two_font_families =
    lower.includes('fonts.googleapis.com') && fontFamilyParams.length >= 2

  // 3. Hover states.
  checks.hover_states = /:hover|hover:|group-hover/.test(lower)

  // 4. Motion — transitions/animations.
  checks.subtle_motion = /transition|animate-|animation:|@keyframes/.test(lower)

  // 5. Real interactivity — own JavaScript or event wiring.
  const scriptBlocks = lower.match(/<script[^>]*>[\s\S]*?<\/script>/g) ?? []
  const hasOwnJavaScript = scriptBlocks.some((block) => {
    const openTag = block.slice(0, block.indexOf('>') + 1)
    if (/\bsrc\s*=/.test(openTag)) return false // skip CDN loaders
    const body = block.replace(/<\/script>\s*$/, '')
    return body.slice(body.indexOf('>') + 1).trim().length > 0
  })
  checks.real_interactivity =
    lower.includes('addeventlistener') ||
    /\son(click|input|change|submit|keydown|keyup)\s*=/.test(lower) ||
    hasOwnJavaScript

  // 6. Navigation/header.
  checks.nav_present =
    /<nav[\s>]/.test(lower) ||
    /<header[\s>]/.test(lower) ||
    /class="[^"]*\bsticky\b/.test(lower)

  // 7. CTA or interactive control.
  checks.cta_present =
    /<button[\s>]/.test(lower) ||
    /<(input|select|textarea)[\s>]/.test(lower) ||
    /<a[^>]+class="[^"]*(bg-|rounded-)/.test(lower)

  // 8. A real footer — the most-dropped universal element in the 2026-08-30
  //    audit (23% presence on software briefs). Own check so a footerless
  //    candidate loses to its sibling; content_density no longer hides its
  //    absence.
  checks.footer_present = hasFooter(html)

  // 9. Content density — counts real content markers; raw length stays the
  //    tie-break, not a check. Footer removed from the marker OR — it has
  //    its own check now.
  const contentMarkers =
    lower.match(/<(h2|h3|section|img|form|table|li|blockquote)[\s>/]/g) ?? []
  checks.content_density = contentMarkers.length >= 6

  // 10. Media policy — no kind-specific enforcement; images are optional
  //     for all briefs (the model decides based on the INFER THE INTERFACE
  //     instruction).
  checks.media_policy = true

  // 11. Kind key structure — what makes the page work as a site of its
  //     kind ('unknown' always passes).
  checks.kind_structure = satisfiesKindStructure(kind, html)

  const score = Object.values(checks).filter(Boolean).length
  return { score, checks }
}

// ── Runner ─────────────────────────────────────────────────────────────

function createGenerationAbortScope(callerSignal?: AbortSignal): {
  signal: AbortSignal
  extend: (timeoutMs: number) => void
  dispose: () => void
} {
  const controller = new AbortController()
  const abortFromCaller = () => controller.abort(callerSignal?.reason)

  if (callerSignal?.aborted) abortFromCaller()
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true })

  let timeout = setTimeout(
    () => controller.abort(new Error('Generation timed out')),
    GENERATION_TIMEOUT_MS,
  )

  return {
    signal: controller.signal,
    extend: (timeoutMs) => {
      clearTimeout(timeout)
      timeout = setTimeout(
        () => controller.abort(new Error('Generation timed out')),
        timeoutMs,
      )
    },
    dispose: () => {
      clearTimeout(timeout)
      callerSignal?.removeEventListener('abort', abortFromCaller)
    },
  }
}

export async function runPlaygroundGeneration({
  sessionId,
  prompt,
  colorConstraint,
  preferredLanguage,
  anonymousOwnerSecret,
  promptStyle,
  customSystemPrompt,
  appOrigin,
  runBackgroundTasks = true,
  categoryOverrides,
  sharedPromptOverrides,
  fanout,
  persistence,
  signal: callerSignal,
}: RunPlaygroundGenerationInput): Promise<RunPlaygroundGenerationResult> {
  const log = createLogger('generation', { sessionId })
  const abortScope = createGenerationAbortScope(callerSignal)
  const preparationAbortController = new AbortController()
  const preparationSignal = AbortSignal.any([
    abortScope.signal,
    preparationAbortController.signal,
  ])
  const systemPrompt = resolveSystemPrompt(
    promptStyle ?? DEFAULT_PROMPT_STYLE,
    customSystemPrompt,
  )

  // Design reference colors ride in the request context as a HARD
  // constraint — a soft mention loses to the sitegen palette rules.
  const colorBlock = colorConstraint
    ? `MANDATORY COLOR CONTRACT — The user provided a design reference. You MUST use these exact colors as the primary palette:\n${colorConstraint}`
    : ''

  let generationFailed = false
  let sitegenStarted = false
  const preparationState: {
    settled: Awaited<ReturnType<typeof prepareSiteGeneration>> | null
  } = { settled: null }
  try {
    if (abortScope.signal.aborted) {
      throw new Error('Generation cancelled')
    }

    const t0 = Date.now()
    const monotonicT0 = performance.now()
    // Subpage planner (oss-120b, ~0.5-0.9s) starts now, concurrently with
    // preflight (~0.5-1.5s), so its pages usually reach the homepage nav
    // contract without adding latency. Usage is attributed below.
    const plannerUsage: Parameters<UsageReporter>[] = []
    let plannerUsageSink: UsageReporter = (usage, modelId) =>
      plannerUsage.push([usage, modelId])
    const settledLlmPlan: { pages: string[] | null } = { pages: null }
    const llmPlannerPromise = runBackgroundTasks
      ? planSubpagesWithLlm(prompt, callerSignal, (usage, modelId) =>
          plannerUsageSink(usage, modelId),
        ).then((pages) => (settledLlmPlan.pages = pages))
      : Promise.resolve<string[]>([])
    const prepareSiteGenerationPromise = prepareSiteGeneration(
      prompt,
      preparationSignal,
      fanout,
    ).then((prepared) => {
      preparationState.settled = prepared
      if (prepared.ok && prepared.decision.usage) {
        log.info('generation_preparation_usage', {
          unit: 'tokens',
          input: prepared.decision.usage.input_tokens ?? 0,
          output: prepared.decision.usage.output_tokens ?? 0,
        })
        if (generationFailed && !sitegenStarted)
          log.info('generation_preparation_unused_usage', {
            unit: 'tokens',
            input: prepared.decision.usage.input_tokens ?? 0,
            output: prepared.decision.usage.output_tokens ?? 0,
          })
      }
      return prepared
    })

    // Derive a photo search query from the prompt — extracts the subject
    // noun rather than blindly taking the first 4 words.
    const siteKind = classifyBrief(prompt)
    const shouldPlanWebsite =
      systemPrompt.includes('CINEMATIC SCROLL STORYTELLING') ||
      requestsPinnedProductStory(prompt)
    const websitePlanPromise = shouldPlanWebsite
      ? planWebsiteWithLlm(prompt, callerSignal)
      : null
    const brandProfilePromise = resolveBrandProfile(prompt)
    // The brief anchor (subject, place, country, currency, photo query) is
    // resolved before stock search so the photos are of THIS business — a
    // raw-prompt query fetched Thamel street/souvenir photos for a tea and
    // momo shop, and the model then wrote a souvenir store to match them.
    const briefAnchorUsage = newUsage('brief-anchor')
    const briefAnchorPromise = resolveBriefAnchor(prompt, {
      signal: abortScope.signal,
      onUsage: (u, modelId) => {
        briefAnchorUsage.model = modelId
        addUsage(briefAnchorUsage, u)
      },
    })
    const websitePlan = websitePlanPromise ? await websitePlanPromise : null
    const isPinnedStory =
      websitePlan?.visualNarrative === 'pinned_product_story'
    if (isPinnedStory) abortScope.extend(PINNED_STORY_TIMEOUT_MS)
    const briefAnchor = await briefAnchorPromise
    const outputLocale = resolveOutputLocale(preferredLanguage, briefAnchor)
    const photoQuery = isPinnedStory
      ? deriveAtmosphericPhotoQuery(prompt, websitePlan.supportingPhotoQuery)
      : // the anchor's query is already a cleaned setting phrase: decorating it
        // dropped "traditional" and appended "professional", and a Kyoto tea
        // house searched "wooden machiya interior professional" — carpenter
        // workshops and camera gear (breadth run 101)
        // an anchor with an empty query found nothing to photograph (a display
        // with its offerings stripped): no stock, never the product-naming
        // raw-prompt query
        briefAnchor
        ? briefAnchor.photoQuery
        : await resolveContextAwarePhotoQuery(
            prompt,
            siteKind,
            preferredLanguage,
            abortScope.signal,
          )
    // Stock media is always fetched (the category is decided inside sitegen);
    // generateSite drops the photo list for data tools, which otherwise used
    // the photos as thumbnails. Commerce/content/local get kind-specific
    // photo queries.
    const [photos, videos, brandProfile] = await Promise.all([
      photoQuery
        ? fetchPexelsPhotos(photoQuery, prompt, abortScope.signal)
        : Promise.resolve([]),
      photoQuery &&
      (isPinnedStory
        ? requestsPinnedStoryStockVideo(prompt)
        : requestsVideoMedia(prompt))
        ? fetchPexelsVideos(photoQuery)
        : Promise.resolve([]),
      brandProfilePromise,
    ])
    const preflightMs = Math.round(performance.now() - monotonicT0)
    // Publish the planned imagery immediately — the intro loader is still on
    // screen and can fade the real photos into its frame/chips instead of
    // showing empty placeholders until the homepage HTML lands.
    if (persistence.publishIntroImages && photos.length > 0) {
      void persistence
        .publishIntroImages({
          imageUrls: photos.map((photo) => photo.url),
        })
        .catch((error: unknown) =>
          log.warn('intro_images_publish_failed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        )
    }
    const committedUnsplashAssets = new Set<string>()
    const trackCommittedMedia = async (source: string): Promise<void> => {
      const authoredSource = source.replace(/<meta\b[^>]*>/gi, '')
      await Promise.all(
        photos.map(async (photo) => {
          if (
            photo.provider !== 'unsplash' ||
            !photo.downloadLocation ||
            !photo.providerAssetId ||
            committedUnsplashAssets.has(photo.providerAssetId) ||
            !(
              authoredSource.includes(photo.url) ||
              authoredSource.includes(photo.url.replace(/&/g, '&amp;'))
            )
          )
            return
          committedUnsplashAssets.add(photo.providerAssetId)
          const response = await fetch(photo.downloadLocation, {
            headers: {
              Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY?.trim() ?? ''}`,
            },
            signal: AbortSignal.timeout(2_000),
          }).catch(() => null)
          if (!response?.ok)
            log.warn('unsplash_download_tracking_failed', {
              assetId: photo.providerAssetId,
            })
        }),
      )
    }
    const mediaBlock = isPinnedStory
      ? `${photos.length > 0 || videos.length > 0 ? buildMediaBlock(photos, videos) : NO_MEDIA_BLOCK}\nThese stock images are atmospheric supporting material only. Never use one as the named product, persistent hero object, logo, or package. Build an original CSS/SVG hero object bearing the requested brand unless the user supplied its actual product image. Skip imagery with visible competing text or packaging.${videos.length === 0 ? ' No verified video is available: do not render any <video> element or invent a video URL.' : ''}`
      : photos.length > 0 || videos.length > 0
        ? buildMediaBlock(photos, videos)
        : NO_MEDIA_BLOCK
    const brandBlock = buildBrandBlock(brandProfile)

    // Request-local reinforcement: the kind contract anchors the brief to
    // its category's working anatomy, and the language block makes the
    // model write the whole site in the user's language with a script-
    // appropriate font. Both ride in the user message, not the system
    // prompt, so they cost nothing on briefs that don't need them.
    const langCode = preferredLanguage?.trim().toLowerCase() ?? ''
    // Subject, place, currency and output language/script, pinned from the
    // brief anchor + language catalog + CLDR (locale-contract.ts). Replaces
    // the bare `preferred language is "hi"` line.
    const languageBlock = buildBriefContract(briefAnchor, outputLocale)
    const storyBlock =
      websitePlan?.visualNarrative === 'pinned_product_story'
        ? 'VISUAL NARRATIVE PLAN: pinned_product_story. This homepage MUST contain one coherent scroll-scrubbed scene: one persistent hero inside one pinned stage, 6–9 declarative chapters (data-chapters runtime owns the pin and crossfades — write no scroll driver), a reversible timeline, and a readable reduced-motion mode. Show the protagonist in the first viewport with a styled CTA. Do not substitute separate feature sections. A stock photo with another brand label cannot represent the requested product; the protagonist must be an honestly labelled original CSS/SVG product illustration unless its actual photograph was supplied.'
        : ''
    const contractBlock = [
      buildKindContract(siteKind),
      languageBlock,
      storyBlock,
    ]
      .filter(Boolean)
      .join('\n\n')

    // Derive the subpage plan BEFORE homepage generation so the model knows
    // to use real page routes (/about, /contact) instead of anchor links.
    // The regex plan is fast and synchronous — the homepage uses it for nav
    // links. An LLM planner (oss-120b) runs in parallel with homepage
    // generation to refine the page list; the final subpage set is the union
    // of both, so every nav link always has a corresponding subpage.
    const regexSubpagePlan = planSubpages(prompt)
    // Planner + subpages run on a DIFFERENT model and were previously reported
    // nowhere, so a generation's cost covered the homepage alone — typically a
    // minority of the real spend. Accumulated here and reconciled at settle.
    const subpageUsage = newUsage(SUBPAGE_USAGE_MODEL)
    const reportSubpageUsage: UsageReporter = (u, modelId) => {
      addUsage(subpageUsage, {
        prompt_tokens: u.promptTokens,
        completion_tokens: u.completionTokens,
        cost: u.cost,
        prompt_tokens_details: {
          cached_tokens: u.promptTokensDetails?.cachedTokens,
        },
        completion_tokens_details: {
          reasoning_tokens: u.completionTokensDetails?.reasoningTokens,
        },
      })
      subpageUsage.model = modelId || subpageUsage.model
    }
    // Reconcile the stored cost once subpages (and any heal round) finish.
    // completeGeneration fires while they are still in flight, so without this
    // the persisted figure is the homepage-stage cost only.
    const reconcileSettledCost = async (): Promise<void> => {
      if (!persistence.finalizeCost) return
      const sub = usageTotal(subpageUsage)
      if (sub <= 0) return
      const home =
        sitegenResult.usage.providerCost ?? sitegenResult.usage.estimatedCost
      if (home === undefined) return
      const settled = +(home + sub).toFixed(8)
      if (settled <= home) return
      try {
        await persistence.finalizeCost({
          sessionId,
          settledCost: settled,
          model: sitegenResult.usage.model,
          provider: sitegenResult.usage.model,
          inputTokens:
            sitegenResult.usage.inputTokens + subpageUsage.promptTokens,
          outputTokens:
            sitegenResult.usage.outputTokens + subpageUsage.outputTokens,
          ...(subpageUsage.cachedTokens > 0
            ? { cachedInputTokens: subpageUsage.cachedTokens }
            : {}),
          usageSource:
            sitegenResult.usage.providerCost !== undefined
              ? 'provider'
              : 'estimated',
        })
      } catch (err) {
        log.warn('generation_cost_reconcile_failed', {
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
    for (const [usage, modelId] of plannerUsage)
      reportSubpageUsage(usage, modelId)
    plannerUsageSink = reportSubpageUsage
    // Homepage nav contract = regex plan ∪ LLM plan when the planner has
    // already settled (never waited on). Previously only the English-only
    // regex plan reached the homepage, so Hindi/Nepali and most briefs got
    // planner subpages that no homepage link reached.
    const subpagePlan =
      settledLlmPlan.pages !== null && !explicitSectionNavigation(prompt)
        ? unionPagePlans(regexSubpagePlan, settledLlmPlan.pages, [])
        : regexSubpagePlan

    log.info('generation_started', {
      photoCount: photos.length,
      videoCount: videos.length,
      brand: brandProfile?.brand ?? null,
      model: selectSitegenModel(outputLocale) ?? MODEL,
      language: outputLocale.languageCode,
      currency: outputLocale.currencyCode,
      briefAnchored: briefAnchor !== null,
      candidateCount: CANDIDATE_COUNT,
      siteKind,
      subpagePlan,
      visualNarrative: websitePlan?.visualNarrative ?? 'none',
    })

    // sitegen engine — single-pass decide→generate→repair→heal pipeline
    // replaces the candidate fan-out. The generated HTML flows through the
    // same downstream contract (media enforcement, head repair, persistence).
    // sitegen owns the system prompt (rubric + jev-picked contracts). The
    // request context carries per-brief data only — the legacy composed
    // prompt mandated a hand-rolled scroll driver that contradicted the SG
    // runtime contract and produced broken scenes under Mercury.
    const sitegenContext =
      [
        mediaBlock,
        brandBlock,
        contractBlock,
        colorBlock,
        promptStyle === 'custom' && customSystemPrompt?.trim()
          ? `USER CUSTOM SYSTEM PROMPT:\n${customSystemPrompt.trim()}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n') +
      (subpagePlan.length > 0
        ? `\n\nThis site has multiple pages. The navigation bar MUST link to these real page routes (not anchor links):\n${subpagePlan.map((p) => `  - ${p}`).join('\n')}\nUse href="${subpagePlan[0]}", href="${subpagePlan[1] ?? ''}" etc. — NOT href="#about" or href="#contact". Each link is a separate page that already exists.`
        : '')
    sitegenStarted = true
    const sitegenResult = await Promise.race([
      generateSite(prompt, {
        context: sitegenContext,
        preparation: prepareSiteGenerationPromise,
        categoryOverrides,
        sharedPromptOverrides,
        fanout,
        // the race below only stops WAITING on a timeout/cancel; the signal
        // stops the Mercury calls themselves (orphans kept burning tokens)
        signal: abortScope.signal,
        // non-Latin scripts go to a model that spells them correctly
        model: selectSitegenModel(outputLocale),
        // brand surfaces get the cinematic writer (sitegen/cinematic.ts);
        // SITEGEN_CINEMATIC=0 is the kill switch (rollback without a deploy)
        cinematic: process.env.SITEGEN_CINEMATIC !== '0',
        copyCheck: (page) => {
          const issues = inspectCopy(
            page,
            outputLocale,
            briefAnchor?.placeAsWritten,
          )
          return {
            notes: regenerationNotes(issues, outputLocale),
            weight: issueWeight(issues, outputLocale),
          }
        },
      }),
      new Promise<never>((_, reject) =>
        abortScope.signal.addEventListener(
          'abort',
          () => reject(new Error('Generation cancelled')),
          { once: true },
        ),
      ),
    ])
    // The brief-anchor call is part of the homepage's spend.
    const briefAnchorCost = usageTotal(briefAnchorUsage)
    if (briefAnchorCost > 0) {
      if (sitegenResult.usage.providerCost !== undefined)
        sitegenResult.usage.providerCost += briefAnchorCost
      else
        sitegenResult.usage.estimatedCost =
          (sitegenResult.usage.estimatedCost ?? 0) + briefAnchorCost
    }
    let html = sitegenResult.html
    const usage: OpenRouterUsage = {
      model: sitegenResult.usage.model,
      inputTokens: sitegenResult.usage.inputTokens,
      outputTokens: sitegenResult.usage.outputTokens,
      totalTokens:
        sitegenResult.usage.inputTokens + sitegenResult.usage.outputTokens,
      ...(sitegenResult.usage.providerCost !== undefined
        ? { providerCost: sitegenResult.usage.providerCost }
        : {}),
      ...(sitegenResult.usage.estimatedCost !== undefined
        ? { estimatedCost: sitegenResult.usage.estimatedCost }
        : {}),
    }
    const best = {
      html,
      usage,
      craft: scoreCandidate(html, siteKind),
    }

    // Restore dropped quote/`<` characters while the HTML is still raw — the
    // first parse below would escape a stray `span>` into visible text.
    html = repairDroppedMarkupCharacters(html).html

    // Commit only retrieved stock assets; never substitute unrelated media.
    html = enforceVerifiedMediaUrls(html, {
      photos,
      videos,
      authorizedImages: brandProfile?.logo ? [brandProfile.logo] : [],
    })

    // Script safety net before anything else: the sitegen parse gate ships
    // whatever it holds after two failed regens — neutralize unparseable
    // inline scripts so the page renders static instead of a black void.
    const scriptRepaired = repairBrokenScripts(html)
    html = scriptRepaired.html

    // Brand identity: the model sometimes renames a briefed brand (Fieldwork
    // → "FOUR" twice in bench) despite the prompt clause — restore the
    // briefed name in wordmark + title when the page never mentions it.
    const brandRepaired = repairBrandName(html, brandProfile?.brand)
    html = brandRepaired.html

    // Prices in a foreign currency ("$" on a Kathmandu shop) are rewritten to
    // the brief's currency in text and script strings — deterministic, no
    // re-serialization of the document.
    const currencyRepaired = repairCurrency(html, outputLocale)
    html = currencyRepaired.html

    // Deterministic head repair runs LAST so nothing that mutates the HTML
    // (media stripping/rewriting above) can ship an unrepaired document.
    const repaired = repairDocumentHead(html, {
      lang: langCode || 'en',
      // the photo query names a setting, not the business (brief-anchor.ts)
      titleFallback: briefAnchor?.subject ?? photoQuery,
    })
    // Interactive completeness repair: fix broken nav links and unwired
    // primary buttons with a deterministic script shim. Runs after head
    // repair so the shim is injected into a well-formed document.
    const interactiveRepaired = repairInteractiveCompleteness(repaired.html, {
      subpagePlan,
    })
    const pinnedRepaired = repairPinnedStory(interactiveRepaired.html, {
      atmosphericImageUrls: isPinnedStory
        ? photos.map((photo) => photo.url)
        : undefined,
    })
    const enhancedHero = isPinnedStory
      ? enhancePinnedBottleHero(
          pinnedRepaired.html,
          prompt,
          brandProfile?.brand ??
            extractGeneratedProjectName(html, prompt)
              .split(/[–—|:-]/)[0]
              ?.trim() ??
            '',
        )
      : { html: pinnedRepaired.html, enhanced: false }
    // Hero media + contrast repairs: fill text-only heroes with verified
    // inventory media (repairHeroMedia skips app surfaces and pinned stories
    // internally) and fix clear-cut light-on-light / unscrimmed photo text.
    // Both run before the final media enforcement so injected URLs are
    // re-verified against the retrieved inventory.
    // Data tools stay photo-free (sitegen withholds the photo list): a JS-rendered
    // dashboard's text header passed the hero heuristics and got a stock backdrop (run 9).
    const heroMediaRepaired = repairHeroMedia(
      enhancedHero.html,
      sitegenResult.meta.category === 'app'
        ? []
        : photos.map((photo) => photo.url),
    )
    // One stock photo pinned to several cards/sections reads as filler —
    // later uses take unused verified photos from the same inventory.
    const photoReuseRepaired = repairPhotoReuse(heroMediaRepaired.html, photos)
    const contrastRepaired = repairTextContrast(photoReuseRepaired.html)
    // The narrow-viewport layer belongs in the artifact, not in the renderer.
    // Injected at render it gave the hosted preview a responsive page while
    // export, GitHub push and Lakebed deploy shipped the raw source — the
    // preview/export divergence the product spec forbids.
    // Logo slots are sitegen's concern (polish injects data-logo) — the
    // shared ensureLogoSlotInSource added a SECOND logo on top.
    const imageFallback = injectImageFallbackRuntime(
      enforceVerifiedMediaUrls(
        injectNarrowViewportRuntime(contrastRepaired.html),
        {
          photos,
          videos,
          authorizedImages: brandProfile?.logo ? [brandProfile.logo] : [],
        },
      ),
    )
    html = imageFallback.html

    // The homepage decides the site's page set: exactly the generated-route
    // destinations its own links reach (shared nav first), capped. Pages it
    // does not link are never generated, so none can be unreachable; its
    // links are compiled to those canonical routes BEFORE the homepage is
    // first persisted, so the user never sees a link to a page that will
    // not exist. Without background subpages there are no other pages.
    const subpagesEnabled =
      runBackgroundTasks && Boolean(persistence.persistSubpage)
    const siteRoutes = subpagesEnabled
      ? planSiteRoutes(html, subpagePlan, MAX_PAGES)
      : []
    const homeNavigation = compileSiteNavigation(html, {
      routes: siteRoutes,
      currentRoute: '/',
    })
    html = homeNavigation.html
    log.info('site_navigation_planned', {
      siteRoutes,
      homepagePlan: subpagePlan,
      rewritten: homeNavigation.rewritten,
      pruned: homeNavigation.pruned,
    })

    log.info('candidate_selected', {
      candidatesGenerated: 1,
      selectedScore: best.craft.score,
      selectedChecks: best.craft.checks,
      repairsApplied: [
        ...(scriptRepaired.removed > 0
          ? [`broken_scripts_neutralized:${scriptRepaired.removed}`]
          : []),
        ...(brandRepaired.renamed ? ['brand_name_restored'] : []),
        ...(currencyRepaired.replaced > 0
          ? [`currency_markers_rewritten:${currencyRepaired.replaced}`]
          : []),
        ...repaired.repairs,
        ...interactiveRepaired.repairs,
        ...pinnedRepaired.repairs,
        ...(enhancedHero.enhanced ? ['enhanced_pinned_bottle_hero'] : []),
        ...(heroMediaRepaired.injected ? ['hero_media_injected'] : []),
        ...contrastRepaired.fixes.map((fix) => `contrast:${fix}`),
        ...(imageFallback.injected ? ['image_fallback_runtime'] : []),
      ],
      siteKind,
      htmlLength: html.length,
    })

    const elapsed = Date.now() - t0
    const generationElapsedMs = Math.round(performance.now() - monotonicT0)
    log.info('generation_completed', {
      elapsedMs: elapsed,
      generationMs: sitegenResult.timings.generationMs,
      decisionMs: sitegenResult.timings.decisionMs,
      decisionWaitMs: sitegenResult.timings.decisionWaitMs,
      repairMs: sitegenResult.timings.repairMs,
      postprocessMs: sitegenResult.timings.postprocessMs,
      preflightMs,
      generationElapsedMs,
      regenerations: sitegenResult.timings.regenerations,
      seamRepairAttempts: sitegenResult.timings.seamRepairAttempts,
      htmlLength: html.length,
      tokens: usage?.totalTokens,
    })

    // Persist the declarative backend contract beside the rendered document.
    // Exports can then generate Convex files without rerunning generation.
    const siteSpecJson = buildGeneratedSiteSpecJson(html, prompt)

    // ── Persist homepage IMMEDIATELY ────────────────────────────────────
    // The homepage is the user's first viewport. Do NOT wait for subpages
    // to call completeGeneration — that held the preview hostage for 5-8s
    // while subpage LLM calls ran serially after the homepage was already
    // ready. Subpages are now fire-and-forget: they persist via
    // persistSubpage as they complete, and the Dashboard picks them up on
    // the next Convex subscription tick.
    const persistenceStartedAt = performance.now()
    const persisted = await persistence.completeGeneration({
      sessionId,
      anonymousOwnerSecret,
      siteSpecJson,
      source: html,
      pendingSiteRoutes: siteRoutes,
      compositionSpecJson: JSON.stringify({
        sffTimings: {
          generation: elapsed,
          ...sitegenResult.timings,
          preflightMs,
          model: sitegenResult.usage.model,
          candidates: CANDIDATE_COUNT,
          selectedScore: best.craft.score,
        },
        siteKind,
        locale: {
          language: outputLocale.languageCode,
          intlLocale: outputLocale.intlLocale,
          currency: outputLocale.currencyCode,
        },
        briefAnchor,
        copyFidelity: inspectCopy(
          html,
          outputLocale,
          briefAnchor?.placeAsWritten,
        ),
        // sitegen's LLM-picked rubric category (CATEGORIES key or 'other')
        sitegenCategory: String(sitegenResult.meta.category || 'other'),
        visualNarrative: websitePlan?.visualNarrative ?? 'none',
        repairsApplied: repaired.repairs,
        media: {
          photoCount: photos.length,
          videoCount: videos.length,
        },
        brand: brandProfile
          ? {
              brand: brandProfile.brand,
              domain: brandProfile.domain,
              logo: brandProfile.logo,
            }
          : null,
      }),
      tasks: [
        {
          // Must match `toTaskKey` in convex/lib/session/
          // session_serialization_helpers.ts, which maps `home.generated` to the
          // `homepage` task. `home.generate` matched nothing, so the homepage
          // task stayed `running` forever on every session (#310).
          id: 'home.generated',
          label: 'Generate homepage',
          status: 'DONE',
        },
      ],
      ...(usage
        ? {
            usage: {
              model: usage.model,
              inputTokens: usage.inputTokens,
              outputTokens: usage.outputTokens,
              totalTokens: usage.totalTokens,
              ...(usage.providerCost !== undefined
                ? { providerCost: usage.providerCost }
                : {}),
              ...(usage.estimatedCost !== undefined
                ? { estimatedCost: usage.estimatedCost }
                : {}),
            },
          }
        : {}),
      ...(usage?.providerCost !== undefined
        ? { cost: usage.providerCost }
        : usage?.estimatedCost !== undefined
          ? { cost: usage.estimatedCost }
          : {}),
    })
    log.info('generation_persisted', {
      persistenceMs: Math.round(performance.now() - persistenceStartedAt),
      elapsedThroughPersistenceMs: Math.round(performance.now() - monotonicT0),
    })

    await trackCommittedMedia(html)

    // ── Heal: browser verification + repair, fire-and-forget ────────────
    // Runs after the homepage is persisted — loads the real preview-raw URL
    // (the artifact users see, same as the video-capture cron) and repairs
    // round by round. Each repaired revision re-persists through
    // completeGeneration, bumping previewVersion so the next round's reload
    // observes the fix. Failures never fail the run — homepage is delivered.
    if (runBackgroundTasks) {
      void healSite(html, {
        onUsage: (u) => addUsage(subpageUsage, u),
        pageUrl: `${appOrigin ?? process.env.APP_BASE_URL ?? 'http://localhost:3000'}/api/sessions/${sessionId}/preview-raw`,
        persist: async (healedHtml) => {
          const source = injectImageFallbackRuntime(
            enforceVerifiedMediaUrls(healedHtml, {
              photos,
              videos,
              authorizedImages: brandProfile?.logo ? [brandProfile.logo] : [],
            }),
          ).html
          await persistence.patchHealSource?.(source)
          if (persistence.patchHealSource) await trackCommittedMedia(source)
          // each heal round is a paid LLM call; settle it as it lands
          await reconcileSettledCost()
        },
        scrollyReq:
          /\bsticky\b|\bpins?\b|\bpinned\b|scroll.{0,20}(driv|transform|scrub|story|journey)|scrolly/i.test(
            prompt,
          ),
        meta: sitegenResult.meta,
      }).catch((error) =>
        log.warn('heal_failed', {
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }

    // ── Subpages: fire-and-forget (background) ──────────────────────────
    // Generate subpages in the background after the homepage is already
    // persisted and visible to the user. Each subpage persists individually
    // via persistSubpage as it completes. A subpage failure never fails
    // the run — the homepage is already delivered.
    //
    // The subpage list is `siteRoutes`: the routes the persisted homepage
    // links (planSiteRoutes, before persist). It used to be a union of the
    // homepage's links, the regex plan and a late LLM plan, so planned pages
    // the homepage never linked were generated unreachable. Every subpage is
    // compiled against the pages that actually persisted
    // (compileSiteNavigation), and so is the homepage once they settle.
    //
    // Uses a SEPARATE abort scope so the main function's `finally` (which
    // disposes abortScope) does NOT cancel the background subpage calls.
    // The subpage scope only aborts on caller cancellation or its own
    // timeout — not when the homepage runner returns. A timeout still
    // recompiles the homepage against the pages that made it.
    if (subpagesEnabled && persistence.persistSubpage) {
      const persistSubpage = persistence.persistSubpage
      const subpageAbort = createGenerationAbortScope(callerSignal)
      void (async () => {
        try {
          // Awaited for cost accounting only — the page set was fixed by the
          // homepage's own links (siteRoutes) before it was persisted.
          const llmPages = await llmPlannerPromise
          log.info('subpage_plan_resolved', {
            siteRoutes,
            homepagePlan: subpagePlan,
            llmPages,
          })

          const subpages =
            siteRoutes.length === 0
              ? []
              : await generateSubpagesInParallel({
                  homepageSource: html,
                  mediaContext: mediaBlock,
                  pages: siteRoutes,
                  prompt,
                  signal: subpageAbort.signal,
                  sessionId,
                  onUsage: reportSubpageUsage,
                })
          if (subpages.length > 0) {
            log.info('subpages_generated', {
              count: subpages.length,
              paths: subpages.map((p) => p.path),
            })
          }
          // Each subpage is compiled against the pages that generated and
          // persisted; settleSiteNavigation below then recompiles every
          // stored page against what actually persisted.
          const homeFragmentIds = collectFragmentIds(html)
          const generatedRoutes = ['/', ...subpages.map((page) => page.path)]
          await Promise.all(
            subpages.map(async (page) => {
              const compiled = compileSiteNavigation(
                injectImageFallbackRuntime(
                  enforceVerifiedMediaUrls(page.html, {
                    photos,
                    videos,
                    authorizedImages: brandProfile?.logo
                      ? [brandProfile.logo]
                      : [],
                  }),
                ).html,
                {
                  routes: generatedRoutes,
                  currentRoute: page.path,
                  homeFragmentIds,
                },
              )
              if (compiled.rewritten.length > 0 || compiled.pruned.length > 0)
                log.info('subpage_navigation_compiled', {
                  path: page.path,
                  rewritten: compiled.rewritten,
                  pruned: compiled.pruned,
                })
              try {
                await persistSubpage({
                  sessionId,
                  anonymousOwnerSecret,
                  // The site-model contract: editing resolves pages the
                  // same way (packages/ship-fast-engine/src/site-model.ts).
                  moduleKey: routeToModuleKey(page.path),
                  source: compiled.html,
                })
                await trackCommittedMedia(compiled.html)
              } catch (err: unknown) {
                log.warn('subpage_persist_failed', {
                  path: page.path,
                  error: err instanceof Error ? err.message : String(err),
                })
              }
            }),
          )
        } catch (subpageError) {
          log.warn('subpage_orchestration_failed', {
            error:
              subpageError instanceof Error
                ? subpageError.message
                : String(subpageError),
          })
        }
        // Always settle — after a timeout, partial failure or orchestration
        // error too — so no stored page keeps a link to a page that failed.
        try {
          const settled = await persistence.settleSiteNavigation?.()
          if (settled)
            log.info('site_navigation_settled', {
              siteRoutes,
              persistedRoutes: settled.routes,
              recompiled: settled.changed,
            })
        } catch (settleError) {
          log.warn('site_navigation_settle_failed', {
            error:
              settleError instanceof Error
                ? settleError.message
                : String(settleError),
          })
        } finally {
          subpageAbort.dispose()
          await reconcileSettledCost()
        }
      })()
    }

    return { status: 'completed', previewVersion: persisted.previewVersion }
  } catch (error) {
    generationFailed = true
    preparationAbortController.abort(error)
    const settledPreparation = preparationState.settled
    if (
      !sitegenStarted &&
      settledPreparation?.ok &&
      settledPreparation.decision.usage
    ) {
      log.info('generation_preparation_unused_usage', {
        unit: 'tokens',
        input: settledPreparation.decision.usage.input_tokens ?? 0,
        output: settledPreparation.decision.usage.output_tokens ?? 0,
      })
    }
    const message = error instanceof Error ? error.message : 'Generation failed'

    log.error('generation_failed', {
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: message,
    })

    await persistence
      .failGeneration({
        sessionId,
        anonymousOwnerSecret,
        message,
      })
      .catch((failErr: unknown) => {
        log.error('failure_persistence_failed', {
          error: failErr instanceof Error ? failErr.message : String(failErr),
        })
      })

    return { status: 'failed', message }
  } finally {
    preparationAbortController.abort()
    abortScope.dispose()
  }
}

// planSubpages, generateSubpagesInParallel, and PersistSubpageInput are
// imported from ./subpage-orchestration (re-exported above). The duplicated
// implementations that lived here were removed when the multipage
// orchestration was extracted into the shared module.
