import { createHash } from 'node:crypto'

import { api } from '../../../../convex/_generated/api'

import { getClientIp, hashClientIp } from '@/lib/client-ip'
import { checkRateLimit, promptLanguageHits } from '@/lib/rate-limit'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  isMixedEnglishIndicCode,
  isRomanizedIndicCode,
} from '@/config/languages'
import {
  constrainToPromptScript,
  dominantScript,
  languageScripts,
} from '../prompt-script'
import {
  findLanguageCatalogEntry,
  mergeLanguageCatalog,
  type LanguageCatalogEntry,
} from '../language-catalog'

export const PROMPT_LANGUAGE_CLASSIFIER_TIMEOUT_MS = 4_000
export const PROMPT_LANGUAGE_MAX_CHARS = 5_000

/** Jev probability above this → the prompt is treated as finished. */
export const PROMPT_COMPLETE_PROBABILITY = 0.7
/** Jev probability above this → the prompt is treated as intelligible. */
const PROMPT_COHERENT_PROBABILITY = 0.5
const RATE_LIMIT_MAX = 30
const RATE_LIMIT_WINDOW_MS = 60_000
const CACHE_TTL_MS = 5 * 60_000
const CACHE_MAX_ENTRIES = 500
const UNAVAILABLE_ERROR = {
  code: 'LANGUAGE_CLASSIFICATION_UNAVAILABLE',
  error: 'Language detection is temporarily unavailable.',
} as const

export type PromptCompletion = {
  confidence: number
}

export type PromptLanguageCandidate = {
  code: string
  probability: number
}

export type PromptLanguageClassification = {
  code: string
  name: string
  confidence: number
  /** The model's judgement that the text is an intelligible build request. */
  coherent: boolean
  completion: PromptCompletion
  /**
   * Every catalog language with its Jev-reported probability for this prompt,
   * sorted highest first. Lets callers show a short, prompt-relevant language
   * list instead of the full catalog. Empty when the SDK response carried no
   * distribution.
   */
  candidates: PromptLanguageCandidate[]
}

export type PromptLanguageModelInput = {
  prompt: string
  catalog: ReadonlyArray<LanguageCatalogEntry>
  /** Abort signal from the incoming request; aborts the Jev call on disconnect. */
  signal?: AbortSignal
}

type PromptLanguageResponseDependencies = {
  classify?: (
    input: PromptLanguageModelInput,
  ) => Promise<PromptLanguageClassification | null>
  loadCustomLanguages?: () => Promise<LanguageCatalogEntry[]>
  allowRequest?: (request: Request) => boolean
  cache?: PromptLanguageClassificationCache
}

type PromptLanguageClassificationCache = {
  get: (key: string) => PromptLanguageClassification | null | undefined
  set: (key: string, classification: PromptLanguageClassification) => unknown
}

type CachedClassification = {
  classification: PromptLanguageClassification
  expiresAt: number
}

const classificationCache = new Map<string, CachedClassification>()

const json = (body: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const LANGUAGE_QUESTION_INSTRUCTIONS = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese".
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in — including romanized or code-mixed variants such as Hinglish.
4. A romanized or code-mixed variant (Hinglish, "Hindi (Roman)", "Nepali (Roman)") needs that language's own grammar written in Latin letters — its verbs, postpositions or pronouns ("mere liye chai ki dukaan ki website banao"). An English sentence that only contains local names of places, dishes or products ("masala chai stall in lucknow", "momo shop in thamel") is English.
5. If the text is incoherent, is code/symbols, or has no catalog match, choose English.`

const COHERENT_QUESTION_INSTRUCTIONS = `Is this text an intelligible description of a website, page, or app someone could build?
Judge intelligibility, not length or polish — "dental clinic" is coherent; random characters, keyboard mashing, a single repeated word, or filler like "test test test" is not.`

const COMPLETE_QUESTION_INSTRUCTIONS = `Has the user finished writing this prompt?
Judge only whether more text is still coming — a prompt ending on a complete thought or an unambiguous request is near 1; a prompt that trails off, ends on a preposition, article, or conjunction, ends mid-word, or reads as a sentence still being typed is near 0. When in doubt, assume the user is still typing.`

const catalogForModel = (catalog: ReadonlyArray<LanguageCatalogEntry>) =>
  catalog.map(({ code, name, nativeName, keywords }) => ({
    code,
    name,
    nativeName,
    keywords,
  }))

const classificationCacheKey = (
  prompt: string,
  catalog: ReadonlyArray<LanguageCatalogEntry>,
): string =>
  createHash('sha256')
    .update(JSON.stringify({ prompt, catalog: catalogForModel(catalog) }))
    .digest('hex')

const getCachedClassification = (
  key: string,
): PromptLanguageClassification | null => {
  const cached = classificationCache.get(key)
  if (!cached) return null
  if (cached.expiresAt <= Date.now()) {
    classificationCache.delete(key)
    return null
  }
  return cached.classification
}

const cacheClassification = (
  key: string,
  classification: PromptLanguageClassification,
): void => {
  if (classificationCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = classificationCache.keys().next().value
    if (typeof oldestKey === 'string') classificationCache.delete(oldestKey)
  }
  classificationCache.set(key, {
    classification,
    expiresAt: Date.now() + CACHE_TTL_MS,
  })
}

const defaultClassificationCache: PromptLanguageClassificationCache = {
  get: getCachedClassification,
  set: cacheClassification,
}

export const classifyPromptLanguage = async ({
  prompt,
  catalog,
  signal,
}: PromptLanguageModelInput): Promise<PromptLanguageClassification | null> => {
  const normalizedPrompt = prompt.trim().slice(0, PROMPT_LANGUAGE_MAX_CHARS)
  if (!normalizedPrompt || catalog.length === 0) return null

  // One System One call answers the three independent semantic questions over
  // the same prompt state: output language (choice over the catalog, so the
  // model cannot invent a code), coherence, and completion. Jev owns the
  // judgment; thresholds and lifecycle stay in code.
  try {
    const { judge, choice, noul, pick, prob, conf, probs } =
      await import('@ship-fast/engine/sitegen/tsafe.ts')

    const criteria: Record<string, string> = {}
    for (const entry of catalog) {
      criteria[entry.code] =
        entry.nativeName && entry.nativeName !== entry.name
          ? `${entry.name} — ${entry.nativeName}`
          : entry.name
    }

    const { answers } = await judge(
      {
        language: choice(LANGUAGE_QUESTION_INSTRUCTIONS, criteria),
        coherent: noul(COHERENT_QUESTION_INSTRUCTIONS),
        complete: noul(COMPLETE_QUESTION_INSTRUCTIONS),
      },
      { prompt: normalizedPrompt },
      { signal, timeout: PROMPT_LANGUAGE_CLASSIFIER_TIMEOUT_MS },
    )

    const picked = findLanguageCatalogEntry(catalog, pick(answers.language))
    if (!picked) return null

    const rawCandidates = Object.entries(probs(answers.language))
      .map(([code, probability]) => ({
        code,
        probability: Number(probability),
      }))
      .filter((candidate) => Number.isFinite(candidate.probability))
      .sort((a, b) => b.probability - a.probability)

    // Script is evidence, not a judgment: a prompt written in Devanagari is
    // not asking for romanized Hindi, Hinglish or (by default) English. Jev
    // spreads probability over those variants anyway, which kept the true
    // language under the 0.75 resolution threshold and resolved Hindi and
    // Nepali prompts to English. Renormalize over the languages written in
    // the prompt's own script — unless the classifier confidently chose a
    // language in another script, which is the explicit-directive case
    // ("…अंग्रेज़ी में बनाओ").
    const rawConfidence = conf(answers.language)
    const explicitOtherScript =
      rawConfidence >= RESOLVED_LANGUAGE_CONFIDENCE &&
      !isRomanizedIndicCode(picked.code) &&
      !isMixedEnglishIndicCode(picked.code) &&
      !languageScripts(picked).includes(dominantScript(normalizedPrompt) ?? '')
    const constrained = explicitOtherScript
      ? null
      : constrainToPromptScript(normalizedPrompt, catalog, rawCandidates)
    const language =
      (constrained && findLanguageCatalogEntry(catalog, constrained.code)) ||
      picked
    const candidates = constrained?.candidates ?? rawCandidates

    return {
      code: language.code,
      name: language.name,
      confidence: constrained?.confidence ?? rawConfidence,
      coherent: prob(answers.coherent) >= PROMPT_COHERENT_PROBABILITY,
      completion: { confidence: prob(answers.complete) },
      candidates,
    }
  } catch {
    return null
  }
}

const loadCustomLanguages = async (): Promise<LanguageCatalogEntry[]> => {
  const client = createRuntimeConvexHttpClient(5_000)
  return await client.query(api.customLanguages.list, {})
}

/**
 * Confidence at or above this turns a Jev verdict into a resolved language.
 * Below it the prompt falls back to English rather than guessing.
 */
const RESOLVED_LANGUAGE_CONFIDENCE = 0.75

/**
 * Server-side language resolution for session create: the client sends
 * `preferredLanguage: null` when the user submitted before a classification
 * verdict landed (autofill+instant-submit, paste+Enter, speculative drafts).
 * `null` means "never resolved", never "the user picked English" — an
 * explicit pick always arrives as a concrete code and is never re-judged.
 *
 * The client's own `/api/prompt-language` calls share `classificationCache`,
 * so a verdict already fetched during typing is reused for free.
 */
export const resolvePromptLanguage = async (
  prompt: string,
): Promise<string> => {
  try {
    const catalog = mergeLanguageCatalog(await loadCustomLanguages())
    const cacheKey = classificationCacheKey(
      prompt.trim().slice(0, PROMPT_LANGUAGE_MAX_CHARS),
      catalog,
    )
    const classification =
      getCachedClassification(cacheKey) ??
      (await classifyPromptLanguage({ prompt, catalog }))
    if (!classification) return 'en'
    cacheClassification(cacheKey, classification)
    return classification.confidence >= RESOLVED_LANGUAGE_CONFIDENCE
      ? classification.code
      : 'en'
  } catch {
    return 'en'
  }
}

const allowRequest = (request: Request): boolean =>
  checkRateLimit(
    hashClientIp(getClientIp(request)),
    promptLanguageHits,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_MS,
  )

export const createPromptLanguageResponse = async (
  request: Request,
  dependencies: PromptLanguageResponseDependencies = {},
): Promise<Response> => {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json(
      { code: 'INVALID_JSON', error: 'Invalid JSON.' },
      { status: 400 },
    )
  }
  if (!isRecord(body) || typeof body.prompt !== 'string') {
    return json(
      { code: 'INVALID_PROMPT', error: 'Prompt must be a string.' },
      { status: 400 },
    )
  }

  const prompt = body.prompt.trim()
  if (!prompt) {
    return json(
      { code: 'EMPTY_PROMPT', error: 'Prompt is required.' },
      { status: 422 },
    )
  }
  if (prompt.length > PROMPT_LANGUAGE_MAX_CHARS) {
    return json(
      { code: 'PROMPT_TOO_LONG', error: 'Prompt is too long.' },
      { status: 413 },
    )
  }

  let catalog: LanguageCatalogEntry[]
  try {
    const load = dependencies.loadCustomLanguages ?? loadCustomLanguages
    catalog = mergeLanguageCatalog(await load())
  } catch {
    return json(UNAVAILABLE_ERROR, { status: 503 })
  }

  const cacheKey = classificationCacheKey(prompt, catalog)
  const cache =
    dependencies.cache ??
    (dependencies.classify ? null : defaultClassificationCache)
  const cached = cache?.get(cacheKey)
  if (cached) return json(cached)

  const requestAllowed = dependencies.allowRequest ?? allowRequest
  if (!requestAllowed(request)) {
    return json(
      { code: 'RATE_LIMITED', error: 'Too many language checks.' },
      { status: 429 },
    )
  }

  const classify = dependencies.classify ?? classifyPromptLanguage
  const classification = await classify({
    prompt,
    catalog,
    signal: request.signal,
  })
  if (!classification) return json(UNAVAILABLE_ERROR, { status: 503 })
  cache?.set(cacheKey, classification)

  return json(classification)
}
