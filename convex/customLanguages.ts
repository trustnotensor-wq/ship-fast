import { makeFunctionReference } from 'convex/server'
import { ConvexError, v } from 'convex/values'
import { action, mutation, query } from './_generated/server'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { RecordBlockedAttemptArgs } from './moderation'
import { CONTENT_POLICY_CLIENT_MESSAGE } from './lib/moderation/content_moderation_policy'
import {
  classifyUserInput,
  CONTENT_MODERATION_UNAVAILABLE_MESSAGE,
} from './lib/moderation/content_moderation_classifier'
import { autoRotateOnFailure, createKeyRing } from './lib/openrouterKeys'
import { createConvexLogger } from './lib/logger'

const logger = createConvexLogger('custom_languages')

/**
 * Field-length ceilings for the globally-shared custom-language catalog.
 *
 * Every write here lands in a list that every other user reads, and
 * `resolveOrCreate` feeds its input straight into two billed LLM calls, so
 * unbounded strings are both a cost amplifier and a way to make the shared
 * catalog unusable. A language name is a handful of words.
 */
const MAX_LANGUAGE_INPUT_LENGTH = 64
const MAX_LANGUAGE_FIELD_LENGTH = 64
const MAX_LANGUAGE_KEYWORDS = 16

const requireIdentity = async (ctx: {
  auth: { getUserIdentity: () => Promise<unknown> }
}): Promise<void> => {
  const identity = await ctx.auth.getUserIdentity()
  if (identity === null || identity === undefined) {
    throw new ConvexError({
      code: 'AUTH_REQUIRED',
      message: 'Sign in to add a custom language.',
    })
  }
}

export type CustomLanguageEntry = {
  code: string
  name: string
  nativeName: string
  fontFamily: string
  keywords: string[]
}

const recordBlockedAttempt = makeFunctionReference<
  'mutation',
  RecordBlockedAttemptArgs,
  { flagId: Id<'contentModerationFlags'> }
>('moderation:recordBlockedAttempt')

const moderationUnavailableError = () =>
  new ConvexError({
    code: 'CONTENT_MODERATION_UNAVAILABLE',
    message: CONTENT_MODERATION_UNAVAILABLE_MESSAGE,
  })

function toEntry(doc: Doc<'customLanguages'>): CustomLanguageEntry {
  return {
    code: doc.code,
    name: doc.name,
    nativeName: doc.nativeName,
    fontFamily: doc.fontFamily,
    keywords: doc.keywords,
  }
}

/**
 * All custom languages, newest first. Bounded so the picker can merge them
 * with the static KNOWN_LANGUAGES list client-side.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db.query('customLanguages').order('desc').take(500)
    return docs.filter((doc) => !isStaleCanonicalAlias(doc)).map(toEntry)
  },
})

/**
 * Full-text search across name + nativeName + keywords (Roman + native script).
 */
export const search = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const q = args.query.trim()
    if (!q) return []
    const docs = await ctx.db
      .query('customLanguages')
      .withSearchIndex('search_all', (sq) => sq.search('searchText', q))
      .take(50)
    return docs.filter((doc) => !isStaleCanonicalAlias(doc)).map(toEntry)
  },
})

/**
 * Exact case-insensitive match by code, name, or nativeName. Used by the
 * resolve action to avoid creating a duplicate when the typed text already
 * matches an existing custom language exactly.
 */
export const findExact = query({
  args: { text: v.string() },
  handler: async (ctx, args) => {
    const needle = args.text.trim().toLowerCase()
    if (!needle) return null
    // Search index gives fuzzy matches; scan the small result set for an exact
    // hit on code / name / nativeName / any keyword.
    const candidates = await ctx.db
      .query('customLanguages')
      .withSearchIndex('search_all', (sq) => sq.search('searchText', needle))
      .take(50)
    for (const doc of candidates) {
      if (
        doc.code.toLowerCase() === needle ||
        doc.name.toLowerCase() === needle ||
        doc.nativeName.toLowerCase() === needle ||
        doc.keywords.some((k) => k.toLowerCase() === needle)
      ) {
        return toEntry(doc)
      }
    }
    return null
  },
})

/**
 * Idempotent insert — if a language with the same code already exists, return
 * the existing entry instead of creating a duplicate.
 */
export const add = mutation({
  args: {
    code: v.string(),
    name: v.string(),
    nativeName: v.string(),
    fontFamily: v.string(),
    keywords: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    // SECURITY: public mutation writing a globally-shared catalog that every
    // other user reads. Anyone with the bundled Convex URL could previously
    // flood it with unbounded strings.
    await requireIdentity(ctx)

    const codeInput = args.code.trim()
    const name = args.name.trim()
    const nativeName = args.nativeName.trim()
    const fontFamily = args.fontFamily.trim()
    const keywordInputs = args.keywords.map((keyword) => keyword.trim())
    if (
      !codeInput ||
      !name ||
      !nativeName ||
      !fontFamily ||
      keywordInputs.length === 0 ||
      keywordInputs.some((keyword) => !keyword)
    ) {
      throw new Error('Custom language fields must not be blank.')
    }
    if (
      codeInput.length > MAX_LANGUAGE_FIELD_LENGTH ||
      name.length > MAX_LANGUAGE_FIELD_LENGTH ||
      nativeName.length > MAX_LANGUAGE_FIELD_LENGTH ||
      fontFamily.length > MAX_LANGUAGE_FIELD_LENGTH ||
      keywordInputs.length > MAX_LANGUAGE_KEYWORDS ||
      keywordInputs.some(
        (keyword) => keyword.length > MAX_LANGUAGE_FIELD_LENGTH,
      )
    ) {
      throw new ConvexError({
        code: 'BAD_REQUEST',
        message: `Custom language fields must be ${MAX_LANGUAGE_FIELD_LENGTH} characters or fewer, with at most ${MAX_LANGUAGE_KEYWORDS} keywords.`,
      })
    }

    const code = normalizeAiLocaleCode(codeInput) ?? codeInput.toLowerCase()
    const keywords = keywordInputs
      .filter(
        (keyword, index) =>
          !keywordInputs
            .slice(0, index)
            .some(
              (prior) =>
                prior !== keyword &&
                prior.toLowerCase() === keyword.toLowerCase(),
            ),
      )
      .map((keyword) => keyword.toLowerCase())
    const existing = await ctx.db
      .query('customLanguages')
      .withIndex('by_code', (q) => q.eq('code', code))
      .unique()
    if (existing) return toEntry(existing)

    const searchText = [name, nativeName, ...keywords].join(' ')
    const id = await ctx.db.insert('customLanguages', {
      code,
      name,
      nativeName,
      fontFamily,
      keywords,
      searchText,
      createdAt: Date.now(),
    })
    const doc = await ctx.db.get(id)
    return doc ? toEntry(doc) : null
  },
})

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'custom'
  )
}

const OPENROUTER_HOST =
  process.env.OPENROUTER_HOST ?? 'https://openrouter.ai/api'
/**
 * Aux model for language-name generation. A plain const, not an env var:
 * model selection must stay visible in source and flippable without a redeploy
 * (see CLAUDE.md).
 *
 * MUST be on the OpenRouter workspace guardrail allowlist (Restriction Mode is
 * "Only Allow"), otherwise every call 404s with "No endpoints available
 * matching your guardrail restrictions and data policy". `llama-3.3-70b` — the
 * direct-Groq era model — is NOT allowed; verified live 2026-08-30.
 */
const AUX_MODEL = 'openai/gpt-oss-20b'

interface AiLanguageResult {
  code?: string
  name: string
  nativeName: string
  fontFamily: string
}

const CANONICAL_LANGUAGE_METADATA: Record<
  string,
  { code: string; name: string; nativeName: string; fontFamily: string }
> = {
  chinese: {
    code: 'zh',
    name: 'Chinese',
    nativeName: '中文',
    fontFamily: 'Noto Sans SC, sans-serif',
  },
  mandarin: {
    code: 'zh',
    name: 'Chinese',
    nativeName: '中文',
    fontFamily: 'Noto Sans SC, sans-serif',
  },
  japanese: {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    fontFamily: 'Noto Sans JP, sans-serif',
  },
  korean: {
    code: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    fontFamily: 'Noto Sans KR, sans-serif',
  },
  arabic: {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    fontFamily: 'Noto Naskh Arabic, sans-serif',
  },
  mexican: {
    code: 'es-MX',
    name: 'Mexican Spanish',
    nativeName: 'Español (México)',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
}

function canonicalLanguageMetadata(value: string) {
  return CANONICAL_LANGUAGE_METADATA[
    value.trim().toLowerCase().replace(/\s+/g, ' ')
  ]
}

function isStaleCanonicalAlias(doc: Doc<'customLanguages'>): boolean {
  return [doc.name, doc.nativeName, doc.code, ...doc.keywords].some((value) => {
    const canonical = canonicalLanguageMetadata(value)
    return Boolean(canonical && doc.code !== canonical.code)
  })
}

function normalizeAiLocaleCode(value: string | undefined): string | undefined {
  const code = value?.trim()
  if (!code) return undefined
  if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(code)) {
    try {
      return Intl.getCanonicalLocales(code)[0] ?? code
    } catch {
      return code
    }
  }
  return undefined
}

function withCanonicalLanguageMetadata(
  languageInput: string,
  ai: AiLanguageResult,
): AiLanguageResult & { code: string } {
  const canonical =
    canonicalLanguageMetadata(languageInput) ??
    canonicalLanguageMetadata(ai.name)
  if (!canonical) {
    return { ...ai, code: normalizeAiLocaleCode(ai.code) ?? slugify(ai.name) }
  }
  return {
    code: canonical.code,
    name: canonical.name,
    nativeName: canonical.nativeName,
    fontFamily: canonical.fontFamily,
  }
}

function needsCanonicalRepair(
  entry: CustomLanguageEntry,
  languageInput: string,
): boolean {
  const canonical =
    canonicalLanguageMetadata(languageInput) ??
    canonicalLanguageMetadata(entry.name)
  if (!canonical) return false
  return (
    entry.code !== canonical.code ||
    entry.name !== canonical.name ||
    entry.nativeName !== canonical.nativeName ||
    entry.fontFamily !== canonical.fontFamily
  )
}

/**
 * Calls the OpenRouter aux model to produce the native-script name + font family for
 * a language the user typed. Returns a compact JSON object.
 */
async function generateNativeName(
  languageInput: string,
): Promise<AiLanguageResult> {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    throw new Error(
      'OPENROUTER_API_KEY is not configured — cannot generate custom language.',
    )
  }

  const ring = createKeyRing(apiKey)
  if (!ring) {
    throw new Error(
      'OPENROUTER_API_KEY contains no valid keys — cannot generate custom language.',
    )
  }

  const system =
    'You are a localization expert. Given a language, regional dialect, or demonym, return the best website translation locale. Prefer a real BCP-47 locale code supported by browser translation APIs when the input is a regional variant (for example Mexican => es-MX, Brazilian => pt-BR). Do not reinterpret demonyms as indigenous languages unless the user explicitly names that language. Respond ONLY with a compact JSON object, no prose.'
  const prompt = `Language input: "${languageInput}"

Return JSON with exactly these keys:
{
  "code": "<BCP-47 locale code for translation, e.g. es-MX, hu, ja, am>",
  "name": "<English display name, Title Case>",
  "nativeName": "<endonym in the language's own script, or the Roman name if it uses Latin script>",
  "fontFamily": "<a CSS font-family stack using Noto fonts, e.g. "Noto Sans Devanagari, sans-serif" or "Inter, system-ui, sans-serif" for Latin-script languages>"
}

Rules:
- For country adjectives/demonyms, return the dominant translation locale for that region, not an indigenous language unless explicitly named.
- "Mexican" means Mexican Spanish: code "es-MX", name "Mexican Spanish", nativeName "Español (México)".
- nativeName must be the endonym (how speakers write their own language's name), NOT a transliteration.
- If the language uses the Latin/Roman script, set nativeName equal to the English name.
- fontFamily must use the matching Noto Sans/Noto Naskh/Noto Nastaliq family for the script, falling back to "Inter, system-ui, sans-serif" for Latin.`

  const res = (await autoRotateOnFailure(ring, async (key) =>
    fetch(`${OPENROUTER_HOST}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: AUX_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature: 0,
        max_tokens: 260,
        stream: false,
        response_format: { type: 'json_object' },
        // MANDATORY. gpt-oss emits reasoning tokens by default on OpenRouter
        // and they consume `max_tokens`. Unpinned, all 260 tokens went to
        // reasoning: finish_reason "error", content null (verified live
        // 2026-08-30). Minimal effort returns valid JSON in ~42 tokens.
        reasoning: { effort: 'minimal' },
      }),
    }),
  )) as Response

  // If all keys failed, report the original error
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const currentHealth = ring.getAllHealth()
    const failing = currentHealth
      .map(
        (h) =>
          `${h.label} score=${h.healthScore} (${h.failedRequests}/${h.totalRequests} fail)`,
      )
      .join('; ')
    logger.warn('All OpenRouter keys failed', { status: res.status, failing })
    throw new Error(`OpenRouter API error ${res.status}: ${text.slice(0, 200)}`)
  }

  // Log health after request
  logger.info('OpenRouter key health after request', {
    health: ring.getAllHealth().map((h) => ({
      label: h.label,
      score: h.healthScore,
      total: h.totalRequests,
      failed: h.failedRequests,
    })),
  })
  const data = await res.json()
  const rawContent = data.choices?.[0]?.message?.content ?? ''
  // Strip reasoning/thinking blocks that some models leak into content.
  const raw = String(rawContent)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\|thinking\|>[\s\S]*?<\|\/thinking\|>/gi, '')
    .trim()
  logger.info('AI raw response', { raw })

  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(raw)
  } catch {
    // Some models wrap JSON in prose; extract the first {...} block.
    const match = raw.match(/\{[\s\S]*\}/)
    if (!match)
      throw new Error('AI returned malformed JSON for custom language.')
    obj = JSON.parse(match[0])
  }

  // Normalize keys — models may return snake_case or PascalCase variants.
  const pick = (keys: string[]): string | undefined => {
    for (const k of keys) {
      const value = obj[k]
      if (typeof value === 'string' && value.trim()) return value.trim()
      // Case-insensitive fallback for any other casing.
      const found = Object.entries(obj).find(
        ([key]) => key.toLowerCase() === k.toLowerCase(),
      )
      if (
        found &&
        typeof found[1] === 'string' &&
        (found[1] as string).trim()
      ) {
        return (found[1] as string).trim()
      }
    }
    return undefined
  }

  const name = pick(['name', 'englishName', 'english_name', 'language'])
  const code = normalizeAiLocaleCode(
    pick([
      'code',
      'locale',
      'bcp47',
      'bcp_47',
      'languageCode',
      'language_code',
    ]),
  )
  const nativeName =
    pick(['nativeName', 'native_name', 'endonym', 'native']) ?? name
  const fontFamily =
    pick(['fontFamily', 'font_family', 'font', 'fontStack', 'font_stack']) ??
    'Inter, system-ui, sans-serif'

  if (!name) {
    throw new Error(
      `AI response missing required "name" field. Raw: ${raw.slice(0, 300)}`,
    )
  }

  return { code, name, nativeName: nativeName!, fontFamily }
}

/**
 * Main orchestrator called from the picker when a user submits a language that
 * does not match any known language client-side.
 *
 * 1. Re-check the DB for an exact match (race safety).
 * 2. If not found, ask the AI for the native name + font family.
 * 3. Persist the new language so future users find it via search.
 * 4. Return the entry (code + display fields).
 */
export const resolveOrCreate = action({
  args: { languageInput: v.string() },
  handler: async (ctx, args): Promise<CustomLanguageEntry | null> => {
    // SECURITY: this action runs TWO billed LLM calls (moderation classifier +
    // native-name generation) per invocation and writes to a globally shared
    // catalog, and it is a public endpoint reachable by anyone who has the
    // bundled `VITE_CONVEX_URL`. Require a real identity so abuse is
    // attributable and rate-limitable, and cap the input length so an
    // attacker cannot inflate the token bill with a megabyte "language name".
    await requireIdentity(ctx)

    const rawInput = args.languageInput
    const input = rawInput.trim()
    if (!input) {
      throw new Error('Language input is empty.')
    }
    if (input.length > MAX_LANGUAGE_INPUT_LENGTH) {
      throw new ConvexError({
        code: 'BAD_REQUEST',
        message: `Language name must be ${MAX_LANGUAGE_INPUT_LENGTH} characters or fewer.`,
      })
    }

    // Race-safety: another user may have just added this language.
    const existing = await ctx.runQuery(api.customLanguages.findExact, {
      text: input,
    })
    if (existing && !needsCanonicalRepair(existing, input)) return existing

    const moderation = await classifyUserInput({
      fields: { customLanguage: rawInput },
      surface: 'custom_language',
    })
    if (moderation.decision === 'unavailable') {
      throw moderationUnavailableError()
    }
    if (moderation.decision === 'blocked') {
      const secret = process.env.CONTENT_MODERATION_MUTATION_SECRET
      if (!secret) throw moderationUnavailableError()
      try {
        await ctx.runMutation(recordBlockedAttempt, {
          category: moderation.category,
          classifierModel:
            moderation.source === 'semantic'
              ? moderation.classifierModel
              : undefined,
          decisionSource: moderation.source,
          matchedField: moderation.matchedField,
          prompt: moderation.prompt,
          ruleId: moderation.ruleId,
          secret,
          surface: 'custom_language',
        })
      } catch {
        throw moderationUnavailableError()
      }
      throw new ConvexError({
        code: 'CONTENT_POLICY',
        message: CONTENT_POLICY_CLIENT_MESSAGE,
      })
    }

    const resolved = withCanonicalLanguageMetadata(
      input,
      await generateNativeName(input),
    )

    // If the slug collides with an existing code, reuse that entry.
    return await ctx.runMutation(api.customLanguages.add, {
      code: resolved.code,
      name: resolved.name,
      nativeName: resolved.nativeName,
      fontFamily: resolved.fontFamily,
      keywords: [
        input.toLowerCase(),
        resolved.name.toLowerCase(),
        resolved.code.toLowerCase(),
      ],
    })
  },
})
