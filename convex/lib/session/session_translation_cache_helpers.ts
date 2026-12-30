import type { QueryCtx } from '../../_generated/server'
import type { Id } from '../../_generated/dataModel'
import { isHtmlDocumentSource } from '../export/export_source'

export type CachedSourceTranslation = {
  sourceText: string
  translation: string
}

function readQuotedString(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'string' ? parsed.trim() : null
  } catch {
    return null
  }
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  bull: '•',
  times: '×',
  rarr: '→',
  larr: '←',
}

/** Decode HTML character references so translators see real text, not `&amp;`. */
export const decodeHtmlEntities = (value: string): string =>
  value.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi,
    (raw, decimal?: string, hex?: string, name?: string) => {
      if (decimal || hex) {
        const codePoint = Number.parseInt(
          decimal ?? hex ?? '',
          decimal ? 10 : 16,
        )
        return Number.isInteger(codePoint) &&
          codePoint > 0 &&
          codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : raw
      }
      return NAMED_HTML_ENTITIES[name?.toLowerCase() ?? ''] ?? raw
    },
  )

const escapeHtmlText = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const escapeHtmlAttribute = (value: string, quote: string): string =>
  escapeHtmlText(value).replaceAll(quote, quote === '"' ? '&quot;' : '&#39;')

/** Lookup key shared by HTML text extraction and re-insertion. */
const htmlTextKey = (raw: string): string =>
  decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim()

function isStructuralString(
  source: string,
  end: number,
  value: string,
): boolean {
  const nextToken = source.slice(end).match(/^\s*(.)/)?.[1]
  const isSchemaKey = nextToken === ':' && /^[a-z_$][A-Za-z0-9_$]*$/.test(value)
  const isRouteOrAsset =
    /^(?:https?:\/\/|\/|#|\.\/|\.\.\/|mailto:|tel:|data:)/i.test(value) ||
    value.includes('#')
  const isIdentifier = /^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+$/.test(value)
  const isNumericValue =
    /^[+-]?(?:[$€£¥₹]\s*)?\d[\d,.]*(?:\s*(?:[$€£¥₹]|%|[A-Z]{3}))?$/u.test(value)
  const isUtilityClass = value
    .split(/\s+/)
    .every((token) =>
      /^(?:[a-z][a-z0-9-]*:)*!?-?[a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d+(?:\.\d+)?$/i.test(
        token,
      ),
    )

  return (
    isSchemaKey ||
    isRouteOrAsset ||
    isIdentifier ||
    isNumericValue ||
    isUtilityClass
  )
}

export function extractGeneratedSourceStrings(source: string): string[] {
  const strings = new Set<string>()
  const quoted = /"((?:\\.|[^"\\])*)"/g
  let match: RegExpExecArray | null

  while ((match = quoted.exec(source)) !== null) {
    const value = readQuotedString(match[0])
    if (!value || value.length > 1200) continue
    if (isStructuralString(source, match.index + match[0].length, value)) {
      continue
    }
    strings.add(value)
  }

  return [...strings]
}

const decodeHtmlQuotedString = (raw: string): string | null => {
  if (raw.startsWith('"')) return readQuotedString(raw)
  if (!raw.startsWith("'") || !raw.endsWith("'")) return null

  return raw
    .slice(1, -1)
    .replaceAll("\\'", "'")
    .replaceAll('\\"', '"')
    .replaceAll('\\n', '\n')
    .replaceAll('\\r', '\r')
    .replaceAll('\\t', '\t')
    .replaceAll('\\\\', '\\')
    .trim()
}

const decodeStaticHtmlTemplate = (raw: string): string | null => {
  if (!raw.startsWith('`') || !raw.endsWith('`')) return null
  const body = raw.slice(1, -1)
  if (/(^|[^\\])\$\{/.test(body)) return null

  return body
    .replaceAll('\\`', '`')
    .replaceAll('\\n', '\n')
    .replaceAll('\\r', '\r')
    .replaceAll('\\t', '\t')
    .replaceAll('\\\\', '\\')
    .trim()
}

const extractExpressionStrings = (expression: string): string[] => {
  const strings: string[] = []
  const literals = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g
  let match: RegExpExecArray | null
  while ((match = literals.exec(expression)) !== null) {
    const value = match[0].startsWith('`')
      ? decodeStaticHtmlTemplate(match[0])
      : decodeHtmlQuotedString(match[0])
    if (
      value &&
      !isStructuralString(expression, match.index + match[0].length, value)
    ) {
      strings.push(value)
    }
  }
  return strings
}

const EXPRESSION_LITERAL_PATTERN =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g

const EXPRESSION_KEYWORDS = new Set([
  'as',
  'await',
  'catch',
  'const',
  'each',
  'else',
  'false',
  'if',
  'key',
  'let',
  'null',
  'then',
  'true',
  'undefined',
  'var',
])

const extractExpressionIdentifiers = (expression: string): string[] => {
  const withoutLiterals = expression.replace(EXPRESSION_LITERAL_PATTERN, ' ')
  const identifiers = withoutLiterals.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)
  const references = new Set<string>()
  for (const identifier of identifiers) {
    const value = identifier[0]
    const previousCharacter = withoutLiterals[identifier.index - 1]
    if (previousCharacter !== '.' && !EXPRESSION_KEYWORDS.has(value)) {
      references.add(value)
    }
  }
  return [...references]
}

const readBindingInitializer = (script: string, start: number): string => {
  let quote: '"' | "'" | '`' | null = null
  let escaped = false
  let depth = 0
  let cursor = start

  for (; cursor < script.length; cursor += 1) {
    const character = script[cursor]
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (character === '\\') {
        escaped = true
      } else if (character === quote) {
        quote = null
      }
      continue
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character
      continue
    }
    if (character === '(' || character === '[' || character === '{') {
      depth += 1
      continue
    }
    if (character === ')' || character === ']' || character === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (depth === 0 && (character === ';' || character === '\n')) break
  }

  return script.slice(start, cursor).trim()
}

const findBindingInitializer = (
  script: string,
  identifier: string,
): string | null => {
  const escapedIdentifier = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const declaration = new RegExp(
    `\\b(?:export\\s+)?(?:const|let|var)\\s+${escapedIdentifier}\\s*=\\s*`,
  )
  const match = declaration.exec(script)
  return match
    ? readBindingInitializer(script, match.index + match[0].length)
    : null
}

export const extractHtmlSourceStrings = (source: string): string[] => {
  const strings = new Set<string>()
  const addString = (value: string | null) => {
    const normalized = value?.replace(/\s+/g, ' ').trim() ?? ''
    if (!normalized || normalized.length > 1200 || !/\p{L}/u.test(normalized)) {
      return
    }
    strings.add(normalized)
  }

  const script = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((scriptBlock) => scriptBlock[1] ?? '')
    .join('\n')
  const referencedBindings = new Set<string>()
  const collectExpression = (expression: string) => {
    extractExpressionStrings(expression).forEach(addString)
    extractExpressionIdentifiers(expression).forEach((identifier) =>
      referencedBindings.add(identifier),
    )
  }

  const markup = source
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--([\s\S]*?)-->/g, '')
  const textNodes = markup.matchAll(/>([^<]+)</g)
  for (const textNode of textNodes) {
    addString(
      decodeHtmlEntities((textNode[1] ?? '').replace(/\{[^}]*\}/g, ' ')),
    )
  }

  const markupTextContent = markup.replace(/<[^>]*>/g, '')
  const markupExpressions = markupTextContent.matchAll(/\{([^{}]*)\}/g)
  for (const expression of markupExpressions) {
    collectExpression(expression[1] ?? '')
  }

  const translatedAttribute =
    /\b(?:placeholder|title|aria-placeholder|aria-description|aria-valuetext|aria-label)\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gi
  let attributeMatch: RegExpExecArray | null
  while ((attributeMatch = translatedAttribute.exec(markup)) !== null) {
    const attributeValue = decodeHtmlQuotedString(attributeMatch[1])
    addString(
      attributeValue === null ? null : decodeHtmlEntities(attributeValue),
    )
  }

  const dynamicTranslatedAttribute =
    /\b(?:placeholder|title|aria-placeholder|aria-description|aria-valuetext|aria-label)\s*=\s*\{([^{}]*)\}/gi
  let dynamicAttributeMatch: RegExpExecArray | null
  while (
    (dynamicAttributeMatch = dynamicTranslatedAttribute.exec(markup)) !== null
  ) {
    collectExpression(dynamicAttributeMatch[1] ?? '')
  }

  const visitedBindings = new Set<string>()
  const pendingBindings = [...referencedBindings]
  while (pendingBindings.length > 0) {
    const identifier = pendingBindings.shift()
    if (!identifier || visitedBindings.has(identifier)) continue
    visitedBindings.add(identifier)
    const initializer = findBindingInitializer(script, identifier)
    if (!initializer) continue
    extractExpressionStrings(initializer).forEach(addString)
    for (const dependency of extractExpressionIdentifiers(initializer)) {
      if (!visitedBindings.has(dependency)) pendingBindings.push(dependency)
    }
  }

  return [...strings]
}

export async function loadCachedTranslationsForSource(
  ctx: Pick<QueryCtx, 'db'>,
  locale: string | undefined,
  source: string,
  sessionId?: Id<'sessions'>,
): Promise<CachedSourceTranslation[]> {
  const normalizedLocale = (locale ?? 'en').trim().toLowerCase()
  if (!source.trim() || normalizedLocale === '' || normalizedLocale === 'en') {
    return []
  }

  // Standalone HTML documents keep their copy in text nodes, which the quoted
  // string scan never sees: publish/export/deploy used to ship the English
  // page even though the preview was translated. Load the same strings the
  // preview translates, plus the quoted literals the legacy path covered.
  const texts = isHtmlDocumentSource(source)
    ? [
        ...new Set([
          ...extractHtmlSourceStrings(source),
          ...extractGeneratedSourceStrings(source),
        ]),
      ]
    : extractGeneratedSourceStrings(source)
  if (texts.length === 0) return []

  const wantedTexts = new Set(texts)
  const translationsBySource = new Map<string, string>()

  // ── Session-level overrides take priority over the global cache so
  // locale-scoped inline edits survive exports without leaking to other
  // sessions that share the same source text + locale.
  if (sessionId !== undefined) {
    for (const text of texts) {
      const sourceText = text.trim()
      if (!sourceText) continue
      const override = await ctx.db
        .query('sessionTranslationOverrides')
        .withIndex('by_sessionId_locale_sourceText', (q) =>
          q
            .eq('sessionId', sessionId)
            .eq('locale', normalizedLocale)
            .eq('sourceText', sourceText),
        )
        .unique()
        .catch(() => null)
      if (override && override.translation) {
        translationsBySource.set(sourceText, override.translation.trim())
      }
    }
  }

  // ── Fill exact cache keys not covered by overrides. Never scan an arbitrary
  // locale-wide row window: a manifest must remain complete after the locale
  // has more than 1,000 cached strings.
  for (const text of texts) {
    if (translationsBySource.has(text)) continue
    const row = await ctx.db
      .query('translationCache')
      .withIndex('by_cacheKey', (index) =>
        index.eq('cacheKey', `${normalizedLocale}\n${text.trim()}`),
      )
      .unique()
      .catch(() => null)
    const sourceText =
      row && typeof row.sourceText === 'string' ? row.sourceText.trim() : ''
    const translation =
      row && typeof row.translation === 'string' ? row.translation.trim() : ''
    if (
      sourceText &&
      translation &&
      translation !== sourceText &&
      wantedTexts.has(sourceText) &&
      !translationsBySource.has(sourceText)
    ) {
      translationsBySource.set(sourceText, translation)
    }
  }

  return texts
    .map((sourceText) => ({
      sourceText,
      translation: translationsBySource.get(sourceText) ?? '',
    }))
    .filter(({ translation }) => translation)
}

export const loadCachedTranslationsForHtmlSource = async (
  ctx: Pick<QueryCtx, 'db'>,
  locale: string | undefined,
  source: string,
  sessionId?: Id<'sessions'>,
): Promise<CachedSourceTranslation[]> => {
  const normalizedLocale = (locale ?? 'en').trim().toLowerCase()
  if (
    !source.trim() ||
    normalizedLocale === '' ||
    normalizedLocale === 'en' ||
    normalizedLocale === 'english' ||
    normalizedLocale.startsWith('en-')
  ) {
    return []
  }
  const visibleStrings = extractHtmlSourceStrings(source)
  if (visibleStrings.length === 0) return []

  const syntheticGeneratedSource = visibleStrings
    .map((value) => JSON.stringify(value))
    .join(',')
  // Returns whatever translations are cached. Missing translations no
  // longer reject the build — prepareSessionRender applies whatever is
  // available and untranslated strings stay in the original language.
  return await loadCachedTranslationsForSource(
    ctx,
    locale,
    syntheticGeneratedSource,
    sessionId,
  )
}

/**
 * Replace one raw HTML text run / attribute value when its normalized text has
 * a translation. Extraction collapses whitespace and decodes entities, so the
 * lookup must too — otherwise multi-line or `&amp;` text silently stays
 * untranslated. The translation is escaped back into HTML.
 */
const replaceTranslatedHtml = (
  raw: string,
  translations: Map<string, string>,
  escape: (value: string) => string,
): string => {
  const translation = translations.get(htmlTextKey(raw))
  if (!translation) return raw
  const leading = raw.match(/^\s*/)?.[0] ?? ''
  const trailing = raw.slice(leading.length).match(/\s*$/)?.[0] ?? ''
  return `${leading}${escape(translation)}${trailing}`
}

const setHtmlLang = (source: string, locale: string): string => {
  const lang = locale.trim().replace(/[^A-Za-z0-9-]/g, '')
  if (!lang) return source
  return source.replace(/<html\b[^>]*>/i, (tag) =>
    /\slang\s*=/i.test(tag)
      ? tag.replace(
          /(\slang\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s>]+)/i,
          (_raw, prefix: string) => `${prefix}"${lang}"`,
        )
      : tag.replace(/^<html\b/i, `<html lang="${lang}"`),
  )
}

/**
 * Apply cached translations to visible HTML text and accessible labels.
 * When `locale` is given, `<html lang>` is updated so the browser selects
 * script-appropriate fallback fonts and assistive tech reads the right language.
 */
export function applyCachedTranslationsToHtmlSource(
  source: string,
  translations: CachedSourceTranslation[] | null | undefined,
  locale?: string,
): string {
  if (!translations || translations.length === 0) return source

  const bySourceText = new Map(
    translations
      .map(
        ({ sourceText, translation }) =>
          [htmlTextKey(sourceText), translation.trim()] as const,
      )
      .filter(
        ([sourceText, translation]) =>
          Boolean(sourceText) &&
          Boolean(translation) &&
          sourceText !== translation,
      ),
  )
  if (bySourceText.size === 0) return source

  const withTextNodes = source.replace(
    />([^<]+)</g,
    (_raw, text: string) =>
      `>${replaceTranslatedHtml(text, bySourceText, escapeHtmlText)}<`,
  )
  const translated = withTextNodes.replace(
    /(\b(?:placeholder|title|aria-placeholder|aria-description|aria-valuetext|aria-label)\s*=\s*)(["'])(.*?)\2/gi,
    (_raw, prefix: string, quote: string, value: string) =>
      `${prefix}${quote}${replaceTranslatedHtml(value, bySourceText, (text) =>
        escapeHtmlAttribute(text, quote),
      )}${quote}`,
  )
  return locale ? setHtmlLang(translated, locale) : translated
}

export function applyCachedTranslationsToSource(
  source: string,
  translations: CachedSourceTranslation[] | null | undefined,
): string {
  if (!translations || translations.length === 0) return source
  if (isHtmlDocumentSource(source)) {
    // Text nodes / labels first (what the preview shows), then the legacy
    // quoted-literal pass for script-bound copy.
    return applyCachedTranslationsToQuotedStrings(
      applyCachedTranslationsToHtmlSource(source, translations),
      translations,
    )
  }
  return applyCachedTranslationsToQuotedStrings(source, translations)
}

function applyCachedTranslationsToQuotedStrings(
  source: string,
  translations: CachedSourceTranslation[],
): string {
  const translatedValues = new Set(
    translations.map(({ translation }) => translation.trim()).filter(Boolean),
  )
  const bySourceText = new Map<string, string>()
  for (const { sourceText, translation } of translations) {
    const normalizedSource = sourceText.trim()
    const normalizedTranslation = translation.trim()
    if (
      !normalizedSource ||
      !normalizedTranslation ||
      normalizedSource === normalizedTranslation ||
      translatedValues.has(normalizedSource)
    ) {
      continue
    }
    bySourceText.set(normalizedSource, normalizedTranslation)
  }

  return source.replace(/"((?:\\.|[^"\\])*)"/g, (raw, _encoded, offset) => {
    const value = readQuotedString(raw)
    if (!value || isStructuralString(source, offset + raw.length, value)) {
      return raw
    }
    const translation = bySourceText.get(value)
    return translation ? JSON.stringify(translation) : raw
  })
}
