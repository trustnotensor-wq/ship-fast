import { isTranslatableLocale, lookupKnownLanguage } from '@/config/languages'
import {
  enforceUserInputModeration,
  moderationErrorResponse,
} from '@/features/moderation/server/enforce-user-input-moderation'
import { CONTENT_MODERATION_UNAVAILABLE_MESSAGE } from '@/features/moderation/server/moderation-classifier'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'
import { checkRateLimit, translateHits } from '@/lib/rate-limit'
import { admitModelCall, modelSpendBlockedResponse } from '@/lib/spend-cap'
import {
  generationDisabledResponse,
  isGenerationEnabledHttp,
} from '@/lib/generation-enabled'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { shouldPreserveTranslationText } from '../native-script'
import {
  supportsSarvamLocale,
  translateWithSarvam,
  type SarvamConsumption,
  logSarvamConsumption,
} from './sarvam-translation'

type TranslationEntitlementCode =
  | 'ok'
  | 'auth_required'
  | 'not_found'
  | 'forbidden'
  | 'payment_required'

type TranslationEntitlementResult = {
  allowed: boolean
  code: TranslationEntitlementCode
  message?: string
}

type TranslationEntitlementClient = (input: {
  sessionId: string
  anonymousOwnerSecret?: string
  bearerToken: string | null
}) => Promise<TranslationEntitlementResult>

type TranslateModel = (
  system: string,
  user: string,
  signal: AbortSignal,
) => Promise<string>

type EnforceTranslationModeration = typeof enforceUserInputModeration

const MAX_TRANSLATION_TEXT_LENGTH = 1200
const MAX_TRANSLATION_BATCH_SIZE = 120
// The IP rate limit applies ONLY to requests that will actually dispatch a
// translation model call (i.e. cache misses). Fully-cached requests cost no
// AI spend and are served straight from the DB cache, so they are not
// throttled — browsing already-localized sites hits that path constantly. See
// `translateBatch` / `translateWithClaimCoordination` and the `costGate` in
// `createTranslateResponse`.
const TRANSLATE_RATE_LIMIT_MAX = 10
const TRANSLATE_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000
// A single model call for a full-page-sized batch (~100+ unique strings)
// measured ~12s in production — right at (and sometimes over) the request's
// abort timeout, causing the WHOLE batch to silently fail and fall back to
// untranslated text with no error surfaced. Splitting cache misses into
// smaller chunks and translating them in parallel keeps each call's latency
// well under the timeout regardless of total page size.
const MAX_MODEL_BATCH_SIZE = 30
const CACHE_CLAIM_POLL_MS = 25
const CACHE_CLAIM_WAIT_MS = 12_000

type TranslationCacheClient = {
  getBatch: (input: {
    locale: string
    texts: string[]
  }) => Promise<Array<string | null>>
  setBatch: (input: {
    locale: string
    entries: Array<{ text: string; translation: string }>
  }) => Promise<unknown>
  claimBatch?: (input: {
    locale: string
    texts: string[]
    owner: string
  }) => Promise<TranslationClaimResult[]>
  completeBatch?: (input: {
    locale: string
    owner: string
    entries: Array<{ text: string; translation: string }>
  }) => Promise<Array<string | null>>
  releaseBatch?: (input: {
    locale: string
    texts: string[]
    owner: string
  }) => Promise<unknown>
}

type TranslationClaimResult =
  | { state: 'cached'; translation: string }
  | { state: 'claimed' }
  | { state: 'pending' }

type CoordinatedTranslationCacheClient = TranslationCacheClient & {
  claimBatch: NonNullable<TranslationCacheClient['claimBatch']>
  completeBatch: NonNullable<TranslationCacheClient['completeBatch']>
  releaseBatch: NonNullable<TranslationCacheClient['releaseBatch']>
}

type TranslationCacheEntry = {
  text: string
  translation: string
}

/**
 * Runs immediately before a translation MODEL dispatch. Returns a `Response`
 * (429 / 503) to reject the request, or `null` to allow the model call. Only
 * requests that would actually spend LLM money hit this gate; requests served
 * entirely from the DB cache never call it.
 */
type TranslationCostGate = () => Response | null

/** Thrown by the cost gate; `createTranslateResponse` returns the carried response. */
class TranslationGatewayBlockedError extends Error {
  readonly response: Response

  constructor(response: Response) {
    super('Translation request blocked by the model cost gate.')
    this.name = 'TranslationGatewayBlockedError'
    this.response = response
  }
}

type TranslationRequestBody = {
  texts?: unknown
  locale?: unknown
  entries?: unknown
  sessionId?: unknown
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

function normalizeLocale(value: unknown): string {
  return String(typeof value === 'string' ? value : '')
    .trim()
    .toLowerCase()
    .slice(0, 24)
}

function stripCodeFence(value: string): string {
  return value
    .trim()
    .replace(/^```(?:text)?/i, '')
    .replace(/```$/i, '')
    .trim()
}

function localeBase(locale: string): string {
  return locale === 'hinglish'
    ? 'hi'
    : locale.replace(/-(latn|en)$/i, '').split(/[-_]/)[0] || locale
}

function localeStyle(locale: string): 'native' | 'romanized' | 'codemix' {
  if (locale === 'hinglish' || /-en$/i.test(locale)) return 'codemix'
  if (/-latn$/i.test(locale)) return 'romanized'
  return 'native'
}

function languageName(locale: string): string {
  const base = localeBase(locale)
  const known = lookupKnownLanguage(base)
  if (known?.name) return known.name.replace(/\s*\(Roman\)$/i, '')
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(base) ?? base
  } catch {
    return base
  }
}

function buildTranslationPrompt(texts: string[], locale: string) {
  const baseName = languageName(locale)
  const style = localeStyle(locale)
  const system =
    style === 'romanized'
      ? `You are a professional ${baseName} website copy translator. Translate each UI string into ${baseName}, but write it only with Latin/English letters. Do not use native-script characters. Preserve brand names, URLs, numbers, prices, placeholders, and product names exactly. Output only a JSON array of translated strings, same length and order as input.`
      : style === 'codemix'
        ? `You are a bilingual ${baseName}+English website copywriter. Rewrite each UI string as natural ${baseName}-English code-mixed website copy, written only with Latin/English letters. Keep common tech/business words in English when that sounds natural. Preserve brand names, URLs, numbers, prices, placeholders, and product names exactly. Output only a JSON array of translated strings, same length and order as input.`
        : `You are a native ${baseName} website copy translator. Translate each UI string into natural, polished ${baseName} for a real website, using the language's normal native script. Preserve brand names, URLs, numbers, prices, placeholders, and product names exactly. Output only a JSON array of translated strings, same length and order as input.`

  return {
    system,
    user: `Translate this JSON array of UI strings:\n${JSON.stringify(texts)}`,
  }
}

function parseTranslationArray(raw: string, fallbackTexts: string[]): string[] {
  const cleaned = stripCodeFence(raw)
  try {
    const parsed: unknown = JSON.parse(cleaned)
    if (Array.isArray(parsed)) {
      return fallbackTexts.map((fallback, index) => {
        const value = parsed[index]
        return typeof value === 'string' && value.trim()
          ? value.trim()
          : fallback
      })
    }
  } catch {
    return fallbackTexts
  }
  return fallbackTexts
}

const TRANSLATION_MODEL = 'openai/gpt-oss-20b'

const defaultTranslateModel: TranslateModel = async (system, user, signal) => {
  const [{ generateText }] = await Promise.all([import('@ship-fast/engine')])

  return await generateText(TRANSLATION_MODEL, system, user, signal, 2)
}

const extractTranslationTexts = (user: string): string[] | null => {
  const marker = 'Translate this JSON array of UI strings:\n'
  if (!user.startsWith(marker)) return null
  try {
    const parsed: unknown = JSON.parse(user.slice(marker.length))
    return Array.isArray(parsed) &&
      parsed.every((item) => typeof item === 'string')
      ? parsed
      : null
  } catch {
    return null
  }
}

const recordSarvamConsumption = async (
  consumption: SarvamConsumption,
  locale: string,
  sessionId?: Id<'sessions'>,
): Promise<void> => {
  logSarvamConsumption(consumption, locale)
  if (!sessionId) return

  try {
    const client = createRuntimeConvexHttpClient()
    await client.mutation(api.sessions.setSarvamConsumption, {
      sessionId,
      charsProcessed: consumption.charsProcessed,
      requestCount: consumption.requestCount,
      costInr: consumption.costInr,
      secret: process.env.SHARE_BONUS_MUTATION_SECRET,
    })
  } catch {
    // Best-effort - don't fail translation if storage fails.
  }
}

export const createLocaleTranslateModel = (
  locale: string,
  fallback: TranslateModel,
  sessionId?: Id<'sessions'>,
): TranslateModel => {
  if (!supportsSarvamLocale(locale)) return fallback

  return async (system, user, signal) => {
    const texts = extractTranslationTexts(user)
    if (!texts) return fallback(system, user, signal)
    let result: Awaited<ReturnType<typeof translateWithSarvam>>
    try {
      result = await translateWithSarvam(texts, locale, signal)
    } catch {
      return fallback(system, user, signal)
    }

    await recordSarvamConsumption(result.consumption, locale, sessionId)
    // Out of time: keep what Sarvam already translated (failed strings stay
    // in the source language) instead of failing the whole page with a 502.
    if (result.failedIndexes.length === 0 || signal.aborted) {
      return JSON.stringify(result.translations)
    }

    const failedTexts = result.failedIndexes.map((index) => texts[index])
    let fallbackRaw: string
    try {
      fallbackRaw = await fallback(
        system,
        `Translate this JSON array of UI strings:\n${JSON.stringify(failedTexts)}`,
        signal,
      )
    } catch {
      // The fallback model failing (or the deadline firing mid-call) must not
      // discard the strings Sarvam already translated.
      return JSON.stringify(result.translations)
    }
    const fallbackTranslations = parseTranslationArray(fallbackRaw, failedTexts)
    const translations = [...result.translations]
    result.failedIndexes.forEach((index, failedIndex) => {
      translations[index] = fallbackTranslations[failedIndex]
    })
    return JSON.stringify(translations)
  }
}

function createDefaultTranslationCacheClient(): TranslationCacheClient | null {
  try {
    const client = createRuntimeConvexHttpClient()
    return {
      getBatch: (input) => client.query(api.translationCache.getBatch, input),
      setBatch: (input) =>
        client.mutation(api.translationCache.setBatch, {
          ...input,
          secret: process.env.SHARE_BONUS_MUTATION_SECRET,
        }),
      claimBatch: (input) =>
        client.mutation(api.translationCache.claimBatch, input),
      // These two write the SHARED translation cache, so they are gated on
      // the server secret in Convex.
      completeBatch: (input) =>
        client.mutation(api.translationCache.completeBatch, {
          ...input,
          secret: process.env.SHARE_BONUS_MUTATION_SECRET,
        }),
      releaseBatch: (input) =>
        client.mutation(api.translationCache.releaseBatch, {
          ...input,
          secret: process.env.SHARE_BONUS_MUTATION_SECRET,
        }),
    }
  } catch {
    return null
  }
}

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

/**
 * Default entitlement client: calls the Convex `checkTranslationEntitlementQuery`
 * with the caller's Clerk token (setAuth) so ownership + Pro status are verified
 * server-side against signed auth identity — no forgeable client claim.
 */
function createDefaultTranslationEntitlementClient(): TranslationEntitlementClient {
  return async ({ sessionId, anonymousOwnerSecret, bearerToken }) => {
    const client = createRuntimeConvexHttpClient()
    if (bearerToken) client.setAuth?.(bearerToken)
    return await client.query(api.sessions.checkTranslationEntitlementQuery, {
      sessionId: sessionId as never,
      anonymousOwnerSecret,
    })
  }
}

type EntitlementGuardOutcome = {
  response: Response | null
  entitlement: TranslationEntitlementResult | null
}

/**
 * Pro + same-user guard for `/api/translate`. Mirrors the export API: requires
 * a Bearer token (when Clerk is enabled), a sessionId, and an owner secret or
 * matching signed-in userId. Returns a 401/403/402 response when the caller is
 * not allowed, or `{ response: null }` when the caller is entitled. Placed
 * AFTER the free locale-skip short-circuit so English / unsupported-locale
 * requests never hit the entitlement check or cost LLM money.
 */
async function checkTranslationRequestEntitlement(
  request: Request,
  body: TranslationRequestBody,
  entitlementClient: TranslationEntitlementClient,
): Promise<EntitlementGuardOutcome> {
  const bearerToken = getBearerToken(request)
  const sessionId =
    typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  // Owner secrets travel only in the canonical header. See
  // `src/shared/http/owner-secret.ts`.
  const anonymousOwnerSecret = readOwnerSecretHeader(request)

  if (!bearerToken) {
    return {
      response: json(
        { error: 'Authentication required', code: 'auth_required' },
        { status: 401 },
      ),
      entitlement: null,
    }
  }
  if (!sessionId) {
    return {
      response: json(
        { error: 'Session is required', code: 'auth_required' },
        { status: 401 },
      ),
      entitlement: null,
    }
  }

  let entitlement: TranslationEntitlementResult
  try {
    entitlement = await entitlementClient({
      sessionId,
      anonymousOwnerSecret,
      bearerToken,
    })
  } catch {
    // If the entitlement check itself fails (Convex unreachable, bad token),
    // fail closed — never spend LLM money on an unverified caller.
    return {
      response: json(
        { error: 'Could not verify entitlement', code: 'auth_required' },
        { status: 401 },
      ),
      entitlement: null,
    }
  }

  if (entitlement.allowed) {
    return { response: null, entitlement }
  }

  const statusByCode: Record<TranslationEntitlementCode, number> = {
    ok: 200,
    auth_required: 401,
    not_found: 404,
    forbidden: 403,
    payment_required: 402,
  }
  return {
    response: json(
      {
        error: entitlement.message ?? 'Translation not allowed',
        code: entitlement.code,
      },
      { status: statusByCode[entitlement.code] ?? 403 },
    ),
    entitlement,
  }
}

function normalizeTexts(body: { texts?: unknown }): string[] {
  if (Array.isArray(body.texts)) {
    return body.texts
      .slice(0, MAX_TRANSLATION_BATCH_SIZE)
      .map((value) =>
        typeof value === 'string'
          ? value.trim().slice(0, MAX_TRANSLATION_TEXT_LENGTH)
          : '',
      )
  }

  return []
}

function supportsClaimCoordination(
  cacheClient: TranslationCacheClient | null,
): cacheClient is CoordinatedTranslationCacheClient {
  return (
    typeof cacheClient?.claimBatch === 'function' &&
    typeof cacheClient.completeBatch === 'function' &&
    typeof cacheClient.releaseBatch === 'function'
  )
}

async function translateModelBatch({
  texts,
  locale,
  translateModel,
  signal,
}: {
  texts: string[]
  locale: string
  translateModel: TranslateModel
  signal: AbortSignal
}): Promise<string[]> {
  const chunks: string[][] = []
  for (let start = 0; start < texts.length; start += MAX_MODEL_BATCH_SIZE) {
    chunks.push(texts.slice(start, start + MAX_MODEL_BATCH_SIZE))
  }

  const chunkTranslations = await Promise.all(
    chunks.map(async (chunkTexts) => {
      const prompt = buildTranslationPrompt(chunkTexts, locale)
      const raw = await translateModel(prompt.system, prompt.user, signal)
      return parseTranslationArray(raw, chunkTexts)
    }),
  )
  return chunkTranslations.flat()
}

type UniqueTranslationEntry = {
  text: string
  indexes: number[]
}

async function translateWithClaimCoordination({
  entries,
  translations,
  locale,
  owner,
  initialClaims,
  translateModel,
  cacheClient,
  signal,
  costGate,
}: {
  entries: UniqueTranslationEntry[]
  translations: string[]
  locale: string
  owner: string
  initialClaims: TranslationClaimResult[]
  translateModel: TranslateModel
  cacheClient: CoordinatedTranslationCacheClient
  signal: AbortSignal
  costGate: TranslationCostGate
}): Promise<{ translations: string[]; modelCalled: boolean }> {
  const deadline = Date.now() + CACHE_CLAIM_WAIT_MS
  let unresolved = entries
  let claims = initialClaims
  let modelCalled = false

  // A model call is possible only when some unique string is not already
  // cached. Gate exactly once here — the loop below may translate in batches
  // across iterations, but this request is a single unit for rate limiting.
  if (initialClaims.some((claim) => claim?.state !== 'cached')) {
    const blocked = costGate()
    if (blocked) {
      // We claimed these strings above; release them so other requesters are
      // not blocked by a stale claim when this request is gate-rejected.
      await cacheClient
        .releaseBatch({
          locale,
          owner,
          texts: entries.map(({ text }) => text),
        })
        .catch(() => null)
      throw new TranslationGatewayBlockedError(blocked)
    }
  }

  while (unresolved.length > 0) {
    const claimed: UniqueTranslationEntry[] = []
    const pending: UniqueTranslationEntry[] = []

    unresolved.forEach((entry, index) => {
      const claim = claims[index]
      if (claim?.state === 'cached') {
        entry.indexes.forEach((translationIndex) => {
          translations[translationIndex] = claim.translation
        })
      } else if (claim?.state === 'claimed') {
        claimed.push(entry)
      } else {
        pending.push(entry)
      }
    })

    if (claimed.length > 0) {
      modelCalled = true
      const claimedTexts = claimed.map(({ text }) => text)
      try {
        const modelTranslations = await translateModelBatch({
          texts: claimedTexts,
          locale,
          translateModel,
          signal,
        })
        const completed = await cacheClient.completeBatch({
          locale,
          owner,
          entries: claimed.map(({ text }, index) => ({
            text,
            translation: modelTranslations[index] || text,
          })),
        })

        claimed.forEach((entry, index) => {
          const translation = completed[index]
          if (typeof translation !== 'string') {
            pending.push(entry)
            return
          }
          entry.indexes.forEach((translationIndex) => {
            translations[translationIndex] = translation
          })
        })
      } catch (error) {
        await cacheClient
          .releaseBatch({ locale, owner, texts: claimedTexts })
          .catch(() => null)
        throw error
      }
    }

    if (pending.length === 0) break
    if (signal.aborted || Date.now() >= deadline) {
      throw new Error('Timed out waiting for translation cache claim.')
    }

    await new Promise((resolve) => setTimeout(resolve, CACHE_CLAIM_POLL_MS))
    unresolved = pending
    claims = await cacheClient.claimBatch({
      locale,
      owner,
      texts: unresolved.map(({ text }) => text),
    })
  }

  return { translations, modelCalled }
}

function normalizeEntries(body: {
  entries?: unknown
}): TranslationCacheEntry[] {
  if (!Array.isArray(body.entries)) return []
  const entries: TranslationCacheEntry[] = []

  for (const entry of body.entries.slice(0, MAX_TRANSLATION_BATCH_SIZE)) {
    if (!isUnknownRecord(entry)) continue
    const text =
      typeof entry.text === 'string'
        ? entry.text.trim().slice(0, MAX_TRANSLATION_TEXT_LENGTH)
        : ''
    const translation =
      typeof entry.translation === 'string'
        ? entry.translation.trim().slice(0, MAX_TRANSLATION_TEXT_LENGTH)
        : ''
    if (text && translation) entries.push({ text, translation })
  }

  return entries
}

async function translateBatch({
  texts,
  locale,
  translateModel,
  cacheClient,
  signal,
  costGate,
}: {
  texts: string[]
  locale: string
  translateModel: TranslateModel
  cacheClient: TranslationCacheClient | null
  signal: AbortSignal
  costGate: TranslationCostGate
}) {
  const translations = [...texts]
  const uniqueEntriesByText = new Map<string, UniqueTranslationEntry>()

  texts.forEach((text, index) => {
    if (!text) return
    if (shouldPreserveTranslationText(text, locale)) {
      translations[index] = text
      return
    }
    const existing = uniqueEntriesByText.get(text)
    if (existing) {
      existing.indexes.push(index)
    } else {
      uniqueEntriesByText.set(text, { text, indexes: [index] })
    }
  })

  const uniqueEntries = [...uniqueEntriesByText.values()]
  if (uniqueEntries.length === 0) {
    return { translations, modelCalled: false }
  }

  if (supportsClaimCoordination(cacheClient)) {
    const owner = crypto.randomUUID()
    const initialClaims = await cacheClient
      .claimBatch({
        locale,
        owner,
        texts: uniqueEntries.map(({ text }) => text),
      })
      .catch(() => null)
    if (initialClaims) {
      return await translateWithClaimCoordination({
        entries: uniqueEntries,
        translations,
        locale,
        owner,
        initialClaims,
        translateModel,
        cacheClient,
        signal,
        costGate,
      })
    }
  }

  const cached = await cacheClient
    ?.getBatch({ locale, texts })
    .catch(() => null)
  const missing: Array<{ index: number; text: string }> = []

  texts.forEach((text, index) => {
    if (!text) return
    if (shouldPreserveTranslationText(text, locale)) {
      translations[index] = text
      return
    }
    const cachedTranslation = cached?.[index]
    if (typeof cachedTranslation === 'string') {
      translations[index] = cachedTranslation
    } else {
      missing.push({ index, text })
    }
  })

  if (missing.length === 0) {
    return { translations, modelCalled: false }
  }

  // Gate the model spend right before dispatch: this request has at least one
  // cache miss, so the model WILL be called and the request counts against the
  // per-IP rate limit and the global daily spend budget.
  const blocked = costGate()
  if (blocked) throw new TranslationGatewayBlockedError(blocked)

  const translatedMissing = await translateModelBatch({
    texts: missing.map(({ text }) => text),
    locale,
    translateModel,
    signal,
  })

  const cacheEntries: Array<{ text: string; translation: string }> = []
  missing.forEach((item, offset) => {
    const translation = translatedMissing[offset] || item.text
    translations[item.index] = translation
    if (translation && translation !== item.text) {
      cacheEntries.push({ text: item.text, translation })
    }
  })

  if (cacheEntries.length > 0) {
    await cacheClient
      ?.setBatch({ locale, entries: cacheEntries })
      .catch(() => null)
  }

  return { translations, modelCalled: true }
}

export async function createTranslateResponse(
  request: Request,
  translateModel: TranslateModel = defaultTranslateModel,
  cacheClient: TranslationCacheClient | null = createDefaultTranslationCacheClient(),
  entitlementClient: TranslationEntitlementClient = createDefaultTranslationEntitlementClient(),
  enforceModeration: EnforceTranslationModeration = enforceUserInputModeration,
): Promise<Response> {
  let body: TranslationRequestBody = {}

  try {
    const parsedBody: unknown = await request.json()
    if (isUnknownRecord(parsedBody)) body = parsedBody
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const texts = normalizeTexts(body)
  const locale = normalizeLocale(body.locale)
  const entries = normalizeEntries(body)
  const cacheableEntries = entries.filter(
    (entry) => !shouldPreserveTranslationText(entry.text, locale),
  )

  if (entries.length > 0) {
    if (!isTranslatableLocale(locale)) {
      return json({
        locale: locale || 'en',
        stored: 0,
        translated: false,
        skipped:
          locale === 'en' || locale === '' ? 'english' : 'unsupported-locale',
      })
    }

    // Pro + same-user guard (mirrors the export API). Free locale skips above
    // never reach here, so only real cache-write requests pay the check.
    const guard = await checkTranslationRequestEntitlement(
      request,
      body,
      entitlementClient,
    )
    if (guard.response !== null) return guard.response

    if (cacheableEntries.length > 0) {
      await cacheClient
        ?.setBatch({ locale, entries: cacheableEntries })
        .catch(() => null)
    }
    return json({
      locale,
      stored: cacheableEntries.length,
      translated: cacheableEntries.some(
        (entry) => entry.translation !== entry.text,
      ),
      cached: true,
    })
  }

  if (!texts.some(Boolean)) {
    return json({ error: 'Text is required.' }, { status: 422 })
  }

  if (!isTranslatableLocale(locale)) {
    const skipped =
      locale === 'en' || locale === '' ? 'english' : 'unsupported-locale'
    const response = {
      translations: texts,
      locale: locale || 'en',
      translated: false,
      skipped,
    }
    return json(response)
  }

  // Pro + same-user guard before the LLM model call — this is the real cost
  // gate. English / unsupported-locale skips above never reach here.
  const guard = await checkTranslationRequestEntitlement(
    request,
    body,
    entitlementClient,
  )
  if (guard.response !== null) return guard.response

  const rawSessionId =
    typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  const translationSessionId = rawSessionId
    ? (rawSessionId as Id<'sessions'>)
    : undefined

  try {
    const anonymousClientId = readOwnerSecretHeader(request)
    await enforceModeration({
      anonymousClientId,
      bearerToken: getBearerToken(request),
      fields: { translationSource: JSON.stringify(texts) },
      sessionId: translationSessionId,
      surface: 'translation_source',
    })
  } catch (error) {
    const response = moderationErrorResponse(error)
    if (response) return response
    return json(
      {
        code: 'CONTENT_MODERATION_UNAVAILABLE',
        error: CONTENT_MODERATION_UNAVAILABLE_MESSAGE,
      },
      { status: 503 },
    )
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12_000)

  // Gate the model spend — not the cache. A request that is fully served from
  // the DB cache (e.g. browsing an already-localized site) costs no LLM money
  // and must not be rate limited, so the per-IP rate limit and the global daily
  // spend budget are enforced here — immediately before dispatch — and only for
  // requests that will actually call a translation model.
  // The `generation.enabled` kill-switch: checked once per request here
  // rather than inside the per-item cost gate so a batch costs one flag read.
  if (!(await isGenerationEnabledHttp())) return generationDisabledResponse()

  const costGate: TranslationCostGate = () => {
    const ipHash = hashClientIp(getClientIp(request))
    if (
      !checkRateLimit(
        ipHash,
        translateHits,
        TRANSLATE_RATE_LIMIT_MAX,
        TRANSLATE_RATE_LIMIT_WINDOW_MS,
      )
    ) {
      return json(
        { error: 'Too many translation requests. Please wait a few minutes.' },
        { status: 429 },
      )
    }
    const spend = admitModelCall()
    if (!spend.allowed) return modelSpendBlockedResponse()
    return null
  }

  try {
    const selectedTranslateModel =
      translateModel === defaultTranslateModel
        ? createLocaleTranslateModel(
            locale,
            translateModel,
            translationSessionId,
          )
        : translateModel
    const result = await translateBatch({
      texts,
      locale,
      translateModel: selectedTranslateModel,
      cacheClient,
      signal: controller.signal,
      costGate,
    })
    const translated = result.translations.some(
      (translation, index) => translation !== texts[index],
    )

    const response = {
      translations: result.translations,
      locale,
      translated,
      cached: !result.modelCalled,
    }
    return json(response)
  } catch (error) {
    if (error instanceof TranslationGatewayBlockedError) return error.response
    const response = {
      error: 'Translation failed.',
      translations: texts,
      locale,
      translated: false,
    }
    return json(response, { status: 502 })
  } finally {
    clearTimeout(timeout)
  }
}
