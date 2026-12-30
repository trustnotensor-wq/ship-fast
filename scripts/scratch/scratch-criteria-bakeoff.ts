// SCRATCH — criteria bakeoff: which Jev criteria shape is cheapest + still perfect.
// A: name — nativeName (current, 2457 in-tok)
// B: name only          (1781 in-tok)
// C: bare codes, null desc (cheapest possible)
// Usage: bun run scratch-criteria-bakeoff.ts
import { TypeSafeClient, choice } from '@typesafe-ai/sdk'

import { mergeLanguageCatalog } from '../../src/features/localization/language-catalog'

const INSTRUCTIONS = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese".
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in — including romanized or code-mixed variants such as Hinglish.
4. If the text is incoherent, is code/symbols, or has no catalog match, choose English.`

const catalog = mergeLanguageCatalog([])

const criteriaA: Record<string, string> = {}
const criteriaB: Record<string, string> = {}
const criteriaC: Record<string, null> = {}
for (const e of catalog) {
  criteriaA[e.code] =
    e.nativeName && e.nativeName !== e.name
      ? `${e.name} — ${e.nativeName}`
      : e.name
  criteriaB[e.code] = e.name
  criteriaC[e.code] = null as never
}

const client = new TypeSafeClient({
  apiKey: process.env.TYPESAFE_API_KEY?.replace(/^['"]|['"]$/g, ''),
})

// Hard battery: every region, romanized, code-mixed, directives, ambiguous.
const CASES: Array<[string, string]> = [
  ['pt', 'Site para uma padaria artesanal com encomendas online'],
  ['pt', 'Site de portfólio para fotógrafa de casamento'],
  ['pt', 'quero criar um site pro meu negocio de açai'],
  ['pt', 'site para escola de francês em São Paulo'],
  ['fr', 'un site pour ma fromagerie'],
  ['fr', 'créer un site pour mon entreprise de plomberie'],
  ['es', 'quiero una página para mi tienda de ropa'],
  ['it', 'Voglio un sito moderno per il mio negozio'],
  ['de', 'Website für meine Bäckerei mit Online-Bestellung'],
  ['nl', 'een website voor mijn bakkerij met online bestellen'],
  ['ru', 'Сайт для моей пекарни с онлайн-заказом'],
  ['pl', 'Strona dla mojej piekarni z zamówieniami online'],
  ['tr', 'Fırınım için online siparişli bir web sitesi'],
  ['zh', '为我的面包店做一个支持在线订购的网站'],
  ['ja', '私のベーカリーのためのモダンなウェブサイトを作って'],
  ['ko', '제 베이커리를 위한 현대적인 웹사이트 만들어줘'],
  ['ar', 'موقع إلكتروني لمخبزي مع الطلب عبر الإنترنت'],
  ['hi', 'मेरे स्थानीय जिम के लिए एक आधुनिक वेबसाइट बनाएं'],
  ['ta', 'எனது கடைக்கு ஒரு இணையதளம் உருவாக்குங்கள்'],
  ['te', 'నా దుకాణం కోసం ఒక వెబ్‌సైట్ సృష్టించండి'],
  ['bn', 'আমার দোকানের জন্য একটি ওয়েবসাইট তৈরি করুন'],
  ['ml', 'എന്റെ കടയ്ക്കായി ഒരു വെബ്സൈറ്റ് ഉണ്ടാക്കുക'],
  ['ne', 'मेरो पसलको लागि एउटा वेबसाइट बनाउनुहोस्'],
  ['hinglish', 'mere local gym ke liye ek powerful modern website banao'],
  ['hi-latn', 'meri dukaan ke liye ek website banao bilkul hindi mein'],
  ['ta-en', 'enakku oru website venum with online booking system'],
  ['en', 'a modern website for my neighborhood gym with membership plans'],
  ['en', 'French bakery website with online ordering'],
  ['en', 'landing page for a Portuguese restaurant in Porto'],
  ['fr', 'site para padaria, escreva todo o conteúdo em francês'],
  ['pt', 'Site pour ma boulangerie, escreva em português'],
  ['hi', 'website for my gym, output everything in हिंदी'],
  ['en', 'asdkfj asdkfj qwerty'],
  ['en', 'printf("hello world")'],
]

const VARIANTS: Array<[string, Record<string, string | null>]> = [
  ['A: name—native', criteriaA],
  ['B: name-only  ', criteriaB],
  ['C: bare codes ', criteriaC as never],
]

for (const [label, criteria] of VARIANTS) {
  let ok = 0
  const bad: string[] = []
  let inTok = 0
  for (const [expected, prompt] of CASES) {
    try {
      const res = await client.systemOne({
        state: { prompt },
        questions: { language: choice(INSTRUCTIONS, criteria as never) },
      })
      inTok += res.usage?.input_tokens ?? 0
      const ans = res.answers.language as any
      if (ans.choice === expected) ok++
      else
        bad.push(
          `${expected}→${ans.choice}@${ans.confidence?.toFixed(2)} "${prompt.slice(0, 40)}"`,
        )
    } catch (e) {
      bad.push(
        `${expected}→ERR "${prompt.slice(0, 40)}" ${String(e).slice(0, 60)}`,
      )
    }
  }
  console.log(
    `\n=== ${label} : ${ok}/${CASES.length} correct, total in-tokens ${inTok} (~${Math.round(inTok / CASES.length)}/call) ===`,
  )
  for (const b of bad) console.log('  BAD', b)
}
