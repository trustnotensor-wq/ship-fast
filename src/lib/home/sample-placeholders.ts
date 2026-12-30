/**
 * Translated sample placeholders for the homepage prompt textarea.
 *
 * The textarea cycles through these with a typewriter animation when empty.
 * Each language has 4 prompts. Languages not listed here fall back to English.
 *
 * Indian language translations were generated via the Sarvam Mayura API
 * (api.sarvam.ai/translate). French is manual (the founder is French).
 * English is the source language and the fallback for everything else.
 */

const EN = [
  'A cinematic travel landing page for curated weekend escapes with reviews and fast booking.',
  'A polished SaaS homepage for an AI sales copilot with pipeline analytics and clear pricing.',
  'A premium architecture studio site with immersive case studies, awards, and inquiry scheduling.',
  'A bold ecommerce homepage for handcrafted coffee gear with bundles and subscriptions.',
]

const SAMPLE_PLACEHOLDERS_BY_LANG: Record<string, readonly string[]> = {
  en: EN,

  // French — manual translation (founder is French, Switzerland/France target)
  fr: [
    'Une landing page cinématique pour des escapades week-end curatées avec avis et réservation rapide.',
    "Une page d'accueil SaaS soignée pour un copilote IA des ventes avec analytics de pipeline et tarifs clairs.",
    "Un site premium pour un cabinet d'architecture avec cas immersifs, prix et prise de rendez-vous.",
    'Une page e-commerce audacieuse pour du matériel de café artisanal avec bundles et abonnements.',
  ],

  // Indian languages — translated via Sarvam Mayura API (api.sarvam.ai)
  // Bengali
  bn: [
    'Review আর fast booking-এর সাথে curated weekend escape-এর জন্য একটা cinematic travel landing page।',
    'Pipeline analytics আর clear pricing-এর সাথে একটা AI sales copilot-এর জন্য polished SaaS homepage।',
    'Immersive case study, award আর inquiry scheduling-এর সাথে একটা premium architecture studio site।',
    'Handcrafted coffee gear-এর bundle আর subscription-এর জন্য একটা bold ecommerce homepage।',
  ],

  // Gujarati
  gu: [
    'Reviews અને fast booking સાથે curated weekend escapes માટે cinematic travel landing page.',
    'AI sales copilot માટે polished SaaS homepage, જેમાં pipeline analytics અને clear pricing હોય.',
    'Immersive case studies, awards, અને inquiry scheduling વાળું premium architecture studio site.',
    'Handcrafted coffee gear-ના bundles અને subscriptions સાથે એક bold ecommerce homepage.',
  ],

  // Hindi
  hi: [
    'Reviews और fast booking के साथ curated weekend escapes के लिए एक cinematic travel landing page.',
    'एक polished SaaS homepage, एक AI sales copilot के लिए, जिसमें pipeline analytics और clear pricing हो।',
    'एक premium architecture studio site जिसमें immersive case studies, awards, और inquiry scheduling है।',
    'Handcrafted coffee gear के bundles और subscriptions के साथ एक bold ecommerce homepage.',
  ],

  // Hinglish (code-mixed, roman script)
  hinglish: [
    'Reviews aur fast booking ke saath curated weekend escapes ke liye ek cinematic travel landing page.',
    'Ek polished SaaS homepage, AI sales copilot ke liye, jismein pipeline analytics aur clear pricing ho.',
    'Ek premium architecture studio site jismein immersive case studies, awards, aur inquiry scheduling hai.',
    'Handcrafted coffee gear ke bundles aur subscriptions ke saath ek bold ecommerce homepage.',
  ],

  // Kannada
  kn: [
    'Reviews ಮತ್ತು fast booking ಜೊತೆ curated weekend escapes-ಗೋಸ್ಕರ ಇರೋ cinematic travel landing page.',
    'Pipeline analytics ಮತ್ತು clear pricing ಇರೋ AI sales copilot-ಗೋಸ್ಕರ polished SaaS homepage.',
    'Immersive case studies, awards, ಮತ್ತು inquiry scheduling ಇರೋ premium architecture studio site.',
    'Handcrafted coffee gear, bundles and subscriptions-ಗೋಸ್ಕರ ಇರೋ bold ecommerce homepage.',
  ],

  // Malayalam
  ml: [
    'Reviews-ഉം fast booking-ഉം ഉള്ള curated weekend escapes-നുള്ള ഒരു cinematic travel landing page.',
    'Pipeline analytics-ഉം clear pricing-ഉം ഉള്ള ഒരു AI sales copilot-ന്റെ polished SaaS homepage.',
    'Immersive case studies-ഉം, awards-ഉം, inquiry scheduling-ഉം ഉള്ള ഒരു premium architecture studio site.',
    'Bundles-ഉം subscriptions-ഉം ഉള്ള handcrafted coffee gear-ന്റെ ഒരു bold ecommerce homepage.',
  ],

  // Marathi
  mr: [
    'Reviews आणि fast booking सह curated weekend escapes-साठी एक cinematic travel landing page.',
    'Pipeline analytics आणि clear pricing सह AI sales copilot-साठी एक polished SaaS homepage.',
    'Immersive case studies, awards आणि inquiry scheduling असलेले premium architecture studio site.',
    'Bundles आणि subscriptions सह handcrafted coffee gear-साठी एक bold ecommerce homepage.',
  ],

  // Odia (Sarvam uses 'od', ISO 639-1 uses 'or' — both mapped)
  od: [
    'Review ଏବଂ fast booking ସହିତ curated weekend escape ପାଇଁ ଏକ cinematic travel landing page।',
    'Pipeline analytics ଏବଂ clear pricing ସହିତ ଏକ AI sales copilot ପାଇଁ polished SaaS homepage।',
    'Immersive case studies, awards, ଏବଂ inquiry scheduling ସହିତ ଏକ premium architecture studio site।',
    'Handcrafted coffee gear ଏବଂ bundles ଓ subscriptions ସହିତ ଏକ bold ecommerce homepage।',
  ],
  or: [
    'Review ଏବଂ fast booking ସହିତ curated weekend escape ପାଇଁ ଏକ cinematic travel landing page।',
    'Pipeline analytics ଏବଂ clear pricing ସହିତ ଏକ AI sales copilot ପାଇଁ polished SaaS homepage।',
    'Immersive case studies, awards, ଏବଂ inquiry scheduling ସହିତ ଏକ premium architecture studio site।',
    'Handcrafted coffee gear ଏବଂ bundles ଓ subscriptions ସହିତ ଏକ bold ecommerce homepage।',
  ],

  // Punjabi
  pa: [
    'Reviews ਅਤੇ fast booking ਦੇ ਨਾਲ curated weekend escapes ਲਈ ਇੱਕ cinematic travel landing page।',
    'ਇੱਕ polished SaaS homepage ਜੋ ਇੱਕ AI sales copilot ਲਈ ਹੈ ਜਿਸ ਵਿੱਚ pipeline analytics ਅਤੇ clear pricing ਹੈ।',
    'ਇੱਕ premium architecture studio site ਜਿਸ ਵਿੱਚ immersive case studies, awards, ਅਤੇ inquiry scheduling ਹੈ।',
    'Handcrafted coffee gear ਦੇ bundles ਅਤੇ subscriptions ਦੇ ਨਾਲ ਇੱਕ bold ecommerce homepage।',
  ],

  // Nepali — translated via Sarvam sarvam-translate:v1 (mayura:v1 does not support ne-IN)
  ne: [
    'समीक्षा र द्रुत बुकिङको साथ क्युरेट गरिएको सप्ताहन्त पलायनका लागि सिनेमाई यात्रा अवतरण पृष्ठ।',
    'पाइपलाइन विश्लेषण र स्पष्ट मूल्य निर्धारण सहितको एआई बिक्री सह-पाइलटको लागि एक परिष्कृत सास गृहपृष्ठ।',
    'इमर्सिभ केस स्टडीहरू, पुरस्कारहरू, र सोधपुछ समयतालिका सहितको एक प्रिमियम वास्तुकला स्टुडियो साइट।',
    'बन्डल र सदस्यताहरू सहित हस्तनिर्मित कफी गियरको लागि एक बोल्ड ईकमर्स गृहपृष्ठ।',
  ],

  // Tamil
  ta: [
    'Reviews-ம் fast booking-ம் இருக்கற weekend escapes-க்கான cinematic travel landing page.',
    'Pipeline analytics-ம் clear pricing-ம் இருக்கற ஒரு AI sales copilot-க்கான polished SaaS homepage.',
    'Immersive case studies, awards, inquiry scheduling-ஓட premium architecture studio site.',
    'Handcrafted coffee gear-க்கு, bundles and subscriptions-ஓட bold ecommerce homepage.',
  ],

  // Telugu
  te: [
    'Reviews, fast booking-తో curated weekend escapes కోసం ఒక cinematic travel landing page.',
    'Pipeline analytics, clear pricing-తో AI sales copilot కోసం polished SaaS homepage.',
    'Immersive case studies, awards, inquiry scheduling ఉన్న premium architecture studio site.',
    'Handcrafted coffee gear-కి, bundles-కి, subscriptions-కి, bold ecommerce homepage.',
  ],
}

/**
 * Returns the 4 sample placeholders for the given language code.
 * Falls back to English when the language has no translations.
 */
export function getSamplePlaceholders(lang: string): readonly string[] {
  return SAMPLE_PLACEHOLDERS_BY_LANG[lang] ?? EN
}
