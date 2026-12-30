/**
 * Brief anchor — the facts of a brief that generated copy must not drift from.
 *
 * Before this existed the homepage model received only the raw prompt plus a
 * bare language code ("hi"). Nothing told it WHAT the business is, WHERE it
 * is, or which currency it trades in, so the strongest signal in the request
 * context won: a commerce rubric asking for "studio product photos" and
 * Thamel street photos turned "chiya and momo shop in thamel kathmandu" into a
 * souvenir store; "लखनऊ में चाय की टपरी" became "नई दिल्ली की चाय"; Indian and
 * Nepali businesses were priced in "$".
 *
 * One small structured call extracts the anchor (subject, place, country,
 * currency, an English photo query); everything downstream — the photo query,
 * the locale contract and the currency guard — derives from it. Country and
 * currency are validated against the runtime's CLDR data (Intl), and the price
 * format the model is shown is produced by Intl for the resolved locale, so no
 * city, country or currency is hard-coded here.
 */
import { createHash } from 'node:crypto'

import { AI } from '@/features/generation/sitegen/ai'
import { getMercuryModel } from './mercury-model'
import { scriptHistogram } from '@/features/localization/prompt-script'
import type { ProviderUsage } from '@/features/generation/sitegen/usage'

// Measured 2026-10-20 on 21 briefs (en/hi/ne/ta/bn), called sequentially:
// gpt-oss-120b answered in 476 ms median but put Santiniketan (India) in
// Dhaka/BD — a wrong currency — and truncated "শান্তিনিকেতন" to a misspelled
// place name the contract then told the page to copy. gemini-3.1-flash-lite
// took 1313 ms median and got every country, currency and spelling right.
// Re-measured 2026-10-20 (6 briefs): the fast model (then mercury-3, now DeepSeek 1017 Fast on the gateway) matched gemini's subject,
// place, country and currency on every Latin-script brief in 650-933 ms vs
// gemini's 1.6-2.1 s, but took 6.8 s on a Hindi brief. Latin briefs take the
// fast model; anything with another script keeps the measured-correct one.
export const BRIEF_ANCHOR_MODEL = 'google/gemini-3.1-flash-lite'
export const LATIN_BRIEF_ANCHOR_MODEL = 'deepseek/deepseek-v4.1-flash-1017-fast'

/** Model for this brief: every letter Latin → the fast model. */
export const briefAnchorModel = (
  brief: string,
  mercuryModel: string = LATIN_BRIEF_ANCHOR_MODEL,
): string => {
  const scripts = [...scriptHistogram(brief).keys()]
  return scripts.length > 0 && scripts.every((script) => script === 'Latin')
    ? mercuryModel
    : BRIEF_ANCHOR_MODEL
}
const BRIEF_ANCHOR_TIMEOUT_MS = 4_000
// the fast model answered in 0.65-0.93 s alone but stalled (~4.5 s seen) when
// its capacity was busy: if it has not answered by HEDGE, the reliable
// model starts in parallel and the first valid anchor wins
const FAST_ANCHOR_TIMEOUT_MS = 2_500
const ANCHOR_HEDGE_MS = 800
const CACHE_TTL_MS = 5 * 60_000
const CACHE_MAX_ENTRIES = 500

export type BriefAnchor = {
  /** What the business/site is, in English, 2–8 words ("tea and momo dumpling shop"). */
  subject: string
  /** The products/services the brief itself names, in English. */
  offerings: string[]
  /** Place names exactly as the brief spells them, in its own script. */
  placeAsWritten: string[]
  /** City/area in English, when the brief names one. */
  place: string | null
  /** ISO 3166-1 alpha-2, validated against CLDR. */
  countryCode: string | null
  /** ISO 4217, validated against CLDR. */
  currencyCode: string | null
  /** 3–6 word English stock-photo query naming the setting of the offerings, never the offerings. */
  photoQuery: string
}

const SYSTEM_PROMPT = `You extract the fixed facts of a website brief. The brief may be in any language or script. Reply with JSON only.
- subject: what the business or site IS, in English, 2-8 words, specific (e.g. "tea and momo dumpling shop", "sweets shop", "silk saree store"). Never generalize the business into a different one.
- offerings: the products, dishes or services the brief itself names, in English (empty if none named).
- placeAsWritten: every place name in the brief copied EXACTLY as written there, character for character, in the brief's own script, without case endings or postpositions (e.g. "ठमेलमा" -> "ठमेल", "লখনউতে" -> "লখনউ").
- place: the city/area in English, or null.
- countryCode: ISO 3166-1 alpha-2 of the country where the business operates (infer from the city when obvious), or null.
- currencyCode: ISO 4217 currency of that country, or null.
- photoQuery: 3-6 lowercase English words for a stock photo search naming the PLACE or ACTIVITY where this business's offerings are made, used or enjoyed, never the offerings or products themselves: a stock photo of a lamp, a perfume bottle, a sneaker or a dish would pose as the business's own (e.g. "evening home office desk" for a desk lamp maker, "japanese tea room tatami" for a matcha cafe, "trail runner forest morning" for a running shoe brand). The setting must belong to this kind of business, never one every business shares: a mall, a store, an office, a street or a generic "luxury interior" returns other trades' shops. No place names unless they are the subject.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    subject: { type: 'string' },
    offerings: { type: 'array', items: { type: 'string' } },
    placeAsWritten: { type: 'array', items: { type: 'string' } },
    place: { type: ['string', 'null'] },
    countryCode: { type: ['string', 'null'] },
    currencyCode: { type: ['string', 'null'] },
    photoQuery: { type: 'string' },
  },
  required: [
    'subject',
    'offerings',
    'placeAsWritten',
    'place',
    'countryCode',
    'currencyCode',
    'photoQuery',
  ],
}

const SUPPORTED_CURRENCIES: ReadonlySet<string> = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : [],
)

const regionNames = new Intl.DisplayNames(['en'], {
  type: 'region',
  fallback: 'none',
})

export const validCountryCode = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(code)) return null
  try {
    return regionNames.of(code) ? code : null
  } catch {
    return null
  }
}

export const validCurrencyCode = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  return /^[A-Z]{3}$/.test(code) && SUPPORTED_CURRENCIES.has(code) ? code : null
}

const cleanText = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? value
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : ''

/**
 * Parse and validate a model reply. Any field that fails validation becomes
 * null/empty instead of failing the whole anchor; a reply with no subject is
 * rejected (null) so callers keep the pre-anchor behaviour.
 */
const DISPLAY_ONLY =
  /^(?:(?:collections?|display(?:s|ed)?|shel(?:f|ves)|racks?|walls?|cases?|showcases?|cabinets?|stands?|rows?|lineup|arrangement|array|assortment|archive|vault|grid)\s*)+$/

export const parseBriefAnchor = (
  raw: string,
  prompt: string,
): BriefAnchor | null => {
  let json: Record<string, unknown>
  try {
    json = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? '') as Record<
      string,
      unknown
    >
  } catch {
    return null
  }
  const subject = cleanText(json.subject, 80)
  if (!subject) return null
  const list = (value: unknown, max: number): string[] =>
    Array.isArray(value)
      ? value
          .map((item) => cleanText(item, 60))
          .filter(Boolean)
          .slice(0, max)
      : []
  // A place "as written" must literally occur in the brief — the field exists
  // to hand the generator a correctly spelled copy, so an invented or
  // re-spelled name is worse than none.
  const placeAsWritten = list(json.placeAsWritten, 4).filter((name) =>
    prompt.includes(name),
  )
  const photoQuery = cleanText(json.photoQuery, 80)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Stock is mood only (user decision 2026-11-01): a query naming what the
  // business sells returns other firms' versions of it, posing as its own (a
  // desk-lamp launch showed four stock lamps, breadth runs 96–97). An offering's
  // object word left in the query is dropped.
  const offerings = list(json.offerings, 12)
  const sold = new Set(
    offerings
      // an offering's head noun names the object ("modular desk LAMP"); its
      // qualifiers ("japanese", "desk") still describe a setting
      .map(
        (name) =>
          name
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(Boolean)
            .pop() ?? '',
      )
      .filter((word) => word.length >= 4)
      .flatMap((word) => [word, word.replace(/e?s$/, '')]),
  )
  const setting = photoQuery
    .split(' ')
    .filter((word) => !sold.has(word) && !sold.has(word.replace(/e?s$/, '')))
    .join(' ')
  // A display with nothing on it is no setting: "sneaker collection display
  // shelf" lost its offering word, and "collection display shelf" returned
  // walls of vinyl records, vintage clocks and diecast cars as a sneaker
  // store's own (breadth run 140, both samples). Such a query names nothing
  // to photograph, so the brief gets no stock rather than another trade's.
  const displayOnly = DISPLAY_ONLY.test(setting)
  return {
    subject,
    offerings,
    placeAsWritten,
    place: cleanText(json.place, 60) || null,
    countryCode: validCountryCode(json.countryCode),
    currencyCode: validCurrencyCode(json.currencyCode),
    photoQuery: displayOnly
      ? ''
      : setting.length >= 3
        ? setting
        : photoQuery.length >= 3
          ? photoQuery
          : subject.toLowerCase(),
  }
}

const cache = new Map<string, { anchor: BriefAnchor; expiresAt: number }>()
const ai = new AI()

/**
 * First valid answer of `fast` and `reliable`, where `reliable` only starts
 * if `fast` has not settled with a valid answer within ANCHOR_HEDGE_MS (or
 * fails sooner). Null when neither yields one.
 */
const hedged = <T>(
  fast: () => Promise<T | null>,
  reliable: () => Promise<T | null>,
): Promise<T | null> =>
  new Promise((resolve) => {
    let done = false
    let pending = 2
    let started = false
    const settle = (value: T | null) => {
      if (done) return
      if (value) {
        done = true
        clearTimeout(timer)
        resolve(value)
      } else if (--pending === 0) resolve(null)
    }
    const startReliable = () => {
      if (started || done) return
      started = true
      reliable().then(settle, () => settle(null))
    }
    const timer = setTimeout(startReliable, ANCHOR_HEDGE_MS)
    fast().then(
      (value) => {
        settle(value)
        if (!value) startReliable()
      },
      () => {
        settle(null)
        startReliable()
      },
    )
  })

export const resolveBriefAnchor = async (
  prompt: string,
  options: {
    signal?: AbortSignal
    onUsage?: (usage: ProviderUsage | undefined, model: string) => void
    mercuryModel?: string
  } = {},
): Promise<BriefAnchor | null> => {
  const normalized = prompt.trim().slice(0, 2_000)
  if (!normalized) return null
  const key = createHash('sha256').update(normalized).digest('hex')
  const hit = cache.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.anchor
  if (hit) cache.delete(key)
  const ask = async (model: string, ms: number) => {
    const timeout = AbortSignal.timeout(ms)
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout
    const result = await ai.call(SYSTEM_PROMPT, `Brief: ${normalized}`, {
      model,
      maxTokens: 600,
      schema: SCHEMA,
      reasoning: { enabled: false },
      signal,
      onUsage: (usage) => options.onUsage?.(usage, model),
    })
    return parseBriefAnchor(result.text ?? '', normalized)
  }
  try {
    const mercuryModel = options.mercuryModel ?? (await getMercuryModel())
    const model = briefAnchorModel(normalized, mercuryModel)
    const anchor =
      model === BRIEF_ANCHOR_MODEL
        ? await ask(BRIEF_ANCHOR_MODEL, BRIEF_ANCHOR_TIMEOUT_MS)
        : await hedged(
            () => ask(model, FAST_ANCHOR_TIMEOUT_MS),
            () => ask(BRIEF_ANCHOR_MODEL, BRIEF_ANCHOR_TIMEOUT_MS),
          )
    if (!anchor) return null
    if (cache.size >= CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next().value
      if (typeof oldest === 'string') cache.delete(oldest)
    }
    cache.set(key, { anchor, expiresAt: Date.now() + CACHE_TTL_MS })
    return anchor
  } catch {
    return null
  }
}
