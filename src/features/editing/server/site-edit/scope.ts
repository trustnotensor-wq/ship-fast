import { locatorText } from './request-text.ts'
import type { SiteGraph, SiteUnit } from './units.ts'

/**
 * Task text in, closed prioritized target list out (port of pixel's
 * `scope-task`). Each signal produces a ranked unit list; lists are fused
 * with weighted reciprocal-rank fusion (K = 60) and tiered:
 *
 *   P0 — exact hit (quoted phrase, selection, page+role) or >= 2 lexical
 *        signals; capped at 5 (whole-site requests: every target unit).
 *   P1 — any lexical signal.
 *   P2 — only structural signals (adjacent unit, active page); capped.
 *
 * Every target carries the evidence that put it there.
 */

export type ScopeTier = 'P0' | 'P1' | 'P2'

export type ScopeTarget = {
  unitId: string
  tier: ScopeTier
  score: number
  reasons: string[]
}

export type ScopeInput = {
  instruction: string
  activeRoute?: string
  /** Text of the element the user selected, when the edit is element-scoped. */
  selectionText?: string
}

export type Scope = {
  targets: ScopeTarget[]
  keywords: string[]
  phrases: string[]
  wholeSite: boolean
  /** Caps that fired; when set the list is a lower bound, not exhaustive. */
  caps: string[]
}

const STOPWORDS = new Set([
  // English
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'from',
  'into',
  'onto',
  'please',
  'make',
  'change',
  'replace',
  'update',
  'edit',
  'set',
  'can',
  'you',
  'our',
  'your',
  'its',
  'are',
  'was',
  'were',
  'all',
  'any',
  'some',
  'more',
  'less',
  'add',
  'new',
  'use',
  'should',
  'would',
  'want',
  'need',
  'like',
  'just',
  'also',
  'site',
  'website',
  'page',
  'pages',
  'section',
  'text',
  'there',
  'here',
  'them',
  'then',
  'than',
  'have',
  'has',
  'not',
  'but',
  'too',
  'very',
  'bit',
  'little',
  // Hinglish
  'hai',
  'hain',
  'aur',
  'kar',
  'karo',
  'kardo',
  'karna',
  'kariye',
  'karein',
  'kijiye',
  'wala',
  'wali',
  'wale',
  'chahiye',
  'bhi',
  'yeh',
  'woh',
  'isko',
  'usko',
  'isme',
  'mein',
  'par',
  'pe',
  'plz',
  'pls',
  'badlo',
  'badal',
  'do',
  'dena',
  'thoda',
  'zara',
  'sab',
  'saare',
  // Hindi
  'का',
  'की',
  'के',
  'को',
  'है',
  'हैं',
  'और',
  'से',
  'में',
  'कर',
  'करो',
  'करें',
  'करना',
  'कीजिए',
  'दो',
  'दें',
  'भी',
  'ये',
  'यह',
  'वो',
  'वह',
  'इस',
  'उस',
  'वाला',
  'वाली',
  'वाले',
  'चाहिए',
  'कृपया',
  'पर',
  'एक',
  'बदलो',
  'बदल',
  'दीजिए',
])

/** Role vocabulary: request words that point at a kind of unit. */
const ROLE_TERMS: Record<string, readonly string[]> = {
  hero: [
    'hero',
    'banner',
    'headline',
    'heading',
    'tagline',
    'top',
    'first',
    'हीरो',
    'शीर्षक',
    'heading',
  ],
  header: [
    'header',
    'navbar',
    'navigation',
    'nav',
    'logo',
    'brand',
    'हेडर',
    'नेविगेशन',
    'लोगो',
  ],
  nav: ['nav', 'navbar', 'navigation', 'links', 'menu bar', 'नेविगेशन'],
  footer: ['footer', 'bottom', 'copyright', 'फुटर', 'फ़ुटर', 'नीचे'],
  title: ['title', 'tab', 'seo', 'टाइटल'],
  theme: [
    'color',
    'colour',
    'colors',
    'colours',
    'font',
    'fonts',
    'theme',
    'palette',
    'style',
    'restyle',
    'dark',
    'light',
    'typography',
    'rang',
    'रंग',
    'फ़ॉन्ट',
    'फॉन्ट',
    'थीम',
  ],
}

const FLAG_TERMS: Record<string, readonly string[]> = {
  phone: [
    'phone',
    'number',
    'mobile',
    'call',
    'contact',
    'whatsapp',
    'फ़ोन',
    'फोन',
    'नंबर',
    'मोबाइल',
    'संपर्क',
  ],
  price: [
    'price',
    'prices',
    'pricing',
    'cost',
    'rate',
    'rupees',
    'rs',
    'dam',
    'daam',
    'keemat',
    'दाम',
    'कीमत',
    'मूल्य',
    'रुपये',
  ],
  email: ['email', 'mail', 'ईमेल'],
  form: ['form', 'booking', 'reservation', 'फॉर्म'],
  image: ['image', 'photo', 'picture', 'img', 'फोटो', 'तस्वीर'],
}

const WHOLE_SITE =
  /\b(whole|entire|every|all)\s+(site|website|pages?)\b|\bsite[- ]?wide\b|\brebrand|\brestyle|\bpure\s+(site|website)\b|\bsaari\s+(site|website)\b|पूरी\s+(साइट|वेबसाइट)|सारी\s+(साइट|वेबसाइट)|सभी\s+पेज/i

const FLAG_PATTERNS: Record<string, RegExp> = {
  phone: /\+?\d[\d\s-]{8,}\d|tel:/i,
  price: /[₹$€£]\s?\d|\b(?:rs\.?|inr|usd|npr)\s?\d|\bprice\b/i,
  email: /[\w.+-]+@[\w-]+\.[\w.]+/,
  form: /<form\b/i,
  image: /<img\b/i,
}

const stripLatinAccents = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')

const words = (text: string) =>
  stripLatinAccents(text.toLocaleLowerCase())
    .split(/[^\p{L}\p{M}\p{N}₹$]+/u)
    .filter(Boolean)

const isKeyword = (word: string) =>
  !STOPWORDS.has(word) &&
  (/^[\p{Script=Latin}\d]+$/u.test(word) ? word.length >= 3 : word.length >= 2)

/** Quoted phrases ("…", “…”, '…', `…`) are exact tokens. */
export const quotedPhrases = (instruction: string) =>
  [...instruction.matchAll(/["“”'‘’`]([^"“”'‘’`]{2,200})["“”'‘’`]/g)]
    .map((match) => match[1]?.trim() ?? '')
    .filter((phrase) => phrase.length >= 2)

export const taskKeywords = (instruction: string) => {
  const unique = [...new Set(words(instruction).filter(isKeyword))]
  return { keywords: unique.slice(0, 12), truncated: unique.length > 12 }
}

/**
 * Cross-script thesaurus (pixel's synonym expansion): sites are often written
 * in Hindi / Marathi / Nepali while requests come in English or Hinglish, and
 * vice versa. Each group is a set of interchangeable words.
 */
const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['menu', 'मेनू', 'मेनु', 'मेन्यू'],
  ['contact', 'संपर्क', 'सम्पर्क'],
  ['about', 'बारे', 'बारेमा', 'परिचय'],
  ['story', 'कहानी', 'कथा', 'kahani'],
  ['gallery', 'गैलरी', 'ग्यालेरी', 'photos', 'फोटो', 'तस्वीरें', 'चित्रहरू'],
  ['order', 'ऑर्डर', 'अर्डर', 'आर्डर'],
  ['price', 'कीमत', 'दाम', 'मूल्य', 'keemat', 'daam'],
  ['reviews', 'testimonials', 'समीक्षा'],
  ['services', 'service', 'सेवा', 'सेवाएं'],
  ['team', 'टीम', 'teachers'],
  ['faq', 'सवाल', 'प्रश्न'],
  ['schedule', 'timetable', 'समय'],
  ['lassi', 'लस्सी'],
  ['chai', 'चाय', 'chiya', 'चिया', 'tea'],
]

const SYNONYMS = new Map<string, string[]>()
for (const group of SYNONYM_GROUPS) {
  for (const word of group) SYNONYMS.set(word, [...group])
}

const variants = (keyword: string) => SYNONYMS.get(keyword) ?? [keyword]

const RRF_K = 60
const WEIGHTS = {
  name: 3,
  heading: 2.5,
  content: 1.5,
  page: 2,
  structural: 1,
  exact: 6,
} as const

type Signal = keyof typeof WEIGHTS

const normalizeText = (value: string) =>
  stripLatinAccents(value.toLocaleLowerCase()).replace(/\s+/g, ' ').trim()

const unitPages = (unit: SiteUnit) => unit.copies.map((copy) => copy.moduleKey)

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const PAGE_WORD = '(?:page|पेज|पृष्ठ|पेजमा|पानावर)'

/**
 * Does the request name this page? Only explicit page references count
 * ("/menu", "menu page", "page menu", "मेनू पेज") — a bare "menu" usually
 * means the menu SECTION, not the /menu page (pixel S6: path hits only).
 */
export const namesPage = (
  lowerInstruction: string,
  page: { moduleKey: string; route: string; title?: string },
) => {
  const keys =
    page.route === '/'
      ? ['home', 'homepage', 'landing', 'होम', 'मुख्य']
      : // "मेनू पेज" names /menu: the thesaurus applies to page names too.
        variants(page.moduleKey.toLocaleLowerCase())
  return keys.some((key) => {
    const k = escapeRegExp(key)
    return (
      (page.route !== '/' &&
        new RegExp(
          `(^|[\\s"'(])${escapeRegExp(page.route)}(?![\\p{L}\\p{N}/])`,
          'u',
        ).test(lowerInstruction)) ||
      new RegExp(
        `(^|[^\\p{L}])${k}\\s*-?\\s*${PAGE_WORD}(?![\\p{L}])`,
        'u',
      ).test(lowerInstruction) ||
      new RegExp(`${PAGE_WORD}\\s*[:"']?\\s*${k}(?![\\p{L}])`, 'u').test(
        lowerInstruction,
      ) ||
      (key === 'homepage' && lowerInstruction.includes('homepage'))
    )
  })
}

export const scopeTask = (graph: SiteGraph, input: ScopeInput): Scope => {
  // Scope by what the request points at, never by the value it asks for.
  const locator = locatorText(input.instruction)
  const { keywords, truncated } = taskKeywords(locator)
  const phrases = quotedPhrases(locator)
  const lower = normalizeText(locator)
  const wholeSite = WHOLE_SITE.test(input.instruction)
  const caps: string[] = truncated ? ['keywords truncated to 12'] : []
  const units = graph.units.filter((unit) => unit.text || unit.role === 'theme')

  const lists = new Map<Signal, Map<string, number>>()
  const reasons = new Map<string, string[]>()
  const hit = (
    signal: Signal,
    unit: SiteUnit,
    value: number,
    reason: string,
  ) => {
    const list = lists.get(signal) ?? new Map<string, number>()
    lists.set(signal, list)
    list.set(unit.id, (list.get(unit.id) ?? 0) + value)
    reasons.set(unit.id, [...(reasons.get(unit.id) ?? []), reason])
  }

  // S-exact: quoted phrases and the selected element's text.
  const exactNeedles = [
    ...phrases,
    ...(input.selectionText?.trim()
      ? [input.selectionText.trim().slice(0, 200)]
      : []),
  ].map(normalizeText)
  for (const unit of units) {
    const text = normalizeText(unit.text)
    const raw = normalizeText(unit.copies[0]?.source ?? '')
    for (const needle of exactNeedles) {
      if (needle && (text.includes(needle) || raw.includes(needle))) {
        hit('exact', unit, 1, `contains "${needle.slice(0, 40)}"`)
      }
    }
  }

  // S-name: role vocabulary against unit role/tag/id.
  const mentioned = (terms: readonly string[]) =>
    terms.filter((term) =>
      /^[\p{Script=Latin}\s]+$/u.test(term)
        ? new RegExp(`\\b${term}\\b`, 'i').test(lower)
        : lower.includes(term),
    )
  for (const [role, terms] of Object.entries(ROLE_TERMS)) {
    const matched = mentioned(terms)
    if (matched.length === 0) continue
    for (const unit of units) {
      const name = `${unit.id} ${unit.tag}`.toLocaleLowerCase()
      if (unit.role === role || name.includes(role)) {
        hit('name', unit, matched.length, `${role} unit ("${matched[0]}")`)
      }
    }
  }
  for (const [flag, terms] of Object.entries(FLAG_TERMS)) {
    const matched = mentioned(terms)
    if (matched.length === 0) continue
    for (const unit of units) {
      if (FLAG_PATTERNS[flag]?.test(unit.copies[0]?.source ?? '')) {
        hit('name', unit, 0.5 * matched.length, `has ${flag} ("${matched[0]}")`)
      }
    }
  }
  // id / class words (`section#menu`, `class="pricing"`).
  for (const unit of units) {
    const openTag = (unit.copies[0]?.source ?? '')
      .slice(0, 300)
      .toLocaleLowerCase()
    // Tag, id attribute and classes — never the page key in the unit id.
    const nameWords = new Set(
      words(
        `${unit.tag} ${unit.copies[0]?.id ?? ''} ${openTag.match(/\sclass\s*=\s*["']([^"']*)/)?.[1] ?? ''}`,
      ),
    )
    const matched = keywords.filter((keyword) =>
      variants(keyword).some((variant) => nameWords.has(variant)),
    )
    if (matched.length > 0)
      hit('name', unit, matched.length, `named ${matched.join(', ')}`)
  }

  // S-heading: keywords in the unit label (first heading).
  for (const unit of units) {
    const label = new Set(words(unit.label))
    const matched = keywords.filter((keyword) =>
      variants(keyword).some((variant) => label.has(variant)),
    )
    if (matched.length > 0) {
      hit(
        'heading',
        unit,
        matched.length,
        `heading mentions ${matched.join(', ')}`,
      )
    }
  }

  // S-content: IDF sum over distinct keywords present (pixel S3).
  const unitWords = new Map(
    units.map((unit) => [unit.id, new Set(words(unit.text))]),
  )
  const df = new Map(
    keywords.map((keyword) => [
      keyword,
      units.filter((unit) =>
        variants(keyword).some((variant) =>
          unitWords.get(unit.id)?.has(variant),
        ),
      ).length,
    ]),
  )
  const maxDf = Math.max(1, ...df.values())
  for (const unit of units) {
    const present = keywords.filter((keyword) =>
      variants(keyword).some((variant) => unitWords.get(unit.id)?.has(variant)),
    )
    if (present.length === 0) continue
    const score = present.reduce(
      (sum, keyword) =>
        sum + 1 + Math.log(maxDf / Math.max(1, df.get(keyword) ?? 1)),
      0,
    )
    hit('content', unit, score, `content matches ${present.join(', ')}`)
  }

  // S-page: the request names a page (route key or page title word).
  const namedPages = graph.pages.filter((page) => namesPage(lower, page))
  for (const page of namedPages) {
    for (const unit of units) {
      if (unitPages(unit).includes(page.moduleKey) && unit.kind === 'page') {
        hit('page', unit, 1, `on named page ${page.route}`)
      }
    }
  }

  // S-structural: active page, and neighbours of lexical seeds.
  const lexical = (unitId: string) =>
    (['exact', 'name', 'heading', 'content', 'page'] as const).filter(
      (signal) => lists.get(signal)?.has(unitId),
    )
  const activeKey = input.activeRoute
    ? graph.pages.find((page) => page.route === input.activeRoute)?.moduleKey
    : undefined
  for (const unit of units) {
    if (activeKey && unit.kind === 'page' && unit.moduleKey === activeKey) {
      hit('structural', unit, 0.5, `on the active page ${input.activeRoute}`)
    }
  }
  const seeds = units.filter((unit) => lexical(unit.id).length > 0)
  for (const seed of seeds) {
    if (seed.kind !== 'page') continue
    for (const unit of units) {
      if (
        unit.kind === 'page' &&
        unit.moduleKey === seed.moduleKey &&
        Math.abs(unit.index - seed.index) === 1 &&
        unit.tag !== 'script' &&
        unit.role !== 'title'
      ) {
        hit('structural', unit, 0.25, `adjacent to ${seed.id}`)
      }
    }
  }

  // Weighted reciprocal-rank fusion.
  const fused = new Map<string, number>()
  for (const [signal, list] of lists) {
    const ranked = [...list.entries()].sort((a, b) => b[1] - a[1])
    ranked.forEach(([unitId], rank) => {
      fused.set(
        unitId,
        (fused.get(unitId) ?? 0) + WEIGHTS[signal] / (RRF_K + rank + 1),
      )
    })
  }

  // A named page narrows page-specific hits to that page.
  const onNamedPage = (unit: SiteUnit) =>
    namedPages.length === 0 ||
    unit.kind === 'shared' ||
    namedPages.some((page) => page.moduleKey === unit.moduleKey)

  const ordered = [...fused.entries()]
    .map(([unitId, score]) => ({ unitId, score }))
    .sort((a, b) => b.score - a.score || a.unitId.localeCompare(b.unitId))

  const targets: ScopeTarget[] = []
  const limit = 20
  let p0 = 0
  let p2 = 0
  for (const { unitId, score } of ordered) {
    const unit = graph.byId.get(unitId)
    if (!unit) continue
    const signals = lexical(unitId)
    const isExact = signals.includes('exact')
    const lexicalCount = signals.filter((signal) => signal !== 'page').length
    const pageAndLexical = signals.includes('page') && lexicalCount >= 1
    // A role the request names ("hero", "footer") on the page in view.
    const roleOnActivePage =
      lists.get('name')?.has(unitId) === true &&
      unit.kind === 'page' &&
      unit.moduleKey === activeKey
    let tier: ScopeTier
    if (
      (isExact || lexicalCount >= 2 || pageAndLexical || roleOnActivePage) &&
      onNamedPage(unit)
    ) {
      tier = 'P0'
    } else if (lexicalCount >= 1 || signals.includes('page')) tier = 'P1'
    else tier = 'P2'
    if (tier === 'P0' && p0 >= 5 && !wholeSite) tier = 'P1'
    if (tier === 'P2') {
      if (p2 >= Math.ceil(limit / 4)) continue
      p2 += 1
    }
    if (tier === 'P0') p0 += 1
    targets.push({ unitId, tier, score, reasons: reasons.get(unitId) ?? [] })
    if (targets.length >= limit && !wholeSite) {
      caps.push(`target list capped at ${limit}`)
      break
    }
  }

  if (wholeSite) {
    // Site-wide requests target every content and theme unit, unit by unit.
    const listed = new Set(targets.map((target) => target.unitId))
    for (const unit of units) {
      if (unit.tag === 'script' && unit.role !== 'theme') continue
      if (listed.has(unit.id)) {
        const target = targets.find((item) => item.unitId === unit.id)
        if (target) target.tier = 'P0'
        continue
      }
      targets.push({
        unitId: unit.id,
        tier: 'P0',
        score: 0,
        reasons: ['site-wide request'],
      })
    }
  }

  return { targets, keywords, phrases, wholeSite, caps }
}
