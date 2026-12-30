const COUNTRY_NAMES: Record<string, string> = {
  IN: 'India',
  CH: 'Switzerland',
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  DE: 'Germany',
  FR: 'France',
  IT: 'Italy',
  ES: 'Spain',
  BR: 'Brazil',
  MX: 'Mexico',
  SG: 'Singapore',
  AE: 'United Arab Emirates',
  ZA: 'South Africa',
  JP: 'Japan',
  KR: 'South Korea',
}

const COUNTRY_CODE_RE = /^[A-Z]{2}$/

const PEOPLE_RE =
  /\b(avatar|headshot|portrait|person|people|man|men|woman|women|family|team|staff|customer|client|founder|student|doctor|nurse|chef|employee|audience|community|lifestyle)\b/i

const PLACE_RE =
  /\b(place|places|location|travel|destination|city|town|village|street|market|restaurant|cafe|hotel|resort|office|clinic|hospital|school|university|temple|mosque|church|landscape|architecture|interior|exterior|beach|mountain|park|neighborhood|neighbourhood)\b/i

const EXPLICIT_LOCATION_RE =
  /\b(in|near|from|of|at)\s+(?:the\s+)?(?:[A-Z][\w-]*\s*){1,3}\b|\b(india|indian|switzerland|swiss|united states|american|united kingdom|british|canada|canadian|australia|australian|germany|german|france|french|italy|italian|spain|spanish|brazil|mexico|singapore|dubai|japan|korea)\b/i

function normalizeCountryCode(value: string | null | undefined): string | null {
  const code = value?.trim().toUpperCase()
  return code && COUNTRY_CODE_RE.test(code) && COUNTRY_NAMES[code] ? code : null
}

export function countryNameFromCode(
  countryCode: string | null | undefined,
): string | null {
  const code = normalizeCountryCode(countryCode)
  return code ? COUNTRY_NAMES[code] : null
}

/**
 * Browser-locale country for image search context. Client-sent location
 * headers (`cf-ipcountry`, `x-vercel-ip-country`, `x-country-code`) are NOT
 * read: production has no Cloudflare/Vercel in front, so any client could set
 * them. The connection IP country (`resolveRequestCountry` in payment routing)
 * is the only trusted location signal. No external lookup is made here.
 */
export function detectCountryFromRequest(request: Request): string | null {
  const locale = (request.headers.get('accept-language') ?? '')
    .split(',')[0]
    ?.split(';')[0]
    ?.trim()
  return countryCodeFromLocale(locale)
}

export function countryCodeFromLocale(
  locale: string | null | undefined,
): string | null {
  const match = locale?.match(/(?:^|[-_])([A-Za-z]{2})$/)
  return normalizeCountryCode(match?.[1])
}

/** Add country context only when the image request has people or place intent. */
export function applyCountryToImageQuery(
  query: string,
  countryCode: string | null | undefined,
): string {
  const trimmed = query.trim()
  const country = countryNameFromCode(countryCode)
  if (!trimmed || !country || EXPLICIT_LOCATION_RE.test(trimmed)) return trimmed
  if (new RegExp(`\\b(?:in|from) ${country}\\b`, 'i').test(trimmed)) {
    return trimmed
  }

  if (PEOPLE_RE.test(trimmed)) {
    return `${trimmed} people from ${country}`.slice(0, 120)
  }
  if (PLACE_RE.test(trimmed)) {
    return `${trimmed} in ${country}`.slice(0, 120)
  }
  return trimmed
}
