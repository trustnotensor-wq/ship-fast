// SCRATCH — redesign test: flat-80 vs split (base choice + variant choice).
// One call per prompt per variant. Hard cases + out-of-catalog coverage.
import { TypeSafeClient, choice } from '@typesafe-ai/sdk'

import { KNOWN_LANGUAGES } from '../../src/config/languages'
import { mergeLanguageCatalog } from '../../src/features/localization/language-catalog'

// ---------- design A: current flat catalog ----------
const LANG_A = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese".
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in — including romanized or code-mixed variants such as Hinglish.
4. If the text is incoherent, is code/symbols, or has no catalog match, choose "other".`

const catalog = mergeLanguageCatalog([])
const criteriaA: Record<string, string> = {}
for (const e of catalog) {
  criteriaA[e.code] =
    e.nativeName && e.nativeName !== e.name
      ? `${e.name} — ${e.nativeName}`
      : e.name
}
criteriaA['other'] = 'A language not listed above'

// ---------- design B: base language + variant ----------
// Base criteria = non-variant codes only (en, hinglish, 21 indic, 13 euro, other)
const baseEntries = KNOWN_LANGUAGES.filter((e) => !/-(latn|en)$/.test(e.code))
const criteriaB: Record<string, string> = {}
for (const e of baseEntries) {
  criteriaB[e.code] =
    e.nativeName && e.nativeName !== e.name
      ? `${e.name} — ${e.nativeName}`
      : e.name
}
criteriaB['other'] = 'A language not listed above'

const LANG_B = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese". Choose the directed language's plain code; the variant question decides script.
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in. "Hinglish" covers Hindi-English code-mixing; choose it instead of Hindi for that mixture.
4. If the text is incoherent or is code/symbols, choose "en". If it is written in a language absent from the options, choose "other".`

const VARIANT_B = `For the generated copy's script/register: which applies?
"native" = the language's own script; "romanized" = that language written in Latin letters; "mixed_english" = the local language blended with English vocabulary (code-mixed).
An explicit directive in the prompt decides it ("in roman Hindi" -> romanized, "Hindi in English letters" -> romanized, "hinglish" -> mixed_english); otherwise mirror how the prompt itself is written — a prompt written in Latin letters is romanized, one that blends English words is mixed_english. For non-Indic or English answers this is always "native".`

const client = new TypeSafeClient({
  apiKey: process.env.TYPESAFE_API_KEY?.replace(/^['"]|['"]$/g, ''),
})

const INDIC_BASES = new Set([
  'hi',
  'ta',
  'te',
  'kn',
  'ml',
  'bn',
  'mr',
  'gu',
  'pa',
  'or',
  'as',
  'ur',
  'mai',
  'kok',
  'mni',
  'sat',
  'ks',
  'doi',
  'brx',
  'sd',
  'sa',
  'ne',
])

const deriveVariant = (base: string, variant: string): string => {
  if (variant === 'mixed_english')
    return base === 'hi' ? 'hinglish' : `${base}-en`
  if (variant === 'romanized') return `${base}-latn`
  return base
}
const finalizeB = (base: string, variant: string): string => {
  if (base === 'hinglish' || base === 'en' || base === 'other') return base
  if (!INDIC_BASES.has(base)) return base
  const code = deriveVariant(base, variant)
  return KNOWN_LANGUAGES.some((e) => e.code === code) ? code : base
}

const CASES: Array<[string, string]> = [
  // reported bug class — romance confusables
  ['pt', 'Site para uma padaria artesanal com encomendas online'],
  ['pt', 'Site de portfólio para fotógrafa de casamento'],
  ['pt', 'site para escola de francês em São Paulo'],
  ['fr', 'un site pour ma fromagerie'],
  ['fr', 'créer un site pour mon entreprise de plomberie'],
  ['es', 'quiero una página para mi tienda de ropa'],
  ['it', 'Voglio un sito moderno per il mio negozio'],
  ['nl', 'een website voor mijn bakkerij met online bestellen'],
  // indic + variants — the observed misses
  ['hi', 'मेरे स्थानीय जिम के लिए एक आधुनिक वेबसाइट बनाएं'],
  ['bn', 'আমার দোকানের জন্য একটি ওয়েবসাইট তৈরি করুন'],
  ['ta', 'எனது கடைக்கு ஒரு இணையதளம் உருவாக்குங்கள்'],
  ['hinglish', 'mere local gym ke liye ek powerful modern website banao'],
  ['ta-en', 'enakku oru website venum with online booking system'],
  ['hi-latn', 'mujhe ek sundar website chahiye'],
  ['ml-latn', 'ente bakerykku oru website venam online ordering odu'],
  // directives
  ['fr', 'site para padaria, escreva todo o conteúdo em francês'],
  ['pt', 'Site pour ma boulangerie, escreva em português'],
  ['hi', 'website for my gym, write everything in Hindi'],
  ['en', 'French bakery website with online ordering'],
  ['en', 'landing page for a Portuguese restaurant in Porto'],
  // other languages present in catalog
  ['ja', '私のベーカリーのためのモダンなウェブサイトを作って'],
  ['ar', 'موقع إلكتروني لمخبزي مع الطلب عبر الإنترنت'],
  ['ru', 'Сайт для моей пекарни с онлайн-заказом'],
  // out-of-catalog — the 'other' path
  ['other', 'Trang web cho tiệm bánh của tôi với đặt hàng trực tuyến'],
  ['other', 'Tovuti ya duka langu la mkate'],
  ['other', 'ເວັບໄຊສຳລັບຮ້ານເຂົ້າຂອງຂ້ອຍ'],
  ['other', 'Ẹgbẹ́ oúnjẹ wéb fún ìjàyé mi'], // yoruba-ish
  ['en', 'asdkfj asdkfj qwerty'],
  ['en', 'printf("hello world")'],
]

for (const [label] of [['A: flat-80+other'], ['B: split+variant']] as const) {
  let ok = 0
  const bad: string[] = []
  let inTok = 0
  for (const [expected, prompt] of CASES) {
    try {
      let pickCode: string,
        conf: number,
        detail = ''
      if (label.startsWith('A')) {
        const res = await client.systemOne({
          state: { prompt },
          questions: { language: choice(LANG_A, criteriaA) },
        })
        inTok += res.usage?.input_tokens ?? 0
        const a = res.answers.language as any
        pickCode = a.choice
        conf = a.confidence
      } else {
        const res = await client.systemOne({
          state: { prompt },
          questions: {
            language: choice(LANG_B, criteriaB),
            variant: choice(VARIANT_B, {
              native: 'native script',
              romanized: 'latin letters',
              mixed_english: 'code-mixed with English',
            }),
          },
        })
        inTok += res.usage?.input_tokens ?? 0
        const a = res.answers.language as any
        const v = res.answers.variant as any
        pickCode = finalizeB(a.choice, v.choice)
        conf = a.confidence
        detail = ` (base=${a.choice} var=${v.choice})`
      }
      if (pickCode === expected) ok++
      else
        bad.push(
          `${expected}→${pickCode}@${conf?.toFixed(2)}${detail} "${prompt.slice(0, 50)}"`,
        )
    } catch (e) {
      bad.push(
        `${expected}→ERR "${prompt.slice(0, 50)}" ${String(e).slice(0, 50)}`,
      )
    }
  }
  console.log(
    `\n=== ${label}: ${ok}/${CASES.length} | ~${Math.round(inTok / CASES.length)} in-tok/call ===`,
  )
  for (const b of bad) console.log('  BAD', b)
}
