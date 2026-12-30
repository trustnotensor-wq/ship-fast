// SCRATCH — does a variant-clarifying rule fix hi-latn / ta-en misses
// without regressing the rest? Same criteria (name — nativeName).
import { TypeSafeClient, choice } from '@typesafe-ai/sdk'

import { mergeLanguageCatalog } from '../../src/features/localization/language-catalog'

const BASE = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese".
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in — including romanized or code-mixed variants such as Hinglish.
4. If the text is incoherent, is code/symbols, or has no catalog match, choose English.`

const REFINED = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese". The directive's named language is the answer even if it is only a script name, e.g. "in roman Hindi" selects Hindi (Roman).
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in. For languages with script variants: the plain code when the prompt uses the native script; the (Roman) / -latn variant when it is written in Latin letters; the +English / -en variant when it freely mixes English vocabulary with that language — and "Hinglish" is exactly that mixture for Hindi.
4. If the text is incoherent, is code/symbols, or has no catalog match, choose English.`

const catalog = mergeLanguageCatalog([])
const criteria: Record<string, string> = {}
for (const e of catalog) {
  criteria[e.code] =
    e.nativeName && e.nativeName !== e.name
      ? `${e.name} — ${e.nativeName}`
      : e.name
}

const client = new TypeSafeClient({
  apiKey: process.env.TYPESAFE_API_KEY?.replace(/^['"]|['"]$/g, ''),
})

const CASES: Array<[string, string]> = [
  // the two observed variant misses
  ['ta-en', 'enakku oru website venum with online booking system'],
  ['hi-latn', 'meri dukaan ke liye ek website banao'],
  // more variant cases
  ['hinglish', 'mere local gym ke liye ek powerful modern website banao'],
  [
    'hinglish',
    'mera business website chahiye jisme pricing aur contact form ho',
  ],
  ['hi-latn', 'mujhe ek sundar website chahiye'],
  ['hi', 'मेरे स्थानीय जिम के लिए एक आधुनिक वेबसाइट बनाएं'],
  ['ta', 'எனது கடைக்கு ஒரு இணையதளம் உருவாக்குங்கள்'],
  ['ta-latn', 'en kadai-kku oru website seiyanum'],
  ['ml-latn', 'ente bakerykku oru website venam online ordering odu'],
  ['ne-latn', 'mero gym ko lagi ek website banau'],
  // directive edge: romanized text + explicit script directive
  ['hi', 'meri dukaan ke liye ek website banao bilkul devanagari hindi mein'],
  // controls that were already correct
  ['pt', 'Site de portfólio para fotógrafa de casamento'],
  ['pt', 'site para escola de francês em São Paulo'],
  ['fr', 'un site pour ma fromagerie'],
  ['en', 'French bakery website with online ordering'],
  ['en', 'landing page for a Portuguese restaurant in Porto'],
  ['bn', 'আমার দোকানের জন্য একটি ওয়েবসাইট তৈরি করুন'],
  ['fr', 'site para padaria, escreva todo o conteúdo em francês'],
  ['pt', 'Site pour ma boulangerie, escreva em português'],
  ['en', 'asdkfj asdkfj qwerty'],
]

for (const [label, instructions] of [
  ['BASE', BASE],
  ['REFINED', REFINED],
] as const) {
  let ok = 0
  const bad: string[] = []
  let inTok = 0
  for (const [expected, prompt] of CASES) {
    const res = await client.systemOne({
      state: { prompt },
      questions: { language: choice(instructions, criteria) },
    })
    inTok += res.usage?.input_tokens ?? 0
    const ans = res.answers.language as any
    if (ans.choice === expected) ok++
    else
      bad.push(
        `${expected}→${ans.choice}@${ans.confidence?.toFixed(2)} "${prompt.slice(0, 55)}"`,
      )
  }
  console.log(
    `\n=== ${label}: ${ok}/${CASES.length} | ~${Math.round(inTok / CASES.length)} in-tok/call ===`,
  )
  for (const b of bad) console.log('  BAD', b)
}
