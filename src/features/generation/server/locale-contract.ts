/**
 * Output locale + brief contract for homepage generation.
 *
 * The homepage model used to get `The user's preferred language is "hi"` and
 * nothing else about locale. A bare code does not say which script, does not
 * rule out the languages that share it (a Mumbai Hindi brief came back in
 * Marathi), does not say which currency the business trades in ("$" prices
 * for Indian and Nepali shops), and does not hand the model correctly spelled
 * place names (ठमेलमा → "ममेलामा"). Everything here is derived from the
 * language catalog, the brief anchor and the runtime's CLDR data (Intl):
 * no language, country or currency is special-cased.
 */
import {
  mergeLanguageCatalog,
  type LanguageCatalogEntry,
} from '@/features/localization/language-catalog'
import { languageScripts } from '@/features/localization/prompt-script'
import { ENGLISH_LANGUAGE } from '@/config/languages'

import type { BriefAnchor } from './brief-anchor'

export type OutputLocale = {
  languageCode: string
  languageName: string
  nativeName: string
  /** Unicode scripts the copy must be written in (first = primary). */
  scripts: string[]
  /** Other catalog languages written in the same primary script. */
  sameScriptLanguages: string[]
  fontFamily: string
  /** BCP 47 locale used for number/currency formatting. */
  intlLocale: string
  currencyCode: string | null
  /** A price formatted by Intl for this locale, e.g. "₹250" or "रू २५०". */
  currencySample: string | null
  /** Every form of the expected currency that is acceptable on the page. */
  currencyForms: string[]
}

const isVariantCode = (code: string): boolean =>
  /-(?:latn|en)$/i.test(code) || code.toLowerCase() === 'hinglish'

const supportedLocale = (candidates: string[]): string => {
  for (const candidate of candidates) {
    try {
      if (Intl.NumberFormat.supportedLocalesOf([candidate]).length > 0)
        return candidate
    } catch {
      /* invalid tag — try the next */
    }
  }
  return 'en'
}

const formatPrice = (
  locale: string,
  currency: string,
  display: 'narrowSymbol' | 'symbol' | 'code',
): string | null => {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: display,
      maximumFractionDigits: 0,
    })
      .format(250)
      .replace(/[\u00a0\u202f]/g, ' ')
  } catch {
    return null
  }
}

/** The currency marker of a formatted price: everything but digits/space. */
const markerOf = (formatted: string | null): string | null => {
  const marker = formatted?.replace(/[\p{Nd}\s.,  ]/gu, '').trim()
  return marker || null
}

export const resolveOutputLocale = (
  languageCode: string | undefined,
  anchor: BriefAnchor | null,
  catalog: ReadonlyArray<LanguageCatalogEntry> = mergeLanguageCatalog([]),
): OutputLocale => {
  const code = (languageCode?.trim().toLowerCase() || 'en').replace(
    /^english$/,
    'en',
  )
  const entry =
    catalog.find((language) => language.code.toLowerCase() === code) ??
    catalog.find((language) => language.code === 'en') ??
    ENGLISH_LANGUAGE
  const scripts = languageScripts(entry)
  const primary = scripts[0]
  const sameScriptLanguages =
    primary && primary !== 'Latin'
      ? catalog
          .filter(
            (other) =>
              other.code !== entry.code &&
              !isVariantCode(other.code) &&
              languageScripts(other)[0] === primary,
          )
          .map((other) => other.name)
      : []
  const base = isVariantCode(code) ? 'en' : code.split('-')[0]
  const country = anchor?.countryCode ?? null
  const intlLocale = supportedLocale(
    [
      country ? `${base}-${country}` : '',
      base,
      country ? `en-${country}` : '',
    ].filter(Boolean),
  )
  const currencyCode = anchor?.currencyCode ?? null
  const currencySample = currencyCode
    ? formatPrice(intlLocale, currencyCode, 'narrowSymbol')
    : null
  const currencyForms = currencyCode
    ? [
        ...new Set(
          [
            markerOf(currencySample),
            markerOf(formatPrice(intlLocale, currencyCode, 'symbol')),
            markerOf(
              formatPrice(`en-${country ?? 'US'}`, currencyCode, 'symbol'),
            ),
            currencyCode,
          ].filter((form): form is string => Boolean(form)),
        ),
      ]
    : []
  return {
    languageCode: entry.code,
    languageName: entry.name,
    nativeName: entry.nativeName,
    scripts,
    sameScriptLanguages,
    fontFamily: entry.fontFamily,
    intlLocale,
    currencyCode,
    currencySample,
    currencyForms,
  }
}

/** True when the copy must be written in a non-Latin script. */
export const requiresNonLatinScript = (locale: OutputLocale): boolean =>
  locale.scripts[0] !== undefined && locale.scripts[0] !== 'Latin'

const quoted = (values: string[]): string =>
  values.map((value) => `"${value}"`).join(', ')

/**
 * The request-context block that pins subject, place, currency and language.
 * Rides in the user message next to the media block, so it costs nothing in
 * the shared system prompt.
 */
export const buildBriefContract = (
  anchor: BriefAnchor | null,
  locale: OutputLocale,
): string => {
  const lines: string[] = []
  if (anchor) {
    lines.push(
      'BRIEF ANCHOR — fixed facts of this brief; the page must never contradict them:',
      `- The business is: ${anchor.subject}${anchor.offerings.length ? ` (the brief names: ${anchor.offerings.join(', ')})` : ''}. Every headline, product, menu item, price card and image belongs to THIS business. Never turn it into a different kind of business because of the photos supplied or the layout pattern — when a photo does not show this business, leave it out.`,
    )
    if (anchor.place || anchor.placeAsWritten.length) {
      const country = anchor.countryCode
        ? new Intl.DisplayNames(['en'], { type: 'region' }).of(
            anchor.countryCode,
          )
        : null
      lines.push(
        `- It is located in ${[anchor.place, country].filter(Boolean).join(', ')}. The brand, story and contact details name this place and never another city.${anchor.placeAsWritten.length ? ` Spell these place names exactly as the brief does: ${quoted(anchor.placeAsWritten)} (add grammatical endings only after the exact spelling).` : ''}`,
      )
      lines.push(
        '- Products, food and customs fit local norms of that place — nothing local customers would find inappropriate or out of place.',
      )
    }
  }
  if (locale.currencySample && locale.currencyCode) {
    lines.push(
      `- Every price is in ${locale.currencyCode}, formatted like "${locale.currencySample}". No other currency symbol or code anywhere (never "$").`,
    )
  }
  if (requiresNonLatinScript(locale)) {
    const script = locale.scripts[0]
    lines.push(
      `OUTPUT LANGUAGE — ${locale.languageName} (${locale.nativeName}), written in ${script} script. Write ALL visible copy in it: brand/wordmark, <title>, nav, headings, buttons, product and menu names, descriptions, alt text, footer.`,
      locale.sameScriptLanguages.length
        ? `- ${locale.languageName} shares the ${script} script with ${locale.sameScriptLanguages.slice(0, 6).join(', ')}; use ${locale.languageName} vocabulary and grammar only, never words from those languages.`
        : '',
      `- Standard ${locale.languageName} spelling in every word. Prefer common, everyday words whose spelling you are sure of over rare ones. Never transliterate English letter by letter and never mix Latin letters into a ${script} word; Latin letters appear only in names the brief itself writes in Latin and in "WhatsApp"-style product names.`,
      `- <html lang="${locale.languageCode}">; load a Google Font that covers ${script} (e.g. ${locale.fontFamily.split(',')[0]}).`,
    )
  } else {
    // English too: DeepSeek writes a Lyon brief in French when only the place
    // line speaks (staging 2026-11-10, session kh72jmdmp952wkbsgmzjyhe4c98hznjq)
    lines.push(
      `OUTPUT LANGUAGE — ${locale.languageName} (${locale.nativeName}). Write ALL visible copy in it, even when the business is located where another language is spoken, and set <html lang="${locale.languageCode}">.`,
    )
  }
  return lines.filter(Boolean).join('\n')
}

/**
 * Page-writing model for non-Latin-script output. Mercury (the default) wrote
 * misspelled or invented words in most measured Devanagari/Tamil/Bengali
 * pages and refused some Nepali briefs outright ("I can't help with this").
 * On the same briefs gemini-3.1-flash-lite spelled correctly and returned
 * faster; it costs more per page (see the fidelity measurement in the PR).
 */
export const NON_LATIN_SITEGEN_MODEL = 'google/gemini-3.1-flash-lite'

/** undefined = the engine default (Mercury). */
export const selectSitegenModel = (locale: OutputLocale): string | undefined =>
  requiresNonLatinScript(locale) ? NON_LATIN_SITEGEN_MODEL : undefined
