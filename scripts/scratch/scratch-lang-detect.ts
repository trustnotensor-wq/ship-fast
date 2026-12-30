// SCRATCH — isolated copy of classifyPromptLanguage's Jev call.
// Exercises the exact instructions + criteria shape against real prompts.
// Usage: bun run scratch-lang-detect.ts
import { TypeSafeClient, choice, noul } from '@typesafe-ai/sdk'

import { mergeLanguageCatalog } from '../../src/features/localization/language-catalog'

const LANGUAGE_QUESTION_INSTRUCTIONS = `Which language should the generated website's visible copy be in?
1. An explicit output-language directive wins even when the prompt itself uses another language — "in Hindi", "write every label in French", "output the site in Japanese".
2. A language or nationality word that only describes the business, cuisine, product, audience, or visual style is NOT an output-language directive — "French bakery website" and "Japanese restaurant" are English prompts unless they separately request translated copy.
3. Without an explicit directive, choose the natural language the prompt itself is written in — including romanized or code-mixed variants such as Hinglish.
4. If the text is incoherent, is code/symbols, or has no catalog match, choose English.`

const catalog = mergeLanguageCatalog([])

const criteria: Record<string, string> = {}
for (const entry of catalog) {
  criteria[entry.code] =
    entry.nativeName && entry.nativeName !== entry.name
      ? `${entry.name} — ${entry.nativeName}`
      : entry.name
}

console.log(`catalog size: ${catalog.length} criteria`)

const client = new TypeSafeClient({
  apiKey: process.env.TYPESAFE_API_KEY?.replace(/^['"]|['"]$/g, ''),
})

const CASES: Array<[string, string]> = [
  // [expected, prompt]
  ['pt', 'Site para uma padaria artesanal com encomendas online'],
  ['pt', 'Crie um site para o meu restaurante em Lisboa com reservas'],
  ['pt', 'quero um site moderno para minha loja de roupas'],
  ['pt', 'Site de portfólio para fotógrafa de casamento'],
  ['pt', 'site para dentista'],
  ['pt', 'landing page para academia de bairro com planos de membros'],
  ['fr', 'Site pour une boulangerie artisanale avec commande en ligne'],
  ['fr', 'Je veux un site moderne pour mon salon de coiffure'],
  ['es', 'Sitio web para una panadería artesanal con pedidos en línea'],
  ['it', 'Sito per una pasticceria artigianale con ordini online'],
  ['en', 'a modern website for my neighborhood gym with membership plans'],
  ['en', 'French bakery website'],
  ['en', 'Japanese restaurant landing page'],
  ['hi', 'मेरे स्थानीय जिम के लिए एक आधुनिक वेबसाइट बनाएं'],
  ['hinglish', 'mere local gym ke liye ek powerful modern website banao'],
  ['fr', 'site para padaria, escreva todo o conteúdo em francês'], // PT text + FR directive → fr
  ['pt', 'crêche para crianças com inscrições online'], // tricky: 'crêche' is also a French word
  ['pt', 'Faça um site'], // very short PT
]

for (const [expected, prompt] of CASES) {
  try {
    const res = await client.systemOne({
      state: { prompt },
      questions: {
        language: choice(LANGUAGE_QUESTION_INSTRUCTIONS, criteria),
        coherent: noul(
          'Is this text an intelligible description of a website, page, or app someone could build?',
        ),
        complete: noul('Has the user finished writing this prompt?'),
      },
    })
    const ans = res.answers.language as any
    const top = Object.entries(ans.probabilities as Record<string, number>)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, v]) => `${k}:${v.toFixed(3)}`)
      .join('  ')
    const mark = ans.choice === expected ? 'OK ' : 'BAD'
    console.log(
      `${mark} expected=${expected} pick=${ans.choice} conf=${ans.confidence?.toFixed(3)} | ${prompt.slice(0, 60)}`,
    )
    console.log(`     top5: ${top}`)
  } catch (e) {
    console.log(`ERR expected=${expected} | ${prompt.slice(0, 60)} | ${e}`)
  }
}

// --- token cost measurement ---
const res = await client.systemOne({
  state: { prompt: 'Site para uma padaria artesanal com encomendas online' },
  questions: {
    language: choice(LANGUAGE_QUESTION_INSTRUCTIONS, criteria),
    coherent: noul(
      'Is this text an intelligible description of a website, page, or app someone could build?',
    ),
    complete: noul('Has the user finished writing this prompt?'),
  },
})
console.log('\n=== usage (current criteria: name — nativeName) ===')
console.log(JSON.stringify(res.usage))

const leanCriteria: Record<string, string> = {}
for (const entry of catalog) leanCriteria[entry.code] = entry.name
const res2 = await client.systemOne({
  state: { prompt: 'Site para uma padaria artesanal com encomendas online' },
  questions: {
    language: choice(LANGUAGE_QUESTION_INSTRUCTIONS, leanCriteria),
    coherent: noul(
      'Is this text an intelligible description of a website, page, or app someone could build?',
    ),
    complete: noul('Has the user finished writing this prompt?'),
  },
})
const a2 = res2.answers.language as any
console.log('=== usage (lean: name only) ===')
console.log(
  JSON.stringify(res2.usage),
  '| pick:',
  a2.choice,
  'conf:',
  a2.confidence,
)
