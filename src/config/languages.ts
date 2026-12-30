export type LanguageEntry = {
  code: string
  name: string
  nativeName: string
  fontFamily: string
  skipFullTranslation?: boolean
  keywords: string[]
}

export const ENGLISH_LANGUAGE: LanguageEntry = {
  code: 'en',
  name: 'English',
  nativeName: 'English',
  fontFamily: 'Inter, system-ui, sans-serif',
  keywords: ['english', 'in english', 'english website', 'english language'],
}

export const HINGLISH_LANGUAGE: LanguageEntry = {
  code: 'hinglish',
  name: 'Hinglish',
  nativeName: 'Hinglish (Hindi–English)',
  fontFamily: 'Noto Sans Devanagari, Inter, system-ui, sans-serif',
  skipFullTranslation: true,
  keywords: [
    'hinglish',
    'hinglish website',
    'hindi english mix',
    'hindi-english',
  ],
}

export const INDIC_PURE_LANGUAGES: LanguageEntry[] = [
  {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिंदी',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: ['hindi', 'हिंदी', 'in hindi', 'hindi website', 'hindi language'],
  },
  {
    code: 'ta',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    fontFamily: 'Noto Sans Tamil, sans-serif',
    keywords: ['tamil', 'தமிழ்', 'in tamil', 'tamil website', 'tamil language'],
  },
  {
    code: 'te',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    fontFamily: 'Noto Sans Telugu, sans-serif',
    keywords: [
      'telugu',
      'తెలుగు',
      'in telugu',
      'telugu website',
      'telugu language',
    ],
  },
  {
    code: 'kn',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    fontFamily: 'Noto Sans Kannada, sans-serif',
    keywords: [
      'kannada',
      'ಕನ್ನಡ',
      'in kannada',
      'kannada website',
      'kannada language',
    ],
  },
  {
    code: 'ml',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    fontFamily: 'Noto Sans Malayalam, sans-serif',
    keywords: [
      'malayalam',
      'മലയാളം',
      'in malayalam',
      'malayalam website',
      'malayalam language',
      // Common misspellings / typos users actually type
      'malyalam',
      'malayalm',
      'malyalm',
      'malylam',
      'mallayalam',
      'malayalm',
      'in malyalam',
      'in malayalm',
      'in malyalm',
      'in malylam',
      'in mallayalam',
      'malyalam website',
      'malayalm website',
    ],
  },
  {
    code: 'bn',
    name: 'Bengali',
    nativeName: 'বাংলা',
    fontFamily: 'Noto Sans Bengali, sans-serif',
    keywords: [
      'bengali',
      'bangla',
      'বাংলা',
      'in bengali',
      'bengali website',
      'bengali language',
    ],
  },
  {
    code: 'mr',
    name: 'Marathi',
    nativeName: 'मराठी',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: [
      'marathi',
      'मराठी',
      'in marathi',
      'marathi website',
      'marathi language',
    ],
  },
  {
    code: 'gu',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    fontFamily: 'Noto Sans Gujarati, sans-serif',
    keywords: [
      'gujarati',
      'ગુજરાતી',
      'in gujarati',
      'gujarati website',
      'gujarati language',
    ],
  },
  {
    code: 'pa',
    name: 'Punjabi',
    nativeName: 'ਪੰਜਾਬੀ',
    fontFamily: 'Noto Sans Gurmukhi, sans-serif',
    keywords: [
      'punjabi',
      'ਪੰਜਾਬੀ',
      'in punjabi',
      'punjabi website',
      'punjabi language',
    ],
  },
  {
    code: 'or',
    name: 'Odia',
    nativeName: 'ଓଡ଼ିଆ',
    fontFamily: 'Noto Sans Oriya, sans-serif',
    keywords: [
      'odia',
      'oriya',
      'ଓଡ଼ିଆ',
      'in odia',
      'odia website',
      'odia language',
    ],
  },
  {
    code: 'as',
    name: 'Assamese',
    nativeName: 'অসমীয়া',
    fontFamily: 'Noto Sans Bengali, sans-serif',
    keywords: [
      'assamese',
      'অসমীয়া',
      'in assamese',
      'assamese website',
      'assamese language',
    ],
  },
  {
    code: 'ur',
    name: 'Urdu',
    nativeName: 'اردو',
    fontFamily: 'Noto Nastaliq Urdu, sans-serif',
    keywords: ['urdu', 'اردو', 'in urdu', 'urdu website', 'urdu language'],
  },
  {
    code: 'mai',
    name: 'Maithili',
    nativeName: 'मैथिली',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: [
      'maithili',
      'मैथिली',
      'in maithili',
      'maithili website',
      'maithili language',
    ],
  },
  {
    code: 'kok',
    name: 'Konkani',
    nativeName: 'कोंकणी',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: [
      'konkani',
      'कोंकणी',
      'in konkani',
      'konkani website',
      'konkani language',
    ],
  },
  {
    code: 'mni',
    name: 'Manipuri',
    nativeName: 'ꯃꯤꯇꯩ ꯂꯣꯟ',
    fontFamily: 'Noto Sans Meetei Mayek, sans-serif',
    keywords: [
      'manipuri',
      'meitei',
      'ꯃꯤꯇꯩ',
      'in manipuri',
      'manipuri website',
      'manipuri language',
    ],
  },
  {
    code: 'sat',
    name: 'Santali',
    nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ',
    fontFamily: 'Noto Sans Ol Chiki, sans-serif',
    keywords: [
      'santali',
      'ᱥᱟᱱᱛᱟᱲᱤ',
      'in santali',
      'santali website',
      'santali language',
    ],
  },
  {
    code: 'ks',
    name: 'Kashmiri',
    nativeName: 'कॉशुर',
    fontFamily: 'Noto Nastaliq Urdu, sans-serif',
    keywords: [
      'kashmiri',
      'कॉशुर',
      'in kashmiri',
      'kashmiri website',
      'kashmiri language',
    ],
  },
  {
    code: 'doi',
    name: 'Dogri',
    nativeName: 'डोगरी',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: ['dogri', 'डोगरी', 'in dogri', 'dogri website', 'dogri language'],
  },
  {
    code: 'brx',
    name: 'Bodo',
    nativeName: 'बड़ो',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: ['bodo', 'बड़ो', 'in bodo', 'bodo website', 'bodo language'],
  },
  {
    code: 'sd',
    name: 'Sindhi',
    nativeName: 'سنڌي',
    fontFamily: 'Noto Nastaliq Urdu, sans-serif',
    keywords: [
      'sindhi',
      'سنڌي',
      'in sindhi',
      'sindhi website',
      'sindhi language',
    ],
  },
  {
    code: 'sa',
    name: 'Sanskrit',
    nativeName: 'संस्कृतम्',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: [
      'sanskrit',
      'संस्कृतम्',
      'in sanskrit',
      'sanskrit website',
      'sanskrit language',
    ],
  },
  {
    code: 'ne',
    name: 'Nepali',
    nativeName: 'नेपाली',
    fontFamily: 'Noto Sans Devanagari, sans-serif',
    keywords: [
      'nepali',
      'नेपाली',
      'in nepali',
      'nepali website',
      'nepali language',
    ],
  },
]

const MIXED_ENGLISH_SUFFIX_LANGUAGES: LanguageEntry[] =
  INDIC_PURE_LANGUAGES.filter((l) => l.code !== 'hi')

const MIXED_ENGLISH_SLANG_KEYWORDS: Record<string, string[]> = {
  ta: ['tanglish', 'tanglish website', 'in tanglish'],
  te: ['tenglish', 'teluglish', 'telugu english mix'],
  kn: ['kanglish', 'kanglish website'],
  ml: ['manglish', 'manglish website', 'in manglish'],
  bn: ['benglish', 'banglish', 'bengali english mix'],
  mr: ['marathi english mix'],
  gu: ['gunglish', 'gujarati english mix'],
  pa: ['punglish', 'punjabi english mix'],
  or: ['odia english mix', 'oriya english mix'],
  as: ['assamese english mix'],
  ur: ['urdu english mix'],
  mai: ['maithili english mix'],
  kok: ['konkani english mix'],
  mni: ['manipuri english mix'],
  sat: ['santali english mix'],
  ks: ['kashmiri english mix'],
  doi: ['dogri english mix'],
  brx: ['bodo english mix'],
  sd: ['sindhi english mix'],
  sa: ['sanskrit english mix'],
  ne: ['nepali english mix'],
}

const ROMANIZED_LATIN_LANGUAGES = INDIC_PURE_LANGUAGES.map((l) => {
  const n = l.name.toLowerCase()
  return {
    code: `${l.code}-latn`,
    name: `${l.name} (Roman)`,
    nativeName: `${l.nativeName} (Roman)`,
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      `${l.code}-latn`,
      `roman ${n}`,
      `romanized ${n}`,
      `romanised ${n}`,
      `${n} in roman`,
      `${n} in latin`,
      `${n} in english letters`,
      `${n} in english script`,
      `${n} in english alphabet`,
    ],
  }
})

const MIXED_ENGLISH_LANGUAGES: LanguageEntry[] =
  MIXED_ENGLISH_SUFFIX_LANGUAGES.map((l) => {
    const scriptPrimary = l.fontFamily.split(',')[0].trim()
    const slang = MIXED_ENGLISH_SLANG_KEYWORDS[l.code] || []
    return {
      code: `${l.code}-en`,
      name: `${l.name}+English`,
      nativeName: `${l.nativeName} + English`,
      fontFamily: `${scriptPrimary}, Inter, system-ui, sans-serif`,
      skipFullTranslation: true,
      keywords: [
        `${l.code}-en`,
        `${l.name.toLowerCase()} + english`,
        `${l.name.toLowerCase()} english mix`,
        `${l.name.toLowerCase()} and english`,
        `english mix ${l.name.toLowerCase()}`,
        ...slang,
      ],
    }
  })

const EUROPEAN_LANGUAGES: LanguageEntry[] = [
  {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'french',
      'français',
      'in french',
      'french website',
      'french language',
    ],
  },
  {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'spanish',
      'español',
      'in spanish',
      'spanish website',
      'spanish language',
    ],
  },
  {
    code: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'german',
      'deutsch',
      'in german',
      'german website',
      'german language',
    ],
  },
  {
    code: 'it',
    name: 'Italian',
    nativeName: 'Italiano',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'italian',
      'italiano',
      'in italian',
      'italian website',
      'italian language',
    ],
  },
  {
    code: 'pt',
    name: 'Portuguese',
    nativeName: 'Português',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'portuguese',
      'português',
      'in portuguese',
      'portuguese website',
      'portuguese language',
    ],
  },
  {
    code: 'nl',
    name: 'Dutch',
    nativeName: 'Nederlands',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'dutch',
      'nederlands',
      'in dutch',
      'dutch website',
      'dutch language',
    ],
  },
  {
    code: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'russian',
      'русский',
      'in russian',
      'russian website',
      'russian language',
    ],
  },
  {
    code: 'pl',
    name: 'Polish',
    nativeName: 'Polski',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'polish',
      'polski',
      'in polish',
      'polish website',
      'polish language',
    ],
  },
  {
    code: 'tr',
    name: 'Turkish',
    nativeName: 'Türkçe',
    fontFamily: 'Inter, system-ui, sans-serif',
    keywords: [
      'turkish',
      'türkçe',
      'in turkish',
      'turkish website',
      'turkish language',
    ],
  },
  {
    code: 'zh',
    name: 'Chinese',
    nativeName: '中文',
    fontFamily: 'Noto Sans SC, sans-serif',
    keywords: [
      'chinese',
      '中文',
      'in chinese',
      'chinese website',
      'chinese language',
    ],
  },
  {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    fontFamily: 'Noto Sans JP, sans-serif',
    keywords: [
      'japanese',
      '日本語',
      'in japanese',
      'japanese website',
      'japanese language',
    ],
  },
  {
    code: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    fontFamily: 'Noto Sans KR, sans-serif',
    keywords: [
      'korean',
      '한국어',
      'in korean',
      'korean website',
      'korean language',
    ],
  },
  {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    fontFamily: 'Noto Naskh Arabic, sans-serif',
    keywords: [
      'arabic',
      'العربية',
      'in arabic',
      'arabic website',
      'arabic language',
    ],
  },
]

export const KNOWN_LANGUAGES = [
  ENGLISH_LANGUAGE,
  HINGLISH_LANGUAGE,
  ...INDIC_PURE_LANGUAGES,
  ...EUROPEAN_LANGUAGES,
  ...MIXED_ENGLISH_LANGUAGES,
  ...ROMANIZED_LATIN_LANGUAGES,
]

export const INDIAN_LANGUAGE_CODES = new Set(
  KNOWN_LANGUAGES.filter(({ code }) => code !== 'en').map(({ code }) => code),
)

export function isMixedEnglishIndicCode(code: unknown): boolean {
  const c = String(code || '')
    .trim()
    .toLowerCase()
  return c === 'hinglish' || /^[a-z]{2,8}-en$/.test(c)
}

export function isRomanizedIndicCode(code: unknown): boolean {
  return /^[a-z]{2,8}-latn$/i.test(String(code || '').trim())
}

// Any non-English locale we render via /api/translate: plain 2-char ISO, xx-latn
// (romanized), or the code-mixed variants (hinglish / xx-en). English is the only
// non-translatable value.
export function isTranslatableLocale(code: unknown): boolean {
  const c = String(code || '')
    .trim()
    .toLowerCase()
  // Keep the legacy `english` value non-translatable. Older sessions may have
  // persisted it before English became a first-class known-language entry.
  if (!c || c === 'en' || c === 'english') return false
  return (
    /^[a-z]{2}$/.test(c) ||
    /^[a-z]{2,8}-latn$/.test(c) ||
    /^[a-z]{2,8}-en$/.test(c) ||
    /^[a-z][a-z0-9-]{1,31}$/.test(c) ||
    c === 'hinglish'
  )
}

export const SCRIPT_FONT_MAP: Record<string, string> = {
  Devanagari: 'Noto Sans Devanagari, sans-serif',
  Tamil: 'Noto Sans Tamil, sans-serif',
  Telugu: 'Noto Sans Telugu, sans-serif',
  Kannada: 'Noto Sans Kannada, sans-serif',
  Malayalam: 'Noto Sans Malayalam, sans-serif',
  Bengali: 'Noto Sans Bengali, sans-serif',
  Gujarati: 'Noto Sans Gujarati, sans-serif',
  Gurmukhi: 'Noto Sans Gurmukhi, sans-serif',
  Oriya: 'Noto Sans Oriya, sans-serif',
  Arabic: 'Noto Naskh Arabic, sans-serif',
  Hebrew: 'Noto Sans Hebrew, sans-serif',
  Thai: 'Noto Sans Thai, sans-serif',
  Han: 'Noto Sans SC, sans-serif',
  Hangul: 'Noto Sans KR, sans-serif',
  Hiragana: 'Noto Sans JP, sans-serif',
  Katakana: 'Noto Sans JP, sans-serif',
  Cyrillic: 'Noto Sans, sans-serif',
  Georgian: 'Noto Sans Georgian, sans-serif',
  Armenian: 'Noto Sans Armenian, sans-serif',
  Ethiopic: 'Noto Sans Ethiopic, sans-serif',
  Khmer: 'Noto Sans Khmer, sans-serif',
  Lao: 'Noto Sans Lao, sans-serif',
  Myanmar: 'Noto Sans Myanmar, sans-serif',
  Sinhala: 'Noto Sans Sinhala, sans-serif',
  Tibetan: 'Noto Sans Tibetan, sans-serif',
  'Meetei Mayek': 'Noto Sans Meetei Mayek, sans-serif',
  'Ol Chiki': 'Noto Sans Ol Chiki, sans-serif',
  Latin: 'Inter, system-ui, sans-serif',
}

export const RTL_SCRIPTS = new Set(['Arabic', 'Hebrew', 'Thaana', 'Syriac'])

export const INDIAN_DESIGN_TOKENS = {
  colors: {
    primary: ['#FF6B35', '#FF9933', '#FFD700'],
    accent: ['#138808', '#0B6623', '#006400'],
    decorative: ['#9B2335', '#C41E3A', '#800020'],
    secondary: ['#00356B', '#1B4F8A', '#003580'],
  },
  patterns: [
    'geometric mandala border accents',
    'paisley motif section dividers',
    'lotus decorative elements',
    'rangoli-inspired section breaks',
  ],
}

export function getDefaultFontForScript(script: string): string {
  return SCRIPT_FONT_MAP[script] || 'Inter, system-ui, sans-serif'
}

export function lookupKnownLanguage(code: string): LanguageEntry | null {
  return KNOWN_LANGUAGES.find((l) => l.code === code) || null
}
