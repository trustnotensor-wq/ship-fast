/**
 * Stock relevance filter — keep supplied photos on the brief's subject.
 *
 * Retrieval returns whatever the provider ranks for the expanded query, and
 * nothing checked it: the vision judge kept failing `stock_role` /
 * `brief_match` on phone home-screen screenshots for an interior-design app, a
 * mountain for a gold-loan lender, a coffee mug for a dance academy. The model
 * is told to "skip photos that do not fit", but a page with four off-subject
 * photos has nothing better to use.
 *
 * Deterministic and provider-agnostic: score each candidate's alt text
 * against the query's subject words (generic photo words removed), drop
 * UI/screenshot imagery unless the subject asks for devices, and drop
 * zero-overlap photos only while enough on-subject ones remain. Never returns
 * an empty list when the input was not empty.
 */

type Candidate = { url: string; alt: string }

const GENERIC = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'your',
  'our',
  'that',
  'this',
  'hero',
  'banner',
  'background',
  'image',
  'images',
  'photo',
  'photos',
  'photography',
  'picture',
  'stock',
  'lifestyle',
  'portrait',
  'commercial',
  'professional',
  'modern',
  'premium',
  'luxury',
  'elegant',
  'beautiful',
  'website',
  'landing',
  'page',
  'site',
  'online',
  'shop',
  'store',
  'brand',
  'business',
  'company',
  'service',
  'services',
  'concept',
  'aesthetic',
  'closeup',
  'close',
  'view',
  'scene',
  'shot',
  'high',
  'quality',
])

const DEVICE_SUBJECT =
  /\b(phone|smartphone|mobile|screen|screenshot|laptop|computer|device|gadget|tablet|monitor)s?\b/i
const UI_IMAGERY =
  /\b(screenshot|home ?screen|app icons?|icons on|phone screen|smartphone screen|mobile screen|laptop screen|computer screen|user interface|ui design|chatbot|ai apps?)\b/i
// A device showing software is someone else's product too: "smartphone displaying blockchain cryptocurrency wallet",
// "laptop with blockchain application interface" stood in for a crypto wallet's own app (breadth run 49)
const DEVICE_SHOWING_UI = new RegExp(
  String.raw`${DEVICE_SUBJECT.source}[^.]{0,60}\b(?:display(?:s|ing)?|show(?:s|ing))\b|${DEVICE_SUBJECT.source}[^.]{0,40}\binterface\b`,
  'i',
)

// An unfinished mockup frame: "Person holding smartphone with green screen", "Hands holding a smartphone with a green
// screen, ready for customization" put raw chroma-green phones in both crypto-wallet heroes (breadth run 130). A
// keying screen or a blank display is never a finished picture, whatever the brief is about
const UNFINISHED_FRAME =
  /\b(?:green[ -]?screens?|chroma[ -]?key(?:ed|ing)?|blank (?:screen|display)s?)\b/i

// Someone else's brand or logo in frame: shipped as the generated brand's own
// product (breadth run 2026-10-25: Nike/Louis Vuitton/Dior sneakers on an
// invented store, the model even copying "Dior" into product names).
// App and platform names too: DeepSeek/ChatGPT phone screens stood in for a waitlist's own app (breadth run 33).
const THIRD_PARTY_BRAND =
  /\b(logos?|nike|adidas|jordans?|new balance|puma|reebok|converse|louis vuitton|vuitton|dior|chanel|gucci|prada|herm[eè]s|rolex|apple|iphone|ipad|macbook|samsung|coca[- ]?cola|pepsi|starbucks|mcdonald'?s|ikea|amazon|tesla|bmw|mercedes|porsche|lego|disney|playstation|xbox|nintendo|binance|coinbase|trezor|heineken|red bull|chatgpt|openai|deepseek|google|gemini|whatsapp|instagram|facebook|tiktok|youtube|netflix|spotify|uber|airbnb|android|microsoft)\b/i

// Another business's name in frame ("Golden City Hotel", "The 7 Hotel",
// "Whimson Law Firm") or another maker's named product ("Cigar Oud 28 perfume")
// passed off as the briefed venue or product (same run). Alt text lowercases
// common nouns, so a capitalised word next to the venue/product noun — past the
// sentence-initial capital — is a proper noun.
// Churches, schools and hospitals too: "Faith Missionary Baptist Church" signage on a chapel's page (run 33).
const VENUE = String.raw`(?:Hotel|Hostel|Suites|Lounge|Caf[eé]|Restaurant|Bistro|Bar|Pub|Bakery|Store|Shop|Boutique|Gym|Studio|Bank|Law Firm|Clinic|Market|Church|Chapel|Cathedral|Temple|Mosque|Synagogue|School|Academy|University|College|Hospital|Agency)`
const PRODUCT = String.raw`(?:perfume|fragrance|cologne|parfum|sneakers?|trainers?|shoes?|boots?|watch|handbag|lipstick|serum|whiske?y|wine|beer|gin|vodka)`
const NAME = String.raw`(?:[A-Z][\w'’&-]*|\d+)`
const NAMED_VENUE = new RegExp(
  String.raw`\b(?:${NAME}\s+){1,3}(?:${VENUE}|${PRODUCT})\b|\b${VENUE}\s+(?:${NAME}\s*){1,3}`,
  'g',
)
const NOT_A_NAME = new Set([
  'a',
  'an',
  'the',
  'this',
  'that',
  'our',
  'cozy',
  'modern',
  'luxury',
  'small',
  'local',
  'boutique',
])
const namesOtherVenue = (alt: string, query: string): boolean =>
  [...(alt.charAt(0).toLowerCase() + alt.slice(1)).matchAll(NAMED_VENUE)].some(
    (m) => {
      const words = m[0]
        .split(/\s+/)
        .filter((w) => !new RegExp(`^(?:${VENUE}|${PRODUCT})$`, 'i').test(w))
      return (
        words.some((w) => /^[A-Z]/.test(w)) &&
        words.some(
          (w) =>
            /^[A-Z\d]/.test(w) &&
            !NOT_A_NAME.has(w.toLowerCase()) &&
            !query.toLowerCase().includes(w.toLowerCase()),
        )
      )
    },
  )

// drop off-subject photos only while at least this many on-subject ones
// remain (alt text is sparse; 3 left a lender with letter-tile clichés only)
const MIN_ON_SUBJECT = 4

const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3 && !GENERIC.has(t))

// "bakery"/"baker", "yoga"/"yogi" — compare on a shared 5-char stem
const stem = (t: string) => t.slice(0, Math.min(5, t.length))

export const subjectTokens = (query: string): string[] => [
  ...new Set(tokens(query)),
]

export const filterOffSubjectPhotos = <T extends Candidate>(
  photos: readonly T[],
  query: string,
): { photos: T[]; dropped: number } => {
  if (photos.length === 0) return { photos: [], dropped: 0 }
  const subject = subjectTokens(query)
  const subjectStems = new Set(subject.map(stem))
  const wantsDevices = DEVICE_SUBJECT.test(query)
  const scored = photos.map((photo, index) => {
    const alt = photo.alt.trim()
    // retrieval falls back to the query as alt text — no signal either way
    const neutral =
      alt.length === 0 || alt.toLowerCase() === query.toLowerCase()
    const overlap = neutral
      ? 0
      : new Set(
          tokens(alt)
            .map(stem)
            .filter((s) => subjectStems.has(s)),
        ).size
    const brand = THIRD_PARTY_BRAND.exec(alt)?.[0]
    const ui =
      UNFINISHED_FRAME.test(alt) ||
      (!wantsDevices &&
        (UI_IMAGERY.test(alt) || DEVICE_SHOWING_UI.test(alt))) ||
      (brand !== undefined &&
        !query.toLowerCase().includes(brand.toLowerCase())) ||
      namesOtherVenue(alt, query)
    return { photo, index, overlap, neutral, ui }
  })
  const usable = scored.filter((s) => !s.ui)
  const pool = usable.length > 0 ? usable : scored
  const onSubject = pool.filter((s) => s.overlap > 0)
  const kept =
    subject.length > 0 && onSubject.length >= MIN_ON_SUBJECT
      ? // enough on-subject photos: drop the off-subject ones, keep neutrals last
        [...onSubject, ...pool.filter((s) => s.overlap === 0 && s.neutral)]
      : // too few signals to judge: only the UI/screenshot rejection applies
        pool
  const ordered = [...kept].sort(
    (a, b) => b.overlap - a.overlap || a.index - b.index,
  )
  return {
    photos: ordered.map((s) => s.photo),
    dropped: photos.length - ordered.length,
  }
}

/**
 * Fallback search phrases for a query that returned nothing: the subject words
 * without hyphenated modifiers ("ai-powered") and generic words, then their
 * first two. "ai-powered interior design swap furniture professional" →
 * "interior design swap furniture" → "interior design".
 */
export const fallbackQueries = (query: string): string[] => {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w && !w.includes('-') && !GENERIC.has(w))
  return [...new Set([words.join(' '), words.slice(0, 2).join(' ')])].filter(
    (q) => q && q !== query.toLowerCase(),
  )
}
